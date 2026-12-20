import * as z from "zod";
import { commerceNumberField } from "./commerce-number";
import { claimStatusSchema } from "./common";

export const claimTypeSchema = z.enum(["CANCEL", "RETURN", "EXCHANGE"]);

export type ClaimType = z.infer<typeof claimTypeSchema>;

export const claimReasonSchema = z.enum([
  "CHANGE_OF_MIND",
  "WRONG_ORDER",
  "DEFECTIVE",
  "WRONG_DELIVERY",
  "DIFFERENT_FROM_PAGE",
  "DELAY",
]);

export type ClaimReason = z.infer<typeof claimReasonSchema>;

export const createClaimRequestSchema = z.object({
  type: claimTypeSchema,
  reason: claimReasonSchema,
  reasonDetail: z.string().max(1000).optional(),
  evidenceImages: z.array(z.url()).max(5).optional(),
  exchangeOptionId: z.string().optional(),
  quantity: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe(
      "취소·반품·교환할 수량. 생략하면 남은 수량 전체다. 남은 수량보다 크면 400 `INVALID_QUANTITY`",
    ),
});

export type CreateClaimRequest = z.infer<typeof createClaimRequestSchema>;

export const createClaimResultSchema = z.object({
  claimId: z.string(),
  claimNo: commerceNumberField(
    "클레임번호 — `C` + YYMMDD(KST) + 숫자 8자리. 취소·반품·교환 접수 단위 번호이고 생성 후 바뀌지 않습니다",
  ),
  status: z.literal("REQUESTED"),
  approved: z
    .boolean()
    .optional()
    .default(false)
    .describe(
      "접수와 함께 승인됐는가 — 주문 흐름이 이 단계의 취소를 「주문 취소」(즉시)로 켰으면 판매자 승인 없이 바로 취소·환불된다. " +
        "false면 판매자 확인을 기다린다. 서버는 항상 싣는다",
    ),
  expectedRefundAmount: z
    .number()
    .int()
    .nullable()
    .describe(
      "예상 환불액 — 수량 비율 상품 실결제 금액(쿠폰 할인을 뺀 금액) − 반품 배송비 − 조건부 무료배송 미달 차감 " +
        "− 쿠폰 조건 미달 차감(`couponChargeAmount`) + 되돌릴 쿠폰 차감. **배송비 환불은 여기 포함되지 않고 " +
        "`deliveryFeeRefundAmount`로 따로 온다**(승인 시점의 배송 묶음 상태로 확정되기 때문이다). " +
        "교환은 환불이 없어 null이다",
    ),
  claimDeliveryFee: z.number().int().describe("구매자가 부담하는 반품·교환 배송비. 원 단위"),
  quantity: z.number().int().describe("접수된 수량. 요청에서 생략하면 남은 수량 전체다"),
  deliveryFeeRefundAmount: z
    .number()
    .int()
    .describe("환불 예정 배송비. 배송 묶음이 모두 취소되거나 판매자 귀책일 때만 0보다 크다"),
  couponChargeAmount: z
    .number()
    .int()
    .optional()
    .default(0)
    .describe(
      "쿠폰 조건 미달 차감 예상액. 이 취소·반품으로 남은 주문상품이 쿠폰 조건(최소 주문 금액 등)을 잃으면 " +
        "남은 주문상품이 받던 쿠폰 할인을 환불액에서 뺀다. 예상 환불액에 이미 반영돼 있다. 서버는 항상 싣는다",
    ),
  couponChargeRefundAmount: z
    .number()
    .int()
    .optional()
    .default(0)
    .describe(
      "되돌릴 쿠폰 차감 예상액 — 앞선 취소·반품에서 뺀 쿠폰 조건 미달 차감 중 이번에 돌려받을 몫이다. " +
        "예상 환불액에 이미 반영돼 있다. 서버는 항상 싣는다",
    ),
  pointRefundAmount: z
    .number()
    .int()
    .optional()
    .default(0)
    .describe(
      "돌려받을 적립금 예상액 (원) — 결제에 쓴 적립금 중 이번 취소·반품 수량의 몫이다. 예상 환불액(현금)과 별개다. " +
        "차감은 현금에서 먼저 빼고 모자란 몫만 여기서 뺀다. 적립금을 쓰지 않은 주문은 0이다. 서버는 항상 싣는다",
    ),
});

