import * as z from "zod";
import { easyPayProviderResponseSchema, responsePaymentMethodSchema } from "./checkout";
import { flowActionSchema, flowStateSchema, orderStepSchema } from "./commerce-flow";
import { commerceNumberField } from "./commerce-number";
import { orderItemStatusSchema } from "./common";
import { myOrderItemFulfillmentSnapshotSchema } from "./fulfillment";
import { lineSelectionResponseShape } from "./product-options";

export const myOrderItemSchema = z.object({
  orderItemId: z.string(),
  orderItemNo: commerceNumberField(
    "상품주문번호 — 주문번호 + 줄 순번 2자리. 취소·반품·교환 문의에 쓰는 번호입니다",
  ),
  productId: z.string(),
  productName: z.string(),
  thumbnailUrl: z.url().nullable().describe("주문 시점의 대표 이미지. 없었으면 null"),
  optionName: z.string().nullable(),
  ...lineSelectionResponseShape,
  quantity: z.number().int().describe("주문 수량"),
  // 두 수량은 서버가 언제나 함께 싣는다. `store-sdk`의 `orderItemSchema`와 같은 규칙으로 **둘 다 필수**다 —
  // 응답 스키마는 OpenAPI 계약이기도 해서 기본값을 두면 선택 필드로 문서화되고, 필드가 빠진 응답이
  // 조용히 0으로 읽혀 남은 수량을 잘못 계산한다
  canceledQuantity: z
    .number()
    .int()
    .describe("취소·반품으로 환불된 누적 수량. 부분 취소가 없었으면 0이다"),
  activeQuantity: z
    .number()
    .int()
    .describe("남은 수량 (`quantity` − `canceledQuantity`). 취소·반품·교환 요청 수량의 상한이다"),
  totalPrice: z.number().int().describe("주문상품 금액 (즉시할인 반영, 쿠폰 전)"),
  couponDiscountAmount: z
    .number()
    .int()
    .optional()
    .default(0)
    .describe(
      "이 주문상품에 배분된 쿠폰 할인. 실결제 금액은 `totalPrice − couponDiscountAmount`다. 쿠폰이 없으면 0. 서버는 항상 싣는다",
    ),
  pointAllocation: z
    .number()
    .int()
    .optional()
    .default(0)
    .describe(
      "이 주문상품에 쓴 적립금 (원). 현금 실결제는 `totalPrice − couponDiscountAmount − pointAllocation`이다. 적립금을 쓰지 않았으면 0. 서버는 항상 싣는다",
    ),
  status: orderItemStatusSchema,
  fulfillmentSnapshot: myOrderItemFulfillmentSnapshotSchema.describe(
    "주문 시점 이행 스냅샷. `type`이 주문 시점 상품 유형이다. 배송 없는 상품(`MANUAL`)이면 `DELIVERED`는 제공 완료다",
  ),
  fulfillment: z
    .object({
      status: z
        .string()
        .describe(
          "제공 상태. `FULFILLED`(제공함)·`REVOKED`(전량 취소·환불로 회수함). 값이 추가될 수 있어 문자열로 받는다",
        ),
      fulfilledAt: z.string().describe("제공 시각 (ISO 8601)"),
      note: z.string().nullable().describe("판매자가 제공 처리 때 남긴 이용 안내. 없으면 null"),
    })
    .nullable()
    .optional()
    .default(null)
    .describe(
      "배송 없는 상품의 제공 기록. 제공 전이거나 배송 상품이면 null이다. " +
        "배송 없는 상품의 `DELIVERED`는 제공 완료로 표시한다. 서버는 항상 싣는다",
    ),
  claimStatus: z.string().nullable(),
  reviewWritten: z.boolean(),
  reviewWritable: z
    .boolean()
    .optional()
    .describe(
      "지금 리뷰를 쓸 수 있는가 — 구매확정·미작성·작성 기한 안이면 true. 비회원 주문은 false. 서버는 항상 싣는다",
    ),
  autoDecisionDate: z.string().nullable(),
  flow: z
    .object({
      key: z.string().describe("흐름 key. 상점 안에서 유일하고 바뀌지 않는다"),
      version: z.number().int().describe("이 주문상품이 따르는 흐름 버전"),
    })
    .optional()
    .describe(
      "이 주문상품이 따르는 흐름. 흐름과 스토어프론트를 같은 셀러가 고친다면 `flow.key` + `flowState.key`로 분기할 수 있다 — 한 번 게시한 상태 key는 바뀌지 않는다. 여러 흐름을 모르는 범용 화면은 `step.type`·`actions`로 그린다. 플로우가 없는 주문상품은 없다",
    ),
  flowState: flowStateSchema
    .optional()
    .describe("주문 플로우의 지금 상태. 플로우가 없는 주문상품은 없다"),
  actions: z
    .array(flowActionSchema)
    .optional()
    .describe(
      "지금 할 수 있는 행동. 화면은 이 목록으로 버튼을 그린다(상태 이름으로 분기하지 않는다)",
    ),
  flowBranches: z
    .array(flowStateSchema)
    .optional()
    .describe(
      "진행 위치가 둘 이상(병렬 진행·하위 흐름)이면 각 위치의 상태. `flowState`는 그 가운데 가장 앞 단계다",
    ),
  step: orderStepSchema
    .optional()
    .describe(
      "지금 단계 요약 — `type`으로 화면을 고르고 `actions`의 입력 칸으로 폼을 그린다. 플로우가 없는 주문상품은 없다",
    ),
});

