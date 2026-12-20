import * as z from "zod";
import { pageSchema } from "./common";

/**
 * 적립금 — 상점 적립 정책 안내와 구매자 잔액·내역. 금액은 원 단위 정수다.
 * 적립금 사용(주문서·결제)은 다음 단계에서 가산한다.
 */

/** `GET /point-policy` — 상점 적립 정책(인증 없음, 상점 단위). 리뷰 작성·주문 화면의 혜택 안내에 쓴다 */
export const storefrontPointPolicySchema = z.object({
  reviewReward: z
    .object({
      enabled: z.boolean().describe("리뷰 적립 사용 여부. false면 리뷰 혜택 안내를 그리지 않는다"),
      textPoint: z.number().int().describe("리뷰를 작성하면 주는 적립금(원)"),
      photoPoint: z
        .number()
        .int()
        .describe("사진 리뷰에 더 주는 적립금(원). 사진 리뷰는 `textPoint + photoPoint`다"),
    })
    .describe("리뷰 적립"),
  purchaseEarn: z
    .object({
      enabled: z.boolean().describe("구매 적립 사용 여부"),
      rateBp: z
        .number()
        .int()
        .describe("상점 기본 구매 적립률(만분율, 100 = 1%). 상품마다 다를 수 있다"),
    })
    .describe("구매 적립 — 구매확정 때 실결제 금액(배송비 제외) × 적립률을 준다"),
  expiryDays: z.number().int().nullable().describe("적립금 유효 기간(일). 정하지 않았으면 null"),
  review: z
    .object({
      writableDays: z.number().int().describe("구매확정 뒤 리뷰를 쓸 수 있는 기간(일)"),
      editableDays: z.number().int().describe("리뷰를 쓴 뒤 고칠 수 있는 기간(일)"),
    })
    .describe("리뷰 작성·수정 기한"),
});
export type StorefrontPointPolicy = z.infer<typeof storefrontPointPolicySchema>;

/** `GET /me/points` — 내 적립금 */
export const memberPointsSchema = z.object({
  balance: z.number().int().describe("잔액"),
  expiringSoon: z.number().int().describe("30일 안에 소멸할 금액"),
});
export type MemberPoints = z.infer<typeof memberPointsSchema>;

/** 내 적립금 내역 한 줄 — 셀러 메모는 싣지 않는다 */
export const memberPointEntrySchema = z.object({
  entryId: z.string(),
  type: z
    .string()
    .describe(
      "유형. `EARN_REVIEW` 리뷰 적립 · `REVOKE_REVIEW` 리뷰 삭제 회수 · `EARN_PURCHASE` 구매 적립 · `EXPIRE` 소멸 · `ADJUST` 상점 지급·차감 · " +
        "`OPENING` 기존 적립금 · `USE_RESERVE` 결제 사용 · `USE_RELEASE` 결제가 실패·만료되어 되돌림 · `REFUND_RESTORE` 취소·반품 환불로 반환 · `EARN_COUPON` 적립금 지급 쿠폰. " +
        "값이 추가될 수 있어 문자열로 받는다",
    ),
  amount: z.number().int().describe("변동액. 적립 +, 회수·차감·소멸 −"),
  balanceAfter: z.number().int().describe("이 변동 직후 잔액"),
  createdAt: z.string(),
});
export type MemberPointEntry = z.infer<typeof memberPointEntrySchema>;

export const memberPointEntryPageSchema = pageSchema(memberPointEntrySchema);
