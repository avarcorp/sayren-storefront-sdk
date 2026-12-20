import * as z from "zod";

/**
 * 구매자용 상품 이행 — 관리 API의 상품 이행에서 구매자에게 필요한 것만 싣는다. 유형, 배송 필요 여부, 배송 안내(배송비·
 * 무료 기준·반품·교환 배송비)다. 셀러 내부 값(출고지·반품지 id)은 싣지 않는다.
 *
 * 유형은 `SHIPPING`(배송 상품)과 `MANUAL`(배송 없는 상품, 판매자가 제공 처리) 둘이다.
 * 유형 이름은 응답에서 문자열이고, 모르는 유형(서버가 나중에 더한 유형)은 `{ type: "OTHER", rawType,
 * requiresShipping }`로 읽는다. `requiresShipping`은 판별 값에서 파생되지만 **모든 가지에 싣는다** — 모르는 유형에서도 주문서가
 * 배송지를 받을지 정할 수 있어야 한다.
 */

const KNOWN_TYPES: readonly string[] = ["SHIPPING", "MANUAL"];

/** 모르는 유형 — SDK가 아직 모르는 유형이다 */
export interface UnknownFulfillmentView {
  type: "OTHER";
  /** 서버가 보낸 유형 이름 */
  rawType: string;
  requiresShipping: boolean;
}

/** 알려진 유형만 판별 유니온으로 검사하고 모르는 유형은 `OTHER`로 읽는다. 알려진 유형의 모양이 틀리면 파싱 오류다 */
function openUnion<T extends z.ZodType>(known: T) {
  return z.union([
    known,
    z
      .looseObject({
        type: z.string().refine((type) => !KNOWN_TYPES.includes(type), {
          message: "알려진 유형은 해당 유형의 모양이어야 합니다",
        }),
        requiresShipping: z.boolean(),
      })
      .transform(
        (value): UnknownFulfillmentView => ({
          type: "OTHER",
          rawType: value.type,
          requiresShipping: value.requiresShipping,
        }),
      ),
  ]);
}

const methodsViewSchema = z
  .array(z.string())
  .optional()
  .describe(
    "고를 수 있는 이행 방식. 현재 값은 `CARRIER`(택배)·`DIRECT`(직접 배달)·`PICKUP`(방문 수령)·`PROVIDED`(제공 처리)이고 값이 추가될 수 있어 문자열로 받는다. 첫 값이 기본이다. 서버는 항상 싣는다",
  );

const requiresShippingDescription =
  "택배 배송이 필요한가. false면 배송비가 없고 주문서가 배송지를 받지 않는다";

/** 상품 카드(목록·찜)의 이행 — 유형과 배송 필요 여부만. 배송비·환불 정책은 상세에서 본다 */
export const productCardFulfillmentSchema = z.object({
  type: z.string().describe("상품 유형. 값이 추가될 수 있어 문자열로 받는다"),
  requiresShipping: z.boolean().describe(requiresShippingDescription),
});

export type ProductCardFulfillment = z.infer<typeof productCardFulfillmentSchema>;

/** 상품 상세의 이행 */
export const productFulfillmentViewSchema = openUnion(
  z.discriminatedUnion("type", [
    z.object({
      type: z.literal("SHIPPING"),
      requiresShipping: z.literal(true),
      shipping: z.object({
        deliveryType: z
          .string()
          .describe("배송비 유형. 현재 값은 `FREE`·`PAID`·`CONDITIONAL_FREE`"),
        deliveryFee: z
          .number()
          .int()
          .describe("기본 배송비. 원 단위. 묶음·지역 추가 배송비는 장바구니·주문서 견적이 정한다"),
        conditionalFreeAmount: z
          .number()
          .int()
          .nullable()
          .describe("조건부 무료 기준 금액. 조건부 무료가 아니면 null"),
        estimatedDays: z.string().describe("예상 배송 기간 안내 문구"),
        returnDeliveryFee: z
          .number()
          .int()
          .describe("단순 변심 반품 배송비(유효 환불 정책). 원 단위"),
        exchangeDeliveryFee: z
          .number()
          .int()
          .describe("단순 변심 교환 배송비(유효 환불 정책). 원 단위"),
      }),
      methods: methodsViewSchema,
    }),
    z.object({
      type: z.literal("MANUAL"),
      requiresShipping: z.literal(false),
      methods: methodsViewSchema,
    }),
  ]),
).describe(
  "상품 이행. `type`이 유형이고 같은 이름의 키가 유형별 안내다. 값이 추가될 수 있어 SDK는 모르는 유형을 `OTHER`로 읽는다",
);

export type ProductFulfillmentView = z.infer<typeof productFulfillmentViewSchema>;

/**
 * 상품 상세의 배송 안내 — 화면이 배송 문구를 만들 값이다. 문구·통화 표기는 화면이 정하고, 무료·조건부 무료·유료 판정은 여기 한 곳이 한다.
 * 금액은 기본 통화의 최소 단위다. 묶음·지역 추가 배송비는 장바구니·주문서 견적(`quoteDelivery`)이 정한다
 */
