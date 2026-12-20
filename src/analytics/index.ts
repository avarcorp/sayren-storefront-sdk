import { safeDecode } from "../analytics-ids";
import { SAYREN_STOREFRONT_API_BASE_URL } from "../http";
import {
  ANALYTICS_SESSION_COOKIE,
  ANALYTICS_VISITOR_COOKIE,
  type AnalyticsBatch,
  type AnalyticsClientEvent,
} from "../schemas/analytics";

/**
 * 방문 분석 브라우저 모듈 — `@sayren/storefront-sdk/analytics`.
 *
 * 페이지뷰·상품 조회·목록 노출·검색·체류를 모아 배치로 보낸다. 장바구니·결제·구매는 스토어프론트 API가
 * 서버에서 기록하므로 여기서 보내지 않는다(클라이언트에 `visitorId`·`sessionId`를 넘기면 이어진다).
 *
 * - 식별자는 셀러 도메인의 1st-party 쿠키(`sy_vid` 1년, `sy_sid` 30분 비활동)다. SSR 서버도 같은 쿠키를 읽는다.
 * - 같은 행동은 한 번만 보낸다(StrictMode 이중 실행·리렌더 흡수). 서버도 결정적 id로 한 번 더 거른다.
 * - 동의 전(`pending`)에는 쿠키를 만들지 않고 큐에만 쌓는다. `denied`면 버린다.
 * - localhost·사설 IP에서는 기본으로 보내지 않는다(`debug: true`로 켠다).
 */

export type AnalyticsConsent = "granted" | "denied" | "pending";

export interface AnalyticsOptions {
  /** 스토어프론트 API 베이스. 생략하면 운영 주소(`https://api.sayren.io/storefront/v1`) */
  baseUrl?: string;
  /** 테넌트 상점 코드 */
  storeCode: string;
  /** 동의 상태. 기본 `pending` — 셀러의 동의 배너가 `setConsent`로 바꾼다 */
  consent?: AnalyticsConsent;
  /** 페이지뷰를 자동으로 보낸다(첫 페이지 + History API 이동). 기본 true */
  autoPageViews?: boolean;
  /** 개발 호스트(localhost 등)에서도 보낸다. 기본 false */
  debug?: boolean;
  /** 쿠키 도메인 — 서브도메인끼리 방문자를 공유하려면 `.myshop.com` */
  cookieDomain?: string;
  /** 배치 전송 간격(ms). 기본 5000 */
  flushIntervalMs?: number;
}

export type AnalyticsTrackInput =
  | { name: "product_view"; productId: string; variantId?: string }
  | { name: "product_list_view"; listId: string; productIds: string[] }
  | { name: "search"; query: string; resultCount: number };

export interface Analytics {
  /** 행동 이벤트 — 같은 페이지뷰 안의 같은 행동은 한 번만 보낸다 */
  track(input: AnalyticsTrackInput): void;
  /** 페이지뷰를 직접 보낸다(`autoPageViews: false`일 때) */
  page(): void;
  setConsent(consent: AnalyticsConsent): void;
  /** 방문자·세션 ID — `createStorefrontClient({ visitorId, sessionId })`에 넘긴다. 동의 전·거부면 null */
  ids(): { visitorId: string; sessionId: string } | null;
  /** 큐를 지금 보낸다 */
  flush(): void;
  /** 리스너·타이머를 걷는다 */
  destroy(): void;
}

/** 브라우저 의존부 — 테스트는 가짜 환경을 넣는다 */
export interface AnalyticsEnv {
  now(): number;
  href(): string;
  referrer(): string;
  hostname(): string;
  getCookie(name: string): string | null;
  setCookie(name: string, value: string, maxAgeSec: number, domain?: string): void;
  /** 배치를 보낸다(sendBeacon, 안 되면 fetch keepalive) */
  send(url: string, body: string): void;
  randomId(): string;
  visible(): boolean;
  prerendering(): boolean;
  webdriver(): boolean;
  /** 이벤트 리스너를 달고 떼는 함수를 돌려준다 */
  on(event: "visibilitychange" | "pagehide" | "prerenderingchange", fn: () => void): () => void;
  /** History API 이동(pushState·replaceState·popstate)을 구독한다 */
  onNavigate(fn: () => void): () => void;
  setInterval(fn: () => void, ms: number): () => void;
}

