import { createStorefrontClient } from "../client";
import { ApiError, SAYREN_STOREFRONT_API_BASE_URL } from "../http";
import type {
  AnonymousSession,
  LoginRequest,
  MemberIdentities,
  PasswordResetRequest,
  SignupRequest,
  SocialProvider,
  TokenPair,
  WithdrawRequest,
} from "../schemas/auth";

/** 실패는 모두 이 클래스다 — 메인 엔트리의 `ApiError`와 같은 클래스라 어느 쪽으로 `instanceof`해도 된다 */
export { ApiError } from "../http";
export type {
  AnonymousSession,
  LoginRequest,
  MemberIdentities,
  PasswordResetRequest,
  SignupRequest,
  SocialProvider,
  TokenPair,
  WithdrawalBlockedDetails,
  WithdrawRequest,
} from "../schemas/auth";

/** 소셜 로그인 시작 결과 — `codeVerifier`와 `state`는 돌아올 때까지 서버 세션(httpOnly 쿠키 등)에 보관한다 */
export interface IdpStart {
  /** 구매자를 보낼 공급자 로그인 주소 */
  url: string;
  state: string;
  codeVerifier: string;
}

export interface IdpCallbackInput {
  /** 돌아온 주소의 `code`(성공) — 실패면 `error`가 온다 */
  code: string | null;
  /** 돌아온 주소의 `state` */
  state: string | null;
  /** `idp()`가 준 값 — 보관해 둔 것 */
  expectedState: string;
  codeVerifier: string;
  /** 비회원 장바구니 토큰 — 주면 회원 장바구니로 합친다 */
  cartToken?: string;
}

