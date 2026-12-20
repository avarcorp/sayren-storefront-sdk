import * as z from "zod";

/**
 * 동의 종류 — 이용약관(`TERMS`)·개인정보 수집이용(`PRIVACY`)은 가입 필수, 마케팅 수신(`MARKETING`)은 선택이다.
 * 필수 동의는 철회할 수 없다(철회 = 탈퇴).
 */
export const consentKindSchema = z.enum(["TERMS", "PRIVACY", "MARKETING"]);
export type ConsentKind = z.infer<typeof consentKindSchema>;

/** 동의 이력의 한 줄이 무엇인가 — 동의했거나 철회했다 */
export const consentActionSchema = z.enum(["AGREED", "WITHDRAWN"]);
export type ConsentAction = z.infer<typeof consentActionSchema>;

/**
 * 동의가 일어난 경로. 값이 추가될 수 있어 모르는 값은 그대로 보여 준다.
 * `SIGNUP` 비밀번호 가입 · `SOCIAL_SIGNUP` 소셜 가입 · `DELEGATED` 셀러 자체 회원 연동 ·
 * `RECONSENT` 약관 개정 재동의 · `MEMBER_UPDATE` 구매자가 직접 변경 · `SELLER` 셀러가 처리
 */
export const consentSourceSchema = z.enum([
  "SIGNUP",
  "SOCIAL_SIGNUP",
  "DELEGATED",
  "RECONSENT",
  "MEMBER_UPDATE",
  "SELLER",
]);
export type ConsentSource = z.infer<typeof consentSourceSchema>;

/** 종류별 현재 동의 상태 */
export const consentStateSchema = z.object({
  kind: consentKindSchema,
  agreed: z.boolean(),
  /** 동의한 약관 버전. 마케팅은 버전이 없어 null이고, 동의 이력이 없으면 null이다 */
  agreedVersion: z.string().nullable(),
  /** 상점의 현재 약관 버전. 마케팅은 null */
  currentVersion: z.string().nullable(),
  /**
   * 상점이 정한 현재 약관 문서 주소. 재동의 화면에서 이 주소를 보여 준다.
   * 상점이 정하지 않았거나 마케팅이면 null이다(동의한 시점의 주소는 셀러가 보는 이력에 남는다).
   */
  currentDocumentUrl: z.string().nullable(),
  /** 마지막으로 동의·철회한 시각. 이력이 없으면 null */
  updatedAt: z.string().nullable(),
  /** 약관이 개정돼 다시 받아야 하는가. 마케팅은 항상 false */
  reconsentRequired: z.boolean(),
});
export type ConsentState = z.infer<typeof consentStateSchema>;

/** `GET /storefront/v1/me/consents` 응답 */
export const memberConsentsSchema = z.object({
  terms: consentStateSchema,
  privacy: consentStateSchema,
  marketing: consentStateSchema,
  /** 필수 동의 중 하나라도 다시 받아야 하면 true — `POST /me/consents`로 받는다 */
  reconsentRequired: z.boolean(),
});
export type MemberConsents = z.infer<typeof memberConsentsSchema>;

/**
 * `POST /storefront/v1/me/consents` 본문 — 바꿀 항목만 보낸다.
 * 필수 동의는 동의(`true`)만 보낼 수 있다. 이미 현재 버전에 동의한 항목은 이력을 더 남기지 않는다.
 */
export const consentUpdateRequestSchema = z
  .object({
    terms: z.literal(true).optional().describe("이용약관 재동의"),
    privacy: z.literal(true).optional().describe("개인정보 수집이용 재동의"),
    marketing: z.boolean().optional().describe("마케팅 수신 동의(false면 철회)"),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: "최소 1개 항목이 필요합니다",
  });
export type ConsentUpdateRequest = z.infer<typeof consentUpdateRequestSchema>;
