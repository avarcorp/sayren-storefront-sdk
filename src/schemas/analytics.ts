import * as z from "zod";

/**
 * 방문 분석 이벤트 계약 — 브라우저 모듈(`@sayren/storefront-sdk/analytics`)과 수집 엔드포인트
 * (`POST /storefront/v1/events`)가 같은 스키마를 쓴다.
 *
 * 행동 이벤트(페이지뷰·상품 조회·목록 노출·검색·체류)는 브라우저가 보낸다. 거래 이벤트(장바구니·결제 시작·구매)는
 * 스토어프론트 API가 요청을 처리하면서 서버에서 기록하므로 브라우저가 보내지 않는다 — 매출·전환은 조작이나
 * 누락이 없는 서버 데이터로 계산한다.
 */

/** 방문자·세션 식별자 — SDK가 만드는 URL-safe 난수 */
export const analyticsIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);

/** 방문자 ID 쿠키(1년) · 세션 ID 쿠키(30분 비활동) 이름. SSR 서버도 같은 이름으로 읽는다 */
export const ANALYTICS_VISITOR_COOKIE = "sy_vid";
export const ANALYTICS_SESSION_COOKIE = "sy_sid";

/** 스토어프론트 API 요청에 실어 서버 거래 이벤트와 방문자·세션을 잇는 헤더 */
export const ANALYTICS_VISITOR_HEADER = "x-sayren-visitor";
export const ANALYTICS_SESSION_HEADER = "x-sayren-session";

/** 브라우저가 보내는 이벤트 이름 */
export const analyticsClientEventNameSchema = z.enum([
  "page_view",
  "page_engagement",
  "product_view",
  "product_list_view",
  "search",
]);
export type AnalyticsClientEventName = z.infer<typeof analyticsClientEventNameSchema>;

/** 서버가 기록하는 이벤트 이름 */
export const analyticsServerEventNameSchema = z.enum([
  "add_to_cart",
  "remove_from_cart",
  "begin_checkout",
  "purchase",
]);
export type AnalyticsServerEventName = z.infer<typeof analyticsServerEventNameSchema>;

export type AnalyticsEventName = AnalyticsClientEventName | AnalyticsServerEventName;

const text = (max: number) => z.string().trim().min(1).max(max);

const base = {
  /** 발생 시각(ISO 8601). 서버가 수신 시각 ±24시간으로 보정한다 */
  occurredAt: z.iso.datetime({ offset: true }),
  /** 이벤트가 난 페이지의 전체 URL. 서버가 경로와 utm_*만 남기고 나머지 쿼리는 버린다 */
  url: z.url().max(2048),
  /** 한 페이지뷰 안의 이벤트를 묶는 난수. `page_engagement`가 어느 페이지뷰의 체류인지 가리킨다 */
  pageViewId: analyticsIdSchema,
};

export const analyticsClientEventSchema = z.discriminatedUnion("name", [
  z.object({
    ...base,
    name: z.literal("page_view"),
    /** document.referrer. 서버는 호스트만 남긴다 */
    referrer: z.url().max(2048).optional(),
  }),
  z.object({
    ...base,
    name: z.literal("page_engagement"),
    /** 페이지가 화면에 보인 누적 시간(ms) */
    visibleMs: z
      .number()
      .int()
      .min(0)
      .max(24 * 3_600_000),
  }),
  z.object({
    ...base,
    name: z.literal("product_view"),
    productId: text(64),
    variantId: text(64).optional(),
  }),
  z.object({
    ...base,
    name: z.literal("product_list_view"),
    /** 목록 식별자 — 예: `category:cat_123`, `search`, `home:new` */
    listId: text(128),
    productIds: z.array(text(64)).max(100),
  }),
  z.object({
    ...base,
    name: z.literal("search"),
    query: text(200),
    resultCount: z.number().int().min(0),
  }),
]);
export type AnalyticsClientEvent = z.infer<typeof analyticsClientEventSchema>;

/** 한 번에 보내는 배치 — sendBeacon이라 헤더를 못 실어 테넌트·식별자를 본문에 싣는다 */
export const analyticsBatchSchema = z.object({
  storeCode: text(64),
  visitorId: analyticsIdSchema,
  sessionId: analyticsIdSchema,
  events: z.array(analyticsClientEventSchema).min(1).max(50),
  /** 봇 판정 보조 신호 */
  context: z
    .object({
      /** navigator.webdriver — 자동화 브라우저 */
      webdriver: z.boolean().optional(),
    })
    .optional(),
});
export type AnalyticsBatch = z.infer<typeof analyticsBatchSchema>;

/** 배치 본문 상한(바이트) — 서버가 넘는 요청을 거부한다 */
export const ANALYTICS_MAX_BATCH_BYTES = 32 * 1024;