/** 소셜 로그인 실패 — 구매자가 취소했거나(`access_denied`) state가 맞지 않는다 */
export class IdpCallbackError extends Error {
  constructor(
    public readonly reason: "access_denied" | "state_mismatch" | "missing_code" | string,
  ) {
    super(`소셜 로그인을 마치지 못했습니다 (${reason})`);
    this.name = "IdpCallbackError";
  }
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomToken(bytes = 32): string {
  return base64url(globalThis.crypto.getRandomValues(new Uint8Array(bytes)));
}

async function s256(verifier: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  return base64url(new Uint8Array(digest));
}

export interface StorefrontAuthOptions {
  /** 스토어프론트 API 주소. 생략하면 운영 주소(`https://api.sayren.io/storefront/v1`) */
  baseUrl?: string;
  /** 테넌트 상점 코드 — `X-Store-Code` 헤더로 보낸다 */
  storeCode: string;
  fetch?: typeof globalThis.fetch;
}

/**
 * 구매자 인증 — 화면은 스토어프론트가 그리고, 계정 저장과 인증 처리는 sayren이 한다.
 * 어느 방식으로 로그인해도 결과는 같은 구매자 토큰(`TokenPair`)이고 `/me/*`·장바구니·주문 API에 그대로 쓴다.
 *
 * 토큰 보관은 앱 몫이다. 서버(loader·action)에서 호출하고 httpOnly 쿠키에 두기를 권한다.
 *
 * ```ts
 * const auth = createStorefrontAuth({ baseUrl, storeCode });
 * const guest = await auth.anonymous();                         // 비회원: 장바구니 토큰
 * const tokens = await auth.session({ email, password, cartToken: guest.cartToken });
 * ```
 */
export function createStorefrontAuth(options: StorefrontAuthOptions) {
  const client = (accessToken?: string) =>
    createStorefrontClient({
      baseUrl: options.baseUrl ?? SAYREN_STOREFRONT_API_BASE_URL,
      storeCode: options.storeCode,
      accessToken,
      fetch: options.fetch,
    });

  return {
    /**
     * 비회원 익명 세션 — 구매자 계정을 만들지 않는다. `cartToken`을 `X-Cart-Token`으로 보내면 장바구니·
     * 비회원 주문이 쌓이고, `session()`·`signUp()`에 실으면 회원 장바구니로 병합된 뒤 닫힌다.
     * 마지막 활동 후 30일이 지나면 만료된다.
     */
    anonymous(): Promise<AnonymousSession> {
      return client().auth.anonymous();
    },
    /** 이메일·비밀번호 로그인. `cartToken`을 주면 비회원 장바구니를 병합한다 */
    session(body: LoginRequest): Promise<TokenPair> {
      return client().auth.login(body);
    },
    /**
     * 비밀번호 재설정 메일 요청 — 그 이메일의 구매자에게 재설정 메일을 보낸다. 가입 여부를 드러내지 않도록 늘 성공한다.
     * 메일 링크는 sayren이 호스팅하는 재설정 화면이고, 바꾼 뒤 `successUrl?passwordReset=done`으로 돌아온다
     */
    requestPasswordReset(body: PasswordResetRequest): Promise<void> {
      return client().auth.requestPasswordReset(body);
    },
    /** 회원가입 — 가입과 동시에 로그인 토큰을 받는다. `cartToken`을 주면 장바구니를 병합한다 */
    signUp(body: SignupRequest): Promise<TokenPair> {
      return client().auth.signup(body);
    },
    /**
     * 소셜 로그인 시작 — PKCE(S256)와 state를 만들고 공급자 로그인 주소를 받는다. 반환한 `state`·`codeVerifier`를
     * 서버 세션에 보관하고 구매자를 `url`로 보낸다. 로그인을 마치면 `redirectUri`로 `?code=&state=`가 붙어 돌아온다.
     * `redirectUri`는 스토어프론트 도메인 목록 안이어야 한다.
     *
     * 가입 화면에서 받은 약관 동의는 `agreements`로 함께 보낸다. **이 로그인으로 가입이 되는 경우에만** 이력에
     * 남고(기존 회원의 로그인이면 무시한다), 보내지 않으면 가입은 되지만 필수 동의 이력이 없어
     * `GET /me`의 `reconsentRequired`가 true다(첫 진입에서 `updateConsents()`로 받는다)
     */
    async idp(
      provider: SocialProvider,
      options: {
        redirectUri: string;
        agreements?: { terms: true; privacy: true; marketing?: boolean };
      },
    ): Promise<IdpStart> {
      const state = randomToken(24);
      const codeVerifier = randomToken(32);
      const { url } = await client().auth.idpAuthorize(provider, {
        redirectUri: options.redirectUri,
        codeChallenge: await s256(codeVerifier),
        state,
        agreements: options.agreements && {
          terms: true,
          privacy: true,
          marketing: options.agreements.marketing ?? false,
        },
      });
      return { url, state, codeVerifier };
    },
    /**
     * 소셜 로그인 마무리 — 돌아온 `code`를 구매자 토큰으로 바꾼다. state가 다르거나 구매자가 취소했으면
     * `IdpCallbackError`. code는 1회용이고 1분 안에 바꿔야 한다. 약관 동의는 `idp()`에서 받는다
     */
    idpCallback(input: IdpCallbackInput & { error?: string | null }): Promise<TokenPair> {
      if (input.error) return Promise.reject(new IdpCallbackError(input.error));
      if (!input.state || input.state !== input.expectedState) {
        return Promise.reject(new IdpCallbackError("state_mismatch"));
      }
      if (!input.code) return Promise.reject(new IdpCallbackError("missing_code"));
      return client().auth.idpToken({
        code: input.code,
        codeVerifier: input.codeVerifier,
        cartToken: input.cartToken,
      });
    },
    /** 로그인 수단 — 비밀번호가 있는지, 어떤 소셜 계정이 연결됐는지 */
    identities(accessToken: string): Promise<MemberIdentities> {
      return client(accessToken).auth.identities();
    },
    /**
     * 소셜 계정 연결 시작 — 로그인한 구매자에 공급자 계정을 붙인다. `idp()`처럼 `state`·`codeVerifier`를 보관하고
     * 구매자를 `url`로 보낸다. 돌아오면 `linkIdpCallback()`으로 마무리한다. 연결은 흐름을 시작한 구매자에게만 된다
     */
    async linkIdp(
      accessToken: string,
      provider: SocialProvider,
      options: { redirectUri: string },
    ): Promise<IdpStart> {
      const state = randomToken(24);
      const codeVerifier = randomToken(32);
      const { url } = await client(accessToken).auth.linkIdentityAuthorize(provider, {
        redirectUri: options.redirectUri,
        codeChallenge: await s256(codeVerifier),
        state,
      });
      return { url, state, codeVerifier };
    },
    /**
     * 소셜 계정 연결 마무리 — state를 비교하고 code를 바꿔 연결한다. 다른 구매자에 이미 연결된 계정이면
     * 409 `IDENTITY_IN_USE`, 같은 공급자의 다른 계정을 이미 연결했으면 409 `PROVIDER_ALREADY_LINKED`
     */
    linkIdpCallback(
      accessToken: string,
      provider: SocialProvider,
      input: Omit<IdpCallbackInput, "cartToken"> & { error?: string | null },
    ): Promise<MemberIdentities> {
      if (input.error) return Promise.reject(new IdpCallbackError(input.error));
      if (!input.state || input.state !== input.expectedState) {
        return Promise.reject(new IdpCallbackError("state_mismatch"));
      }
      if (!input.code) return Promise.reject(new IdpCallbackError("missing_code"));
      return client(accessToken).auth.linkIdentity(provider, {
        code: input.code,
        codeVerifier: input.codeVerifier,
      });
    },
    /** 소셜 계정 연결 해제 — 마지막 로그인 수단이면 409 `LAST_LOGIN_METHOD` */
    unlinkIdp(accessToken: string, provider: SocialProvider): Promise<MemberIdentities> {
      return client(accessToken).auth.unlinkIdentity(provider);
    },
    /** 토큰 갱신 — refreshToken은 한 번 쓰면 폐기되고 새 쌍이 온다(회전) */
    refresh(refreshToken: string): Promise<TokenPair> {
      return client().auth.refresh(refreshToken);
    },
    /**
     * 로그아웃 — 이 구매자의 refreshToken을 모두 폐기한다. 앱은 보관한 토큰을 지운다.
     * 액세스 토큰이 이미 만료됐으면(401) 서버에서 할 일이 없으므로 성공으로 본다.
     */
    async signOut(accessToken: string): Promise<void> {
      try {
        await client(accessToken).auth.logout();
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return;
        throw error;
      }
    },
    /**
     * 구매자 탈퇴 — 계정·배송지·위시리스트·장바구니·적립금을 지우고 토큰을 모두 무효로 만든다. 되돌릴 수 없다.
     * 주문·리뷰·문의 기록은 상점이 보관한다. 진행 중인 주문이나 처리 중인 클레임이 있으면
     * 409 `WITHDRAWAL_BLOCKED`(`error.details`: `WithdrawalBlockedDetails`)다. 앱은 성공 후 보관한 토큰을 지운다.
     */
    withdraw(accessToken: string, body: WithdrawRequest): Promise<void> {
      return client(accessToken).auth.withdraw(body);
    },
  };
}

export type StorefrontAuth = ReturnType<typeof createStorefrontAuth>;
