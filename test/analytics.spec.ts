import {
  type AnalyticsEnv,
  type AnalyticsOptions,
  createAnalyticsWith,
} from "../src/analytics/index";
import { analyticsIdsFromCookie } from "../src/analytics-ids";
import { type AnalyticsBatch, analyticsBatchSchema } from "../src/schemas/analytics";

/** 브라우저를 흉내 내는 환경 — 쿠키·전송·가시성·이동을 테스트가 조종한다 */
function fakeEnv(start = "https://shop.example.com/") {
  let href = start;
  let now = Date.UTC(2026, 8, 23, 12);
  let visible = true;
  let prerendering = false;
  let seq = 0;
  const cookies = new Map<string, string>();
  const sent: AnalyticsBatch[] = [];
  const listeners = new Map<string, Array<() => void>>();
  let navigate: (() => void) | null = null;
  let tick: (() => void) | null = null;
  const fire = (event: string) => {
    for (const fn of listeners.get(event) ?? []) fn();
  };
  const env: AnalyticsEnv = {
    now: () => now,
    href: () => href,
    referrer: () => "https://m.blog.naver.com/post",
    hostname: () => new URL(href).hostname,
    getCookie: (name) => cookies.get(name) ?? null,
    setCookie: (name, value) => {
      cookies.set(name, value);
    },
    send: (_url, body) => {
      sent.push(analyticsBatchSchema.parse(JSON.parse(body)));
    },
    randomId: () => `id_${String(++seq).padStart(16, "0")}`,
    visible: () => visible,
    prerendering: () => prerendering,
    webdriver: () => false,
    on: (event, fn) => {
      listeners.set(event, [...(listeners.get(event) ?? []), fn]);
      return () => {};
    },
    onNavigate: (fn) => {
      navigate = fn;
      return () => {};
    },
    setInterval: (fn) => {
      tick = fn;
      return () => {};
    },
  };
  return {
    env,
    cookies,
    sent,
    events: () => sent.flatMap((batch) => batch.events),
    go(next: string) {
      href = next;
      navigate?.();
    },
    advance(ms: number) {
      now += ms;
    },
    hide() {
      visible = false;
      fire("visibilitychange");
    },
    show() {
      visible = true;
      fire("visibilitychange");
    },
    setPrerendering(value: boolean) {
      prerendering = value;
      if (!value) fire("prerenderingchange");
    },
    tick: () => tick?.(),
  };
}

const opts = (extra: Partial<AnalyticsOptions> = {}): AnalyticsOptions => ({
  baseUrl: "https://api.sayren.io/storefront/v1/",
  storeCode: "mystore",
  consent: "granted",
  ...extra,
});

describe("analytics 브라우저 모듈", () => {
  it("첫 페이지뷰를 보내고, 같은 행동은 한 번만 보낸다", () => {
    const b = fakeEnv("https://shop.example.com/products/p1?utm_source=ig");
    const a = createAnalyticsWith(opts(), b.env);
    a.track({ name: "product_view", productId: "p1" });
    a.track({ name: "product_view", productId: "p1" }); // StrictMode 이중 실행
    a.page(); // 같은 경로 — 새 페이지뷰가 아니다
    b.tick();
    expect(b.events().map((e) => e.name)).toEqual(["page_view", "product_view"]);
    expect(b.events()[0]).toMatchObject({ referrer: "https://m.blog.naver.com/post" });
    expect(b.sent[0]).toMatchObject({ storeCode: "mystore" });
  });

  it("SPA 이동은 새 페이지뷰이고, 이전 페이지의 체류를 그 페이지 URL로 보낸다", () => {
    const b = fakeEnv("https://shop.example.com/");
    createAnalyticsWith(opts(), b.env);
    b.advance(12_000);
    b.go("https://shop.example.com/products/p1");
    b.go("https://shop.example.com/products/p1#reviews"); // 해시만 바뀜 — 새 페이지 아님
    b.tick();
    const events = b.events();
    expect(events.map((e) => e.name)).toEqual(["page_view", "page_engagement", "page_view"]);
    expect(events[1]).toMatchObject({ url: "https://shop.example.com/", visibleMs: 12_000 });
    // SPA 이동 페이지뷰에는 외부 리퍼러를 붙이지 않는다
    expect(events[2]).not.toHaveProperty("referrer");
  });

  it("숨김·닫힘에 체류를 한 번 보내고 바로 전송한다", () => {
    const b = fakeEnv();
    createAnalyticsWith(opts(), b.env);
    b.advance(3_000);
    b.hide();
    b.show();
    b.hide();
    expect(b.events().filter((e) => e.name === "page_engagement")).toHaveLength(1);
    expect(b.sent).toHaveLength(1);
  });

  it("프리렌더 중에는 보내지 않고 보이는 순간 페이지뷰를 보낸다", () => {
    const b = fakeEnv();
    const env = { ...b.env, prerendering: () => true };
    let prerendering = true;
    env.prerendering = () => prerendering;
    createAnalyticsWith(opts(), env);
    b.tick();
    expect(b.events()).toHaveLength(0);
    prerendering = false;
    b.setPrerendering(false);
    b.tick();
    expect(b.events().map((e) => e.name)).toEqual(["page_view"]);
  });

  it("동의 전에는 쿠키를 만들지 않고 큐에 두었다가 동의하면 보낸다. 거부하면 버린다", () => {
    const b = fakeEnv();
    const a = createAnalyticsWith(opts({ consent: "pending" }), b.env);
    b.tick();
    expect(b.sent).toHaveLength(0);
    expect(b.cookies.size).toBe(0);
    expect(a.ids()).toBeNull();
    a.setConsent("granted");
    expect(b.events().map((e) => e.name)).toEqual(["page_view"]);
    expect(a.ids()).toEqual({
      visitorId: b.cookies.get("sy_vid"),
      sessionId: b.cookies.get("sy_sid"),
    });

    const c = fakeEnv();
    const d = createAnalyticsWith(opts({ consent: "pending" }), c.env);
    d.setConsent("denied");
    d.track({ name: "search", query: "린넨", resultCount: 3 });
    c.tick();
    expect(c.sent).toHaveLength(0);
  });

  it("쿠키의 방문자·세션을 이어 쓰고, 다른 캠페인으로 들어오면 새 세션이다", () => {
    const b = fakeEnv("https://shop.example.com/");
    b.cookies.set("sy_vid", "visitor_existing_01");
    b.cookies.set("sy_sid", "session_existing_01");
    const a = createAnalyticsWith(opts(), b.env);
    expect(a.ids()).toEqual({ visitorId: "visitor_existing_01", sessionId: "session_existing_01" });

    const c = fakeEnv("https://shop.example.com/?utm_source=ig&utm_campaign=fw");
    c.cookies.set("sy_vid", "visitor_existing_01");
    c.cookies.set("sy_sid", "session_existing_01");
    const ids = createAnalyticsWith(opts(), c.env).ids();
    expect(ids?.visitorId).toBe("visitor_existing_01");
    expect(ids?.sessionId).not.toBe("session_existing_01");
  });

  it("개발 호스트에서는 보내지 않는다(debug로 켠다)", () => {
    const b = fakeEnv("http://localhost:4010/");
    createAnalyticsWith(opts(), b.env);
    b.tick();
    expect(b.sent).toHaveLength(0);
    const c = fakeEnv("http://localhost:4010/");
    createAnalyticsWith(opts({ debug: true }), c.env);
    c.tick();
    expect(c.sent).toHaveLength(1);
  });

  it("이름당 분당 30건을 넘기지 않고, 50건마다 나눠 보낸다", () => {
    const b = fakeEnv();
    const a = createAnalyticsWith(opts(), b.env);
    for (let i = 0; i < 40; i++) a.track({ name: "product_view", productId: `p${i}` });
    b.tick();
    expect(b.events().filter((e) => e.name === "product_view")).toHaveLength(30);
    for (const batch of b.sent) expect(batch.events.length).toBeLessThanOrEqual(50);
  });
});