export type CreateClaimResult = z.infer<typeof createClaimResultSchema>;

/**
 * 신청 전 미리보기 — 접수와 같은 판정·계산을 저장 없이 돌린다. 접수할 수 없으면 접수와 같은 오류(409 등)다.
 * 금액은 지금 시점의 예상값이다(차감은 접수 시각의 흐름 식으로 다시 계산한다)
 */
export const claimPreviewSchema = createClaimResultSchema
  .omit({ claimId: true, claimNo: true, status: true })
  .extend({
    deductAmount: z
      .number()
      .int()
      .describe(
        "흐름이 정한 취소 수수료(체크인·관람일까지 남은 기간 등). 예상 환불액에서 이미 뺐다. 수수료가 없으면 0",
      ),
  });

export type ClaimPreview = z.infer<typeof claimPreviewSchema>;

/**
 * 반품지 — 반품·교환 수거가 안내하는 주소다. 상점 주소록의 기본 반품지이거나,
 * 상품이 반품지를 따로 지정했으면 그 주소다.
 *
 * 취소 클레임은 보낼 물건이 없어 null이고, 반품지를 등록하지 않은 상점도 null이다.
 * 구매자가 직접 보내는 수거(`BUYER_SEND`)에 이 주소가 필요하다.
 */
export const claimReturnAddressSchema = z.object({
  name: z.string().describe("주소 이름(셀러가 붙인 별칭). 예: 본사 물류센터"),
  contactName: z.string().describe("수취인 이름"),
  phone: z.string().describe("연락처"),
  zipCode: z.string(),
  address1: z.string(),
  address2: z.string().nullable(),
});

export type ClaimReturnAddress = z.infer<typeof claimReturnAddressSchema>;

export const myClaimSchema = z.object({
  claimId: z.string(),
  claimNo: commerceNumberField(
    "클레임번호 — `C` + YYMMDD(KST) + 숫자 8자리. 취소·반품·교환 접수 단위 번호이고 생성 후 바뀌지 않습니다",
  ),
  type: claimTypeSchema,
  status: claimStatusSchema,
  orderItemId: z.string(),
  productName: z.string(),
  quantity: z.number().int().describe("접수된 수량"),
  reason: z.string(),
  expectedRefundAmount: z
    .number()
    .int()
    .nullable()
    .describe(
      "예상 환불액 — 수량 비율 상품 실결제 금액 − 반품 배송비 − 조건부 무료배송 미달 차감 − 쿠폰 조건 미달 차감 + 되돌릴 쿠폰 차감. " +
        "**배송비 환불은 포함되지 않고 `expectedDeliveryFeeRefundAmount`로 따로 온다.** 교환은 null이다",
    ),
  expectedDeliveryFeeRefundAmount: z
    .number()
    .int()
    .nullable()
    .describe(
      "예상 배송비 환불액. 배송 묶음이 모두 취소되거나 판매자 귀책일 때만 0보다 크다. " +
        "이 필드가 생기기 전에 접수된 클레임은 null이다",
    ),
  expectedPointRefundAmount: z
    .number()
    .int()
    .optional()
    .default(0)
    .describe(
      "예상 반환 적립금 (원) — 결제에 쓴 적립금 중 이 수량의 몫이다. 예상 환불액(현금)과 별개이고, 차감은 현금에서 먼저 뺀다. " +
        "교환·적립금을 쓰지 않은 주문은 0이다. 서버는 항상 싣는다",
    ),
  rejectReason: z
    .string()
    .nullable()
    .describe("판매자가 적은 거절 상세 사유. 거절(`REJECTED`) 클레임만 값이 있다"),
  returnAddress: claimReturnAddressSchema
    .nullable()
    .describe("반품·교환 물건을 보낼 반품지. 직접 보내는 수거 안내에 쓴다. 취소 클레임은 null"),
  requestedAt: z.string(),
  completedAt: z.string().nullable(),
});

export type MyClaim = z.infer<typeof myClaimSchema>;
