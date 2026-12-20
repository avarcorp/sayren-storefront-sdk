import * as z from "zod";
import { INTERNATIONAL_PHONE_PATTERN } from "./checkout";
import { userinfoInputSchema, userinfoSchema } from "./userinfo";

export const memberSchema = z.object({
  memberId: z.string(),
  /** 소셜 가입에서 공급자가 이메일을 주지 않았으면 null */
  email: z.email().nullable(),
  name: z.string(),
  phone: z.string().nullable(),
  point: z.number().int(),
  marketingAgreed: z.boolean(),
  joinedAt: z.string(),
  reconsentRequired: z
    .boolean()
    .describe(
      "약관이 개정돼 필수 동의를 다시 받아야 하는가. true면 `GET /me/consents`로 어떤 항목인지 확인하고 " +
        "`POST /me/consents`로 받는다. 받기 전에도 상점 이용은 막히지 않는다",
    ),
  userinfo: userinfoSchema.optional().describe("OIDC userinfo 표준 클레임. 서버는 항상 싣는다"),
});

export type Member = z.infer<typeof memberSchema>;

export const updateProfileRequestSchema = z
  .object({
    name: z.string().max(50).optional(),
    phone: z.string().optional(),
    marketingAgreed: z.boolean().optional(),
    userinfo: userinfoInputSchema.optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: "최소 1개 필드가 필요합니다",
  });

export type UpdateProfileRequest = z.infer<typeof updateProfileRequestSchema>;

export const memberAddressSchema = z.object({
  addressId: z.string(),
  alias: z.string(),
  isDefault: z.boolean(),
  receiverName: z.string(),
  phone: z.string(),
  zipCode: z.string().describe("우편번호. 해외 배송지는 그 나라 우편번호이고 없으면 빈 문자열이다"),
  address1: z.string(),
  address2: z.string().nullable(),
  countryCode: z
    .string()
    .optional()
    .default("KR")
    .describe("국가(ISO 3166-1 alpha-2). 옛 서버 응답은 KR"),
  city: z.string().nullable().optional().default(null).describe("해외 배송지의 도시. 국내는 null"),
  region: z
    .string()
    .nullable()
    .optional()
    .default(null)
    .describe("해외 배송지의 주·도·현. 국내는 null"),
});

export type MemberAddress = z.infer<typeof memberAddressSchema>;

export const memberAddressRequestSchema = z.object({
  alias: z.string().min(1).max(20),
  receiverName: z.string().min(1).max(50),
  phone: z.string().regex(/^01[0-9]{8,9}$/),
  zipCode: z.string().regex(/^[0-9]{5}$/),
  address1: z.string().min(1),
  address2: z.string().optional(),
  isDefault: z.boolean().default(false),
});

export type MemberAddressRequest = z.infer<typeof memberAddressRequestSchema>;

/**
 * 해외 배송지 등록·수정 — 형식은 결제 시작의 해외 배송지(`internationalShippingAddressInputSchema`)와 같다.
 * `countryCode`가 `KR`이 아닌 주소다. 국내 주소는 `memberAddressRequestSchema`다
 */
export const internationalMemberAddressRequestSchema = z.object({
  alias: z.string().min(1).max(20),
  countryCode: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .refine((code) => code !== "KR", "국내 주소는 `zipCode` 형식으로 보냅니다"),
  receiverName: z.string().min(1).max(50),
  phone: z.string().regex(INTERNATIONAL_PHONE_PATTERN),
  postalCode: z.string().trim().min(1).max(16).optional(),
  region: z.string().max(100).optional(),
  city: z.string().min(1).max(100),
  address1: z.string().min(1).max(200),
  address2: z.string().max(200).optional(),
  isDefault: z.boolean().default(false),
});

export type InternationalMemberAddressRequest = z.infer<
  typeof internationalMemberAddressRequestSchema
>;

/** 배송지 등록·수정 본문 — 국내 또는 해외 */
export const memberAddressWriteSchema = z.union([
  memberAddressRequestSchema,
  internationalMemberAddressRequestSchema,
]);

export type MemberAddressWrite = z.infer<typeof memberAddressWriteSchema>;

/** `POST /me/wishlist` 응답 — 이미 찜한 상품이어도 같은 응답이다 */
export const wishlistAddResultSchema = z.object({
  productId: z.string(),
  wished: z.literal(true),
});

export type WishlistAddResult = z.infer<typeof wishlistAddResultSchema>;