const VISITOR_MAX_AGE_SEC = 365 * 24 * 3600;
const SESSION_MAX_AGE_SEC = 30 * 60;
/** 세션을 시작한 캠페인 — 다른 캠페인으로 들어오면 새 세션이다 */
const SESSION_CAMPAIGN_COOKIE = "sy_scmp";
const MAX_BATCH = 50;
/** 이벤트 이름당 분당 상한 — 무한 루프 버그가 트래픽을 만들지 못하게 */
const PER_NAME_PER_MINUTE = 30;
/**
 * 전체 분당 상한 — 서버의 방문자당 분당 한도(120)보다 낮게 둬, SDK가 보낸 이벤트가 서버 한도에 걸려
 * 조용히 버려지지 않게 한다(이름당 상한만으로는 이름 5종 × 30 = 150까지 갈 수 있다).
 */
const TOTAL_PER_MINUTE = 100;
const MAX_QUEUE = 500;

const DEV_HOST =
  /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?|0\.0\.0\.0|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$|\.local$/i;

type Pending = AnalyticsClientEvent;

export function createAnalytics(options: AnalyticsOptions): Analytics {
  if (typeof window === "undefined" || typeof document === "undefined") return noopAnalytics;
  return createAnalyticsWith(options, browserEnv());
}

