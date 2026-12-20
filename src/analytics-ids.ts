import {
  ANALYTICS_SESSION_COOKIE,
  ANALYTICS_VISITOR_COOKIE,
  analyticsIdSchema,
} from "./schemas/analytics";

/**
 * 요청의 Cookie 헤더에서 방문자·세션 ID를 읽는다 — SSR 서버가 스토어프론트 API를 부를 때 쓴다.
 * 브라우저 모듈(`@sayren/storefront-sdk/analytics`)이 셀러 도메인에 남긴 쿠키다. 형식이 틀린 값은 버린다.
 *
 * ```ts
 * const ids = analyticsIdsFromCookie(request.headers.get("cookie"));
 * createStorefrontClient({ baseUrl, storeCode, ...ids });
 * ```
 */
export function analyticsIdsFromCookie(cookieHeader: string | null | undefined): {
  visitorId?: string;
  sessionId?: string;
} {
  if (!cookieHeader) return {};
  const pick = (name: string) => {
    for (const part of cookieHeader.split(";")) {
      const [key, ...rest] = part.trim().split("=");
      if (key !== name) continue;
      const value = safeDecode(rest.join("="));
      return value !== null && analyticsIdSchema.safeParse(value).success ? value : undefined;
    }
    return undefined;
  };
  const visitorId = pick(ANALYTICS_VISITOR_COOKIE);
  const sessionId = pick(ANALYTICS_SESSION_COOKIE);
  return { ...(visitorId ? { visitorId } : {}), ...(sessionId ? { sessionId } : {}) };
}

/** 잘못된 퍼센트 인코딩(`%E0%A4`)은 URIError를 던진다 — 쿠키 하나 때문에 SSR 전체가 500이 되지 않게 버린다 */
export function safeDecode(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}
