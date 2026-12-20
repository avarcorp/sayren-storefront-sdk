import * as z from "zod";
import { userinfoInputSchema } from "./userinfo";

export const tokenPairSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number().int(),
});

export type TokenPair = z.infer<typeof tokenPairSchema>;

/** 구매자 비밀번호 규칙 — 가입과 비밀번호 재설정이 같은 규칙이다 */
export const buyerPasswordSchema = z
  .string()
  .min(10, "비밀번호는 10자 이상이어야 합니다")
  .refine(
    (value) =>
      [/[a-zA-Z]/, /[0-9]/, /[^a-zA-Z0-9]/].filter((pattern) => pattern.test(value)).length >= 2,
    "영문/숫자/특수문자 중 2종 이상을 조합해야 합니다",
  );

export const signupRequestSchema = z.object({
  email: z.email(),
  password: buyerPasswordSchema,
  name: z.string().min(1).max(50),
  phone: z
    .string()
    .regex(/^01[0-9]{8,9}$/, "휴대폰 번호 형식이 아닙니다 (예: 01012345678)")
    .optional(),
  agreements: z.object({
    terms: z.literal(true),
    privacy: z.literal(true),
    marketing: z.boolean().default(false),
  }),
  /** 비회원 장바구니 토큰 — 가입과 함께 회원 장바구니로 옮긴다 */
  cartToken: z.string().optional(),
  /** OIDC 클레임(생일·성별 등) — 생략하면 비운다 */
  userinfo: userinfoInputSchema.optional(),
});

export type SignupRequest = z.infer<typeof signupRequestSchema>;