export type MyOrderItem = z.infer<typeof myOrderItemSchema>;

/**
 * 주문 응답의 배송지 — 결제 요청 시 저장된 스냅샷. 요청 스키마(`shippingAddressInputSchema`)와 분리한 응답 스키마라
 * 형식 검증(regex·길이)을 하지 않는다. 입력하지 않은 선택 필드는 null로 오거나 빠질 수 있다.
 */
export const orderShippingAddressSchema = z.object({
  receiverName: z.string(),
  phone: z.string(),
  zipCode: z.string().describe("우편번호. 해외 배송지는 `postalCode` 값이고 없으면 빈 문자열이다"),
  countryCode: z.string().optional().describe("배송 국가. 없으면 국내(KR)다"),
  region: z.string().nullish().describe("해외 배송지의 1차 행정 구역. 없으면 null이거나 없다"),
  city: z.string().nullish().describe("해외 배송지의 도시. 국내 배송지는 없다"),
  address1: z.string(),
  address2: z.string().nullish().describe("상세 주소. 입력하지 않았으면 null이거나 없다"),
  deliveryMemo: z.string().nullish().describe("배송 메모. 입력하지 않았으면 null이거나 없다"),
  entranceCode: z
    .string()
    .nullish()
    .describe("공동현관 출입번호. 입력하지 않았으면 null이거나 없다"),
});

export type OrderShippingAddress = z.infer<typeof orderShippingAddressSchema>;

/**
 * 결제를 기다리는 결제 요청 — 판매자가 주문에 붙인 추가 결제(주문 흐름의 결제 요청 단계 포함)다.
 * `checkoutUrl`이 구매자가 여는 결제 링크다. 결제되거나 기한이 지나면 목록에서 빠진다
 */
export const myOrderPaymentRequestSchema = z.object({
  checkoutId: z.string(),
  checkoutUrl: z.string().describe("결제 링크(결제 페이지 주소). 구매자에게 그대로 열어 준다"),
  currency: z.string().describe("통화(ISO 4217). 금액은 이 통화의 최소 단위다"),
  totalAmount: z.number().int().describe("결제할 금액"),
  expiresAt: z.string().describe("결제 기한(ISO 8601). 지나면 결제할 수 없다"),
  items: z
    .array(
      z.object({
        productName: z.string(),
        optionName: z.string().nullable(),
        quantity: z.number().int(),
        totalPrice: z.number().int(),
      }),
    )
    .describe("결제할 줄"),
});
export type MyOrderPaymentRequest = z.infer<typeof myOrderPaymentRequestSchema>;