/** 테스트·비표준 런타임용 — 환경을 직접 넣는다 */
export function createAnalyticsWith(options: AnalyticsOptions, env: AnalyticsEnv): Analytics {
  const endpoint = `${(options.baseUrl ?? SAYREN_STOREFRONT_API_BASE_URL).replace(/\/+$/, "")}/events`;
  const enabled = options.debug === true || !DEV_HOST.test(env.hostname());
  let consent: AnalyticsConsent = options.consent ?? "pending";
  let queue: Pending[] = [];
  let pageViewId = "";
  let pageKey = "";
  /** 지금 페이지뷰의 URL — SPA 이동 뒤 이전 페이지의 체류를 보낼 때 새 URL과 섞이지 않게 */
  let pageHref = "";
  let visibleSince: number | null = null;
  let visibleMs = 0;
  let engagementSent = false;
  let firstPage = true;
  /**
   * 지금 페이지뷰를 보냈는가 — 상한으로 페이지뷰가 버려졌으면 그 페이지의 상품 조회·목록·검색·체류도 보내지 않는다.
   * 그러지 않으면 존재하지 않는 페이지뷰를 가리키는 이벤트가 남는다.
   */
  let pageAccepted = false;
  const seen = new Set<string>();
  let rateMinute = -1;
  const perName = new Map<string, number>();
  let totalThisMinute = 0;
  const cleanups: Array<() => void> = [];

  const campaignOf = (href: string) => {
    try {
      const params = new URL(href).searchParams;
      const source = params.get("utm_source");
      return source ? `${source}|${params.get("utm_campaign") ?? ""}` : null;
    } catch {
      return null;
    }
  };

  /** 동의가 있을 때만 쿠키를 읽고 만든다. 세션은 이벤트마다 30분 연장한다 */
  const ensureIds = (): { visitorId: string; sessionId: string } | null => {
    if (consent !== "granted") return null;
    let visitorId = env.getCookie(ANALYTICS_VISITOR_COOKIE);
    if (!visitorId) visitorId = env.randomId();
    let sessionId = env.getCookie(ANALYTICS_SESSION_COOKIE);
    const campaign = campaignOf(env.href());
    if (campaign && campaign !== env.getCookie(SESSION_CAMPAIGN_COOKIE)) {
      sessionId = null; // 새 캠페인으로 들어왔다 — 새 세션
      env.setCookie(SESSION_CAMPAIGN_COOKIE, campaign, SESSION_MAX_AGE_SEC, options.cookieDomain);
    }
    if (!sessionId) sessionId = env.randomId();
    env.setCookie(ANALYTICS_VISITOR_COOKIE, visitorId, VISITOR_MAX_AGE_SEC, options.cookieDomain);
    env.setCookie(ANALYTICS_SESSION_COOKIE, sessionId, SESSION_MAX_AGE_SEC, options.cookieDomain);
    return { visitorId, sessionId };
  };

  const allowRate = (name: string) => {
    const minute = Math.floor(env.now() / 60_000);
    if (minute !== rateMinute) {
      rateMinute = minute;
      perName.clear();
      totalThisMinute = 0;
    }
    const used = perName.get(name) ?? 0;
    if (used >= PER_NAME_PER_MINUTE || totalThisMinute >= TOTAL_PER_MINUTE) return false;
    perName.set(name, used + 1);
    totalThisMinute += 1;
    return true;
  };

  /** 큐에 넣었으면 true — 중복·상한·거부로 버리면 false */
  const push = (event: Pending, dedupeKey: string): boolean => {
    if (!enabled || consent === "denied") return false;
    if (seen.has(dedupeKey) || !allowRate(event.name)) return false;
    seen.add(dedupeKey);
    if (queue.length >= MAX_QUEUE) queue.shift();
    queue.push(event);
    if (queue.length >= MAX_BATCH) flush();
    return true;
  };

  const flush = () => {
    if (!enabled || queue.length === 0) return;
    const ids = ensureIds();
    if (!ids) return; // 동의 전 — 큐에 둔다
    while (queue.length > 0) {
      const events = queue.splice(0, MAX_BATCH) as AnalyticsClientEvent[];
      const batch: AnalyticsBatch = {
        storeCode: options.storeCode,
        ...ids,
        events,
        ...(env.webdriver() ? { context: { webdriver: true } } : {}),
      };
      env.send(endpoint, JSON.stringify(batch));
    }
  };

  const occurredAt = () => new Date(env.now()).toISOString();

  /** 지금 페이지의 체류를 한 번 보낸다(이동·숨김·닫힘 중 먼저 오는 때) */
  const endPage = () => {
    if (!pageViewId || engagementSent || !pageAccepted) return;
    if (visibleSince !== null) {
      visibleMs += env.now() - visibleSince;
      visibleSince = env.visible() ? env.now() : null;
    }
    engagementSent = true;
    push(
      {
        name: "page_engagement",
        occurredAt: occurredAt(),
        url: pageHref,
        pageViewId,
        visibleMs: Math.max(0, Math.round(visibleMs)),
      },
      `engagement:${pageViewId}`,
    );
  };

  const startPage = () => {
    const href = env.href();
    let key = href;
    try {
      const url = new URL(href);
      key = `${url.pathname}${url.search}`; // 해시만 바뀐 이동은 새 페이지가 아니다
    } catch {
      // 그대로 쓴다
    }
    if (key === pageKey) return;
    endPage();
    pageKey = key;
    pageHref = href;
    pageViewId = env.randomId();
    visibleMs = 0;
    visibleSince = env.visible() ? env.now() : null;
    engagementSent = false;
    const referrer = firstPage ? env.referrer() : "";
    pageAccepted = push(
      {
        name: "page_view",
        occurredAt: occurredAt(),
        url: href,
        pageViewId,
        ...(referrer ? { referrer } : {}),
      },
      `page:${pageViewId}`,
    );
    // 외부 유입(리퍼러)은 실제로 보낸 첫 페이지뷰에만 싣는다 — 거부 중 버린 페이지뷰가 가져가지 않게
    if (pageAccepted) firstPage = false;
  };

  /** 프리렌더·숨은 탭은 화면에 보이는 순간 첫 페이지뷰를 보낸다 */
  const startWhenVisible = () => {
    if (!env.prerendering() && env.visible()) {
      startPage();
      return;
    }
    const tryStart = () => {
      if (!pageViewId && !env.prerendering() && env.visible()) startPage();
    };
    cleanups.push(env.on("prerenderingchange", tryStart), env.on("visibilitychange", tryStart));
  };

  cleanups.push(
    env.on("visibilitychange", () => {
      if (env.visible()) {
        if (pageViewId && visibleSince === null) visibleSince = env.now();
        return;
      }
      endPage();
      flush();
    }),
    env.on("pagehide", () => {
      endPage();
      flush();
    }),
    env.setInterval(flush, options.flushIntervalMs ?? 5_000),
  );

  if (options.autoPageViews !== false) {
    startWhenVisible();
    cleanups.push(env.onNavigate(startPage));
  }

  return {
    track(input) {
      if (!pageViewId) startPage();
      if (!pageAccepted) return; // 페이지뷰가 버려진 페이지의 행동은 보내지 않는다
      const common = { occurredAt: occurredAt(), url: env.href(), pageViewId };
      switch (input.name) {
        case "product_view":
          push(
            {
              ...common,
              name: "product_view",
              productId: input.productId,
              ...(input.variantId ? { variantId: input.variantId } : {}),
            },
            `product:${pageViewId}:${input.productId}`,
          );
          return;
        case "product_list_view":
          push(
            {
              ...common,
              name: "product_list_view",
              listId: input.listId,
              productIds: input.productIds.slice(0, 100),
            },
            `list:${pageViewId}:${input.listId}`,
          );
          return;
        case "search":
          push(
            {
              ...common,
              name: "search",
              query: input.query.slice(0, 200),
              resultCount: input.resultCount,
            },
            `search:${pageViewId}:${input.query.trim().toLowerCase()}`,
          );
      }
    },
    page: startPage,
    setConsent(next) {
      consent = next;
      if (next === "denied") queue = [];
      if (next === "granted") {
        // 거부 중에 연 페이지는 페이지뷰가 없다 — 동의한 지금 그 페이지를 새로 센다
        if (pageViewId && !pageAccepted && options.autoPageViews !== false) {
          pageKey = "";
          startPage();
        }
        flush();
      }
    },
    ids: () => (enabled ? ensureIds() : null),
    flush,
    destroy() {
      for (const cleanup of cleanups.splice(0)) cleanup();
    },
  };
}