export const loginRequestSchema = z.object({
  email: z.email(),
  password: z.string().min(1),
  cartToken: z.string().optional(),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;

/**
 * 비회원 익명 세션 — `POST /auth/anonymous` 응답. `cartToken`을 `X-Cart-Token` 헤더로 보내면 장바구니와
 * 비회원 주문이 이 세션에 쌓인다. 구매자 계정이 아니므로 `/me/*`에는 쓸 수 없다.
 * 마지막 활동 후 30일이 지나거나 로그인·가입으로 회원 장바구니에 병합되면 더는 쓸 수 없다.
 */
export const anonymousSessionSchema = z.object({
  cartToken: z.string(),
  /** 이 시각까지 활동이 없으면 만료(ISO 8601). 쓸 때마다 늘어난다 */
  expiresAt: z.string(),
});

export type AnonymousSession = z.infer<typeof anonymousSessionSchema>;

/**
 * 구매자 탈퇴 — `POST /auth/withdraw`. 본인 확인으로 비밀번호를 다시 받는다.
 * 진행 중인 주문(결제 대기~배송 중)·클레임·결제가 있으면 409 `WITHDRAWAL_BLOCKED`, 비밀번호가 틀리면
 * 403 `PASSWORD_MISMATCH`다(로그인과 같은 5회 잠금).
 */
export const withdrawRequestSchema = z.object({
  /**
   * 비밀번호로 가입한 구매자는 필수. 소셜 로그인으로만 가입한 구매자는 비밀번호가 없어 생략하고, 대신 최근 10분 안에
   * 로그인한 액세스 토큰이어야 한다(아니면 403 `REAUTH_REQUIRED` — 다시 로그인한 뒤 호출)
   */
  password: z.string().min(1).optional(),
});

export type WithdrawRequest = z.infer<typeof withdrawRequestSchema>;

/** `WITHDRAWAL_BLOCKED`의 `error.details` — 탈퇴를 막는 항목 수 */
export const withdrawalBlockedDetailsSchema = z.object({
  /** 결제 대기~배송 중인 주문 상품 */
  inProgressOrderItems: z.number().int(),
  /** 처리 중인 취소·반품·교환 */
  openClaims: z.number().int(),
  /** 승인 중이거나 결제창이 열려 있을 수 있는 결제(결제창은 만료되면 풀린다) */
  pendingPayments: z.number().int(),
});

export type WithdrawalBlockedDetails = z.infer<typeof withdrawalBlockedDetailsSchema>;

/** 소셜 로그인 공급자 */
export const socialProviderSchema = z.enum(["kakao", "naver", "google"]);
export type SocialProvider = z.infer<typeof socialProviderSchema>;

/**
 * 소셜 가입 화면에서 받은 필수·선택 동의 — 공급자로 보내기 전에 함께 보낸다.
 *
 * **이 흐름으로 회원이 처음 만들어질 때만 쓴다.** 이미 있는 회원의 로그인이면 무시한다(동의는 늘어나지 않는다).
 * 보내지 않으면 필수 동의 이력이 남지 않아 `GET /me`의 `reconsentRequired`가 true가 되고,
 * 스토어프론트가 첫 진입에서 `POST /me/consents`로 받는다(가입 자체는 거부하지 않는다).
 */
export const idpAgreementsSchema = z.object({
  terms: z.literal(true),
  privacy: z.literal(true),
  marketing: z.boolean().default(false),
});
export type IdpAgreements = z.infer<typeof idpAgreementsSchema>;

/** `POST /auth/idp/{provider}/authorize` 본문 — PKCE(S256)와 state는 SDK가 만든다 */
export const idpAuthorizeRequestSchema = z.object({
  /** 로그인을 마치고 돌아올 스토어프론트 주소. 스토어프론트 도메인 목록 안이어야 한다 */
  redirectUri: z.url(),
  /** base64url(SHA-256(codeVerifier)) */
  codeChallenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  /** 스토어프론트가 만든 값 — 돌아올 때 그대로 붙어 온다. 세션에 저장해 두고 비교한다 */
  state: z.string().min(16).max(128),
  /** 가입이 되는 경우 남길 동의. 기존 회원 로그인이면 무시한다 */
  agreements: idpAgreementsSchema.optional(),
});
export type IdpAuthorizeRequest = z.infer<typeof idpAuthorizeRequestSchema>;

export const idpAuthorizeResponseSchema = z.object({
  /** 구매자를 보낼 공급자 로그인 주소 */
  url: z.url(),
});

/** `POST /auth/idp/token` 본문 — 돌아온 1회용 code를 구매자 토큰으로 바꾼다 */
export const idpTokenRequestSchema = z.object({
  code: z.string().min(1),
  codeVerifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
  /** 비회원 장바구니 토큰 — 주면 회원 장바구니로 합친다 */
  cartToken: z.string().optional(),
});
export type IdpTokenRequest = z.infer<typeof idpTokenRequestSchema>;

/** `GET /me/identities` — 구매자의 로그인 수단(비밀번호 여부와 연결된 소셜 계정) */
export const memberIdentitiesSchema = z.object({
  hasPassword: z.boolean(),
  /** 셀러 자체 회원 연동(구매자 위임)으로 들어온 구매자 — 그 로그인도 로그인 수단으로 센다 */
  hasExternalAuth: z.boolean(),
  identities: z.array(
    z.object({
      provider: socialProviderSchema,
      /** 공급자가 알려 준 이메일(참고값). 없을 수 있다 */
      email: z.string().nullable(),
      linkedAt: z.string(),
    }),
  ),
});
export type MemberIdentities = z.infer<typeof memberIdentitiesSchema>;

/** `POST /me/identities/{provider}` 본문 — 연결 흐름에서 돌아온 1회용 code와 PKCE verifier */
export const linkIdentityRequestSchema = z.object({
  code: z.string().min(1),
  codeVerifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
});
export type LinkIdentityRequest = z.infer<typeof linkIdentityRequestSchema>;

/**
 * 비밀번호 재설정 요청 — `POST /auth/password-reset`. 그 이메일로 비밀번호 재설정 메일을 보낸다.
 * 가입 여부를 드러내지 않도록 응답은 늘 204(본문 없음)다. 메일 링크는 sayren이 호스팅하는 재설정 화면이다
 */
export const passwordResetRequestSchema = z.object({
  email: z.email(),
  /**
   * 비밀번호를 바꾼 뒤 구매자를 보낼 스토어프론트 주소(https). 이 상점의 스토어프론트 도메인 안이어야 한다(아니면 400 `INVALID_SUCCESS_URL`).
   * 바꾼 뒤 `?passwordReset=done`을 붙여 이동한다. 생략하면 재설정 화면의 완료 안내에서 끝난다
   */
  successUrl: z.url().optional(),
});

export type PasswordResetRequest = z.infer<typeof passwordResetRequestSchema>;

/** 재설정 토큰 조회 — `POST /password-resets/inspect`(재설정 화면 전용, 상점 헤더 없음) */
export const passwordResetInspectRequestSchema = z.object({ token: z.string().min(1).max(200) });

export const passwordResetInspectResponseSchema = z.object({
  /** `VALID`: 변경할 수 있다, `EXPIRED`: 만료됐거나 이미 썼거나 없는 토큰 */
  status: z.enum(["VALID", "EXPIRED"]),
  store: z.object({
    name: z.string(),
    /** 상점 아이콘(정사각). 없으면 null — 화면은 상점 이름 첫 글자를 보인다 */
    iconUrl: z.string().nullable(),
    /** 스토어프론트 대표 주소. 없으면 null */
    url: z.string().nullable(),
  }),
  /** 가린 계정 이메일(`th***@gmail.com`). `EXPIRED`면 null */
  maskedEmail: z.string().nullable(),
});

export type PasswordResetInspectResponse = z.infer<typeof passwordResetInspectResponseSchema>;

/** 재설정 확정 — `POST /password-resets/confirm`(재설정 화면 전용) */
export const passwordResetConfirmRequestSchema = z.object({
  token: z.string().min(1).max(200),
  password: buyerPasswordSchema,
});

export const passwordResetConfirmResponseSchema = z.object({
  /** 요청에 실린 복귀 주소에 `passwordReset=done`을 붙인 값. 요청에 없었으면 null */
  successUrl: z.string().nullable(),
});
