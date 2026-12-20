import * as z from "zod";

/**
 * 구매자 정보의 OIDC userinfo 표준 클레임(OpenID Connect Core 1.0 5.1). 이름은 표준 그대로 snake_case다.
 * 값이 없는 클레임은 응답에서 빠진다. 같은 형식이 관리 API(store-sdk `customerUserinfoSchema`)에도 있다.
 */

/** 생일 — `YYYY-MM-DD`, 연도를 모르면 `0000-MM-DD`(표준 형식) */
export const BIRTHDATE_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export const userinfoAddressSchema = z.object({
  formatted: z.string().optional(),
  street_address: z.string().optional(),
  locality: z.string().optional(),
  region: z.string().optional(),
  postal_code: z.string().optional(),
  country: z.string().optional().describe("ISO 3166-1 alpha-2"),
});

export const userinfoSchema = z
  .object({
    sub: z.string().describe("구매자 id(상점 안에서 유일)"),
    name: z.string().optional(),
    given_name: z.string().optional(),
    family_name: z.string().optional(),
    middle_name: z.string().optional(),
    nickname: z.string().optional(),
    preferred_username: z.string().optional(),
    profile: z.string().optional(),
    picture: z.string().optional(),
    website: z.string().optional(),
    email: z.string().optional(),
    email_verified: z
      .boolean()
      .optional()
      .describe("이메일 확인 여부 — 인증된 소셜 가입·셀러 위임만 true다. 비밀번호 가입은 false"),
    gender: z.string().optional().describe("표준 값은 `female`·`male`이고 다른 값도 온다"),
    birthdate: z.string().optional().describe("`YYYY-MM-DD`, 연도를 모르면 `0000-MM-DD`"),
    zoneinfo: z.string().optional().describe("IANA 시간대(예: `Asia/Seoul`)"),
    locale: z.string().optional().describe("BCP 47 언어 태그(예: `ko-KR`)"),
    phone_number: z.string().optional().describe("E.164(예: `+821012345678`)"),
    phone_number_verified: z.boolean().optional(),
    address: userinfoAddressSchema.optional().describe("기본 배송지에서 만든다"),
    updated_at: z.number().int().optional().describe("프로필을 바꾼 시각(epoch 초)"),
  })
  .describe("OIDC userinfo 표준 클레임");
export type Userinfo = z.infer<typeof userinfoSchema>;

const text = (max: number) => z.string().trim().min(1).max(max).nullable().optional();
const httpsUrl = z
  .url({ protocol: /^https$/ })
  .max(2048)
  .nullable()
  .optional()
  .describe("https 주소");

/** 시간대·언어 태그 검사 — 런타임(Intl)이 아는 값만 받는다 */
const zoneinfo = z
  .string()
  .max(64)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, "IANA 시간대가 아닙니다")
  .nullable()
  .optional();
const locale = z
  .string()
  .max(35)
  .refine((value) => {
    try {
      return Intl.getCanonicalLocales(value).length === 1;
    } catch {
      return false;
    }
  }, "BCP 47 언어 태그가 아닙니다")
  .nullable()
  .optional();
const birthdate = z
  .string()
  .regex(BIRTHDATE_PATTERN, "생일은 YYYY-MM-DD(연도를 모르면 0000-MM-DD)입니다")
  .refine((value) => {
    const [y, m, d] = value.split("-").map(Number) as [number, number, number];
    // 연도를 모르면 윤년(2000)으로 날짜만 본다
    const day = new Date(Date.UTC(y === 0 ? 2000 : y, m - 1, d));
    return day.getUTCMonth() === m - 1 && day.getUTCDate() === d;
  }, "없는 날짜입니다")
  .nullable()
  .optional();

/**
 * 구매자가 바꿀 수 있는 클레임 — 준 클레임만 바뀌고 null은 지운다. 생일은 한 번만 입력한다(바꾸는 것은 셀러다). `sub`·`email`·`phone_number`·`*_verified`·`updated_at`·`address`는 받지 않는다
 * (이메일·휴대폰은 각자의 칸, 주소는 배송지가 원천이다)
 */
export const userinfoInputSchema = z
  .strictObject({
    given_name: text(50),
    family_name: text(50),
    middle_name: text(50),
    nickname: text(50),
    preferred_username: text(50),
    profile: httpsUrl,
    picture: httpsUrl,
    website: httpsUrl,
    gender: text(30),
    birthdate: birthdate.describe(
      "`YYYY-MM-DD`, 연도를 모르면 `0000-MM-DD`. 한 번만 입력한다 — 이미 있으면 다른 값·null은 409 `BIRTHDATE_ALREADY_SET`, 같은 값은 변경 없음",
    ),
    zoneinfo,
    locale,
  })
  .describe("바꿀 OIDC 클레임 — 준 것만 바뀌고 null은 지운다");
export type UserinfoInput = z.infer<typeof userinfoInputSchema>;