export const myOrderSchema = z.object({
  orderId: z.string(),
  progressStatus: orderItemStatusSchema
    .optional()
    .describe(
      "진행 중 주문상품 가운데 가장 앞 단계(취소 제외, 모두 취소면 CANCELED). 섞인 주문에서 아직 기다리는 단계다. 서버는 항상 싣는다",
    ),
  orderNo: commerceNumberField(
    "주문번호 — 숫자 14자리, 생성 후 바뀌지 않습니다. 구매자 화면에는 `formatOrderNo`(4자리 하이픈)로 표시하십시오. 비회원 주문 조회 경로에도 쓸 수 있습니다",
  ),
  orderedAt: z.string(),
  items: z.array(myOrderItemSchema),
  requiresShipping: z
    .boolean()
    .describe(
      "택배 배송이 필요한 주문상품이 있는가. false면 `shippingAddress`는 주문자 이름·연락처만 있고 주소는 빈 문자열이다",
    ),
  shippingAddress: orderShippingAddressSchema,
  payment: z.object({
    method: responsePaymentMethodSchema.describe(
      "실제 결제수단(PG가 보고한 수단, 모르면 주문서에서 고른 수단). 결제창에서 바뀔 수 있다(카드 결제창의 간편결제 탭 등). " +
        "적립금 전액 결제 주문은 `POINT`다. 값이 추가될 수 있어 문자열로 받는다",
    ),
    easyPayProvider: easyPayProviderResponseSchema
      .nullable()
      .optional()
      .default(null)
      .describe(
        "간편결제사. `method`가 `EASY_PAY`일 때만 값이 있고, PG가 알려 주지 않았으면 주문서에서 고른 간편결제사다. " +
          "그 밖의 결제수단과 간편결제 이전 주문은 null. 서버는 항상 싣는다. " +
          "현재 값은 `NAVERPAY`·`KAKAOPAY`·`TOSSPAY`·`PAYCO`이고 값이 추가될 수 있어 문자열로 받는다",
      ),
    couponDiscountAmount: z
      .number()
      .int()
      .optional()
      .default(0)
      .describe("상품·주문 쿠폰 할인 합계. 쿠폰이 없으면 0. 서버는 항상 싣는다"),
    deliveryDiscountAmount: z
      .number()
      .int()
      .optional()
      .default(0)
      .describe("배송비 쿠폰 할인. 쿠폰이 없으면 0. 서버는 항상 싣는다"),
    pointAmount: z
      .number()
      .int()
      .optional()
      .default(0)
      .describe(
        "사용 적립금 (원). `totalAmount`는 적립금을 뺀 결제 금액이다. 적립금을 쓰지 않았으면 0. 서버는 항상 싣는다",
      ),
    discounts: z
      .array(
        z.object({
          couponId: z.string(),
          name: z.string().describe("주문 시점 쿠폰 이름"),
          kind: z
            .string()
            .describe(
              "쿠폰 종류. 현재 값은 `ORDER`·`PRODUCT`·`DELIVERY`이고 값이 추가될 수 있어 문자열로 받는다",
            ),
          discountAmount: z.number().int(),
        }),
      )
      .optional()
      .default([])
      .describe("주문이 받은 쿠폰. 쿠폰이 없으면 빈 배열. 서버는 항상 싣는다"),
    totalAmount: z.number().int().describe("결제 금액 (쿠폰 할인 반영)"),
    paidAt: z.string().nullable(),
    receiptUrl: z.url().nullable(),
    refundedAmount: z
      .number()
      .int()
      .optional()
      .default(0)
      .describe(
        "환불된 결제 금액 합계 (원) — 결제 대행사 환불이 끝난 몫이다. 적립금 반환은 포함하지 않는다. 서버는 항상 싣는다",
      ),
    refundPendingAmount: z
      .number()
      .int()
      .optional()
      .default(0)
      .describe(
        "환불 예정 금액 (원) — 판매자가 취소·반품을 승인했지만 결제 환불이 아직 끝나지 않은 몫이다. 판매자가 처리하면 `refundedAmount`로 옮겨진다. 서버는 항상 싣는다",
      ),
    pointRefundedAmount: z
      .number()
      .int()
      .optional()
      .default(0)
      .describe(
        "취소·반품으로 돌려준 적립금 합계 (원) — 현금 환불(`refundedAmount`)과 별개다. 적립금을 쓰지 않았거나 돌려준 것이 없으면 0. 서버는 항상 싣는다",
      ),
  }),
  currency: z
    .string()
    .optional()
    .describe(
      "주문 통화(ISO 4217). 금액 필드는 모두 이 통화의 최소 단위다. 없으면 KRW다. 서버는 항상 싣는다",
    ),
  testPayment: z
    .boolean()
    .describe(
      "테스트 결제(샌드박스 결제) 주문인가. true면 실제로 돈이 나가지 않았습니다 — 주문 화면에 테스트 결제 배지를 표시합니다",
    ),
  payments: z
    .array(
      z.object({
        paymentId: z.string(),
        additional: z
          .boolean()
          .describe("추가 결제인가. false면 주문을 만든 첫 결제(`payment`와 같은 결제)다"),
        amount: z.number().int().describe("결제(현금) 금액"),
        approvedMethod: z.string().nullable().describe("실제 결제수단. 0원 결제는 null"),
        easyPayProvider: easyPayProviderResponseSchema.nullable(),
        paidAt: z.string(),
        refundedAmount: z.number().int().describe("이 결제에서 환불이 끝난 금액"),
      }),
    )
    .optional()
    .default([])
    .describe(
      "이 주문의 결제 — 첫 결제와, 판매자의 결제 요청으로 주문에 줄을 붙인 추가 결제를 결제 순서로 싣는다. `payment`는 첫 결제다. 서버는 항상 싣는다",
    ),
  paymentRequests: z
    .array(myOrderPaymentRequestSchema)
    .optional()
    .default([])
    .describe(
      "결제를 기다리는 결제 요청 — 구매자가 `checkoutUrl`을 열어 결제한다. 없으면 빈 배열. 서버는 항상 싣는다",
    ),
});