export type DeliveryNotice =
  | { kind: "FREE"; estimatedDays: string | null }
  | { kind: "PAID"; fee: number; estimatedDays: string | null }
  | { kind: "CONDITIONAL_FREE"; fee: number; freeOver: number; estimatedDays: string | null }
  /** 배송이 없다(판매자가 직접 제공하는 상품 등) */
  | { kind: "NO_SHIPPING" }
  /** 배송은 있는데 SDK가 모르는 유형이라 배송비를 모른다 */
  | { kind: "UNKNOWN" };

/**
 * 상품 상세 `fulfillment`에서 배송 안내를 만든다. 배송비 0원은 유형과 상관없이 무료다. 조건부 무료인데 기준 금액이 없으면 유료다.
 * 모르는 배송비 유형은 기본 배송비를 유료로 보인다(기본 배송비는 늘 그 상품의 실제 기본값이다)
 */
export function deliveryNoticeOf(fulfillment: ProductFulfillmentView): DeliveryNotice {
  if (fulfillment.type === "OTHER") {
    return fulfillment.requiresShipping ? { kind: "UNKNOWN" } : { kind: "NO_SHIPPING" };
  }
  if (fulfillment.type === "MANUAL") return { kind: "NO_SHIPPING" };
  const { deliveryType, deliveryFee, conditionalFreeAmount } = fulfillment.shipping;
  const estimatedDays = fulfillment.shipping.estimatedDays.trim() || null;
  if (deliveryType === "FREE" || deliveryFee === 0) return { kind: "FREE", estimatedDays };
  if (deliveryType === "CONDITIONAL_FREE" && conditionalFreeAmount !== null) {
    return {
      kind: "CONDITIONAL_FREE",
      fee: deliveryFee,
      freeOver: conditionalFreeAmount,
      estimatedDays,
    };
  }
  return { kind: "PAID", fee: deliveryFee, estimatedDays };
}

/** 장바구니 줄·주문서 줄의 이행 — 주문서 줄은 주문서 시점 스냅샷이다 */
export const lineFulfillmentSchema = z.object({
  type: z.string().describe("상품 유형. 값이 추가될 수 있어 문자열로 받는다"),
  requiresShipping: z.boolean().describe(requiresShippingDescription),
  method: z
    .string()
    .optional()
    .describe(
      "이행 방식. 주문서 줄은 고른 방식, 장바구니 줄은 기본 방식이다. 값이 추가될 수 있어 문자열로 받는다",
    ),
});

export type LineFulfillment = z.infer<typeof lineFulfillmentSchema>;

/** 픽업 장소 — 방문 수령(`PICKUP`) 주문서에서 고른다 */
export const pickupLocationViewSchema = z.object({
  locationId: z.string(),
  name: z.string(),
  address: z.string(),
  phone: z.string().nullable(),
  hours: z.string().nullable().describe("수령 가능 시간 안내"),
  purchasable: z
    .boolean()
    .optional()
    .describe(
      "이 장소에서 그 상품·조합을 방문 수령으로 살 수 있는가 — 목록 조회에 `productId`(와 `optionId`)를 줬을 때만 싣는다. 장소마다 재고가 따로다",
    ),
});

export type PickupLocationView = z.infer<typeof pickupLocationViewSchema>;

const snapshotMethodSchema = z
  .string()
  .optional()
  .describe(
    "주문 시점 이행 방식. 값이 추가될 수 있어 문자열로 받는다. `requiresShipping`은 유형 규칙이고, 방문 수령(`PICKUP`)이면 배송지가 없다",
  );

const snapshotPickupSchema = pickupLocationViewSchema
  .optional()
  .describe("방문 수령에서 고른 장소(주문 시점 값). 없으면 생략");

/**
 * 내 주문 주문상품의 주문 시점 이행 스냅샷. 상품을 나중에 고쳐도 바뀌지 않는다. 제공 기록(제공 시각·판매자 안내)은
 * 주문상품의 `fulfillment`다.
 */
export const myOrderItemFulfillmentSnapshotSchema = openUnion(
  z.discriminatedUnion("type", [
    z.object({
      type: z.literal("SHIPPING"),
      requiresShipping: z.literal(true),
      method: snapshotMethodSchema,
      pickupLocation: snapshotPickupSchema,
    }),
    z.object({
      type: z.literal("MANUAL"),
      requiresShipping: z.literal(false),
      method: snapshotMethodSchema,
      pickupLocation: snapshotPickupSchema,
    }),
  ]),
).describe("주문 시점 이행 스냅샷. 값이 추가될 수 있어 SDK는 모르는 유형을 `OTHER`로 읽는다");

export type MyOrderItemFulfillmentSnapshot = z.infer<typeof myOrderItemFulfillmentSnapshotSchema>;