const noopAnalytics: Analytics = {
  track() {},
  page() {},
  setConsent() {},
  ids: () => null,
  flush() {},
  destroy() {},
};

function randomId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function browserEnv(): AnalyticsEnv {
  return {
    now: () => Date.now(),
    href: () => location.href,
    referrer: () => document.referrer,
    hostname: () => location.hostname,
    getCookie(name) {
      for (const part of document.cookie.split(";")) {
        const [key, ...rest] = part.trim().split("=");
        if (key === name) return safeDecode(rest.join("="));
      }
      return null;
    },
    setCookie(name, value, maxAgeSec, domain) {
      // biome-ignore lint/suspicious/noDocumentCookie: 방문 식별자는 SSR 서버도 읽어야 해서 1st-party 쿠키에 둔다
      document.cookie = [
        `${name}=${encodeURIComponent(value)}`,
        "path=/",
        `max-age=${maxAgeSec}`,
        "samesite=lax",
        ...(domain ? [`domain=${domain}`] : []),
        ...(location.protocol === "https:" ? ["secure"] : []),
      ].join("; ");
    },
    send(url, body) {
      // text/plain은 CORS 프리플라이트가 없다. 페이지를 떠나는 순간에도 전송된다
      const blob = new Blob([body], { type: "text/plain;charset=UTF-8" });
      if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon(url, blob)) return;
      void fetch(url, {
        method: "POST",
        body,
        keepalive: true,
        credentials: "omit",
        headers: { "content-type": "text/plain;charset=UTF-8" },
      }).catch(() => {});
    },
    randomId,
    visible: () => document.visibilityState !== "hidden",
    prerendering: () => (document as Document & { prerendering?: boolean }).prerendering === true,
    webdriver: () => navigator.webdriver === true,
    on(event, fn) {
      const target: EventTarget = event === "pagehide" ? window : document;
      target.addEventListener(event, fn);
      return () => target.removeEventListener(event, fn);
    },
    onNavigate(fn) {
      // pushState·replaceState는 이벤트가 없어 감싼다. 원래 함수는 해제 때 되돌린다
      const push = history.pushState;
      const replace = history.replaceState;
      history.pushState = function (...args: Parameters<History["pushState"]>) {
        push.apply(this, args);
        queueMicrotask(fn);
      };
      history.replaceState = function (...args: Parameters<History["replaceState"]>) {
        replace.apply(this, args);
        queueMicrotask(fn);
      };
      window.addEventListener("popstate", fn);
      return () => {
        history.pushState = push;
        history.replaceState = replace;
        window.removeEventListener("popstate", fn);
      };
    },
    setInterval(fn, ms) {
      const id = window.setInterval(fn, ms);
      return () => window.clearInterval(id);
    },
  };
}