export type MyOrder = z.infer<typeof myOrderSchema>;

/**
 * 택배 추적 단계. 응답에서는 문자열로 받는다(값이 추가될 수 있다) — 현재 값은 `ACCEPTED`(접수)·`IN_TRANSIT`(이동 중)·
 * `OUT_FOR_DELIVERY`(배송 출발)·`DELIVERED`(배송완료)다.
 */
export const trackingStageResponseSchema = z.string();

export const deliveryTrackingSchema = z.object({
  carrierName: z.string(),
  trackingNumber: z.string(),
  trackingUrl: z.url(),
  status: z.enum(["DISPATCHED", "DELIVERING", "DELIVERED"]),
  trackingEvents: z
    .array(
      z.object({
        status: z.string().describe("택배사가 알려 준 처리 내용(예: 집화처리, 배송출발)"),
        location: z.string().describe("처리 장소. 모르면 빈 문자열"),
        occurredAt: z.string(),
        stage: trackingStageResponseSchema
          .nullable()
          .optional()
          .default(null)
          .describe(
            "이 이벤트의 추적 단계. 배달 실패처럼 단계로 나눌 수 없는 이벤트는 null. 서버는 항상 싣는다. " +
              "현재 값은 `ACCEPTED`·`IN_TRANSIT`·`OUT_FOR_DELIVERY`·`DELIVERED`이고 값이 추가될 수 있어 문자열로 받는다",
          ),
      }),
    )
    .describe("배송 추적 이력. 시각 오름차순(오래된 것부터)"),
  trackingStage: trackingStageResponseSchema
    .nullable()
    .optional()
    .default(null)
    .describe(
      "현재 추적 단계. 택배 발송이 아니거나, 아직 조회되지 않았거나, 택배사 전산에 송장이 없으면 null. 서버는 항상 싣는다. " +
        "현재 값은 `ACCEPTED`(접수)·`IN_TRANSIT`(이동 중)·`OUT_FOR_DELIVERY`(배송 출발)·`DELIVERED`(배송완료)이고 " +
        "값이 추가될 수 있어 문자열로 받는다",
    ),
  trackingCheckedAt: z
    .string()
    .nullable()
    .optional()
    .default(null)
    .describe(
      "택배사에서 추적 정보를 마지막으로 받아 온 시각(ISO 8601). 받아 온 적이 없으면 null. 서버는 항상 싣는다",
    ),
});

export type DeliveryTracking = z.infer<typeof deliveryTrackingSchema>;

/** `POST /me/order-items/{orderItemId}/purchase-decision` 응답 */
export const purchaseDecisionResultSchema = z.object({
  orderItemId: z.string(),
  status: z.literal("PURCHASE_DECIDED"),
  decidedAt: z.string(),
});

export type PurchaseDecisionResult = z.infer<typeof purchaseDecisionResultSchema>;