describe("analytics 상한", () => {
  it("전체 분당 100건을 넘기지 않는다(서버 방문자 한도 120 아래)", () => {
    const b = fakeEnv();
    const a = createAnalyticsWith(opts(), b.env);
    for (let i = 0; i < 30; i++) a.track({ name: "product_view", productId: `p${i}` });
    for (let i = 0; i < 30; i++) a.track({ name: "search", query: `q${i}`, resultCount: 1 });
    for (let i = 0; i < 30; i++)
      a.track({ name: "product_list_view", listId: `l${i}`, productIds: [] });
    for (let i = 0; i < 30; i++) b.go(`https://shop.example.com/p/${i}`);
    b.tick();
    expect(b.events()).toHaveLength(100);
  });

  it("상한으로 버린 페이지뷰의 행동·체류는 보내지 않는다", () => {
    const b = fakeEnv();
    const a = createAnalyticsWith(opts(), b.env);
    // 첫 페이지뷰 + 29번 이동 = 페이지뷰 30건(상한)
    for (let i = 0; i < 29; i++) b.go(`https://shop.example.com/p/${i}`);
    b.go("https://shop.example.com/over-limit");
    a.track({ name: "product_view", productId: "p_over" });
    b.go("https://shop.example.com/next");
    b.tick();
    const events = b.events();
    expect(events.filter((e) => e.name === "page_view")).toHaveLength(30);
    expect(events.some((e) => e.url.endsWith("/over-limit"))).toBe(false);
    expect(events.some((e) => e.name === "product_view")).toBe(false);
  });
});

describe("동의 거부 → 동의", () => {
  it("거부 중에 연 페이지는 동의하는 순간 리퍼러와 함께 센다", () => {
    const b = fakeEnv();
    const a = createAnalyticsWith(opts({ consent: "denied" }), b.env);
    a.track({ name: "product_view", productId: "p1" }); // 거부 중 — 버린다
    a.setConsent("granted");
    a.track({ name: "product_view", productId: "p1" });
    b.tick();
    const events = b.events();
    expect(events.map((e) => e.name)).toEqual(["page_view", "product_view"]);
    expect(events[0]).toMatchObject({ referrer: "https://m.blog.naver.com/post" });
    expect(events[1]?.pageViewId).toBe(events[0]?.pageViewId);
  });
});

describe("analyticsIdsFromCookie", () => {
  it("SSR 요청 쿠키에서 형식이 맞는 식별자만 읽는다", () => {
    expect(
      analyticsIdsFromCookie("a=1; sy_vid=visitor_existing_01; sy_sid=session_existing_01"),
    ).toEqual({ visitorId: "visitor_existing_01", sessionId: "session_existing_01" });
    expect(analyticsIdsFromCookie("sy_vid=short; sy_sid=<script>")).toEqual({});
    expect(analyticsIdsFromCookie(null)).toEqual({});
    // 잘못된 퍼센트 인코딩은 던지지 않고 버린다(SSR 전체가 500이 되지 않게)
    expect(analyticsIdsFromCookie("sy_vid=%E0%A4%A; sy_sid=session_existing_01")).toEqual({
      sessionId: "session_existing_01",
    });
  });
});
