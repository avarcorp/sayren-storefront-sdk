/**
 * `@sayren/storefront-sdk/server` — sayren 호스팅(`{slug}.sayren.co`·내 도메인)에서 도는 사이트의 서버 코드가 구매자 세션을 다룬다.
 *
 * 구매자 세션 쿠키는 플랫폼이 소유한다. 사이트 코드는 토큰을 저장하거나 갱신하지 않는다.
 * - 요청마다 플랫폼이 넘긴 구매자 액세스 토큰을 `buyerTokenOf(request)`로 읽는다(로그인하지 않았으면 null). 만료가 가까우면 플랫폼이 미리 갱신해 둔다.
 * - 로그인에 성공하면 응답에 `sessionSetHeader(tokens)`를, 로그아웃하면 `sessionClearHeader()`를 실어 보낸다. 플랫폼이 쿠키로 바꾼다.
 *
 * 리프레시 토큰은 사이트 코드에 닿지 않는다(쿠키를 사이트에 넘기지 않는다). 브라우저 번들에서 쓰지 않는다 — 서버 코드 전용이다.
 */

/** 플랫폼이 사이트에 넘기는 구매자 액세스 토큰 헤더 */
export const BUYER_TOKEN_HEADER = "x-sayren-buyer-token";
/** 사이트가 플랫폼에 로그인·로그아웃을 알리는 응답 헤더 */
export const SESSION_HEADER = "x-sayren-session";

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  /** 액세스 토큰 수명(초) — 로그인 응답의 `expiresIn` */
  expiresIn: number;
}

/** 이 요청의 구매자 액세스 토큰. 로그인하지 않았으면 null */
export function buyerTokenOf(request: Request): string | null {
  const value = request.headers.get(BUYER_TOKEN_HEADER)?.trim();
  return value ? value : null;
}

function base64url(text: string): string {
  let bin = "";
  for (const byte of new TextEncoder().encode(text)) bin += String.fromCharCode(byte);
  return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** 로그인 응답에 싣는 헤더 — `headers.set(...sessionSetHeader(tokens))` */
export function sessionSetHeader(tokens: SessionTokens): [string, string] {
  const payload = {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresIn: tokens.expiresIn,
  };
  return [SESSION_HEADER, `set ${base64url(JSON.stringify(payload))}`];
}

/** 로그아웃 응답에 싣는 헤더 */
export function sessionClearHeader(): [string, string] {
  return [SESSION_HEADER, "clear"];
}
