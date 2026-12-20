import * as z from "zod";
import { couponApplicationListSchema } from "./coupon";
import { lineFulfillmentSchema } from "./fulfillment";
import { lineSelectionRequestShape, lineSelectionResponseShape } from "./product-options";

export const createCheckoutRequestSchema = z
  .object({
    cartItemIds: z.array(z.string()).min(1).optional(),
    directItem: z
      .object({
        productId: z.string(),
        optionId: z.string().optional(),
        quantity: z.number().int().min(1),
        ...lineSelectionRequestShape,
      })
      .optional(),
    fulfillmentMethod: z
      .enum(["CARRIER", "DIRECT", "PICKUP", "PROVIDED"])
      .optional()
      .describe(
        "이행 방식. 모든 줄에 같은 방식을 적용하고, 상품 `fulfillment.methods`에 없는 줄이 있으면 400 `FULFILLMENT_METHOD_NOT_ALLOWED`다. 생략하면 줄마다 상품 허용 방식의 첫 값이다. 방문 수령(`PICKUP`)은 배송지·배송비가 없다",
      ),
    pickupLocationId: z
      .string()
      .optional()
      .describe(
        "방문 수령 장소(`GET /pickup-locations`). 방식이 `PICKUP`이고 상점에 픽업 장소가 있으면 필수(400 `PICKUP_LOCATION_REQUIRED`), 없거나 쓰지 않는 장소면 400 `PICKUP_LOCATION_NOT_FOUND`. 다른 방식에 주면 400 `PICKUP_LOCATION_NOT_APPLICABLE`",
      ),
  })
  .refine((value) => (value.cartItemIds ? !value.directItem : !!value.directItem), {
    message: "cartItemIds와 directItem 중 하나만 전달해야 합니다",
  });

export type CreateCheckoutRequest = z.infer<typeof createCheckoutRequestSchema>;

/** 지역 추가 배송비 구분 — 우편번호로 판정한다 */
export const remoteAreaSchema = z.enum(["NONE", "JEJU", "ISOLATED"]);

export type RemoteArea = z.infer<typeof remoteAreaSchema>;

/**
 * 배송비 내역 — 배송비를 **몇 번, 왜** 부과했는지다.
 *
 * 배송비는 **배송 묶음**마다 붙는다. 같은 출고지 + 같은 배송 정책인 상품은 한 묶음이고 한 번만 낸다.
 * 제주·도서산간 추가 배송비는 묶음마다 더하고, 무료배송이어도 붙는다.
 *
 * 주문서를 만들 때는 배송지를 모르므로 `zipCode`가 null이고 `remoteSurcharge`가 0이다.
 * 배송지를 입력하면 `POST /storefront/v1/checkout/{checkoutId}/delivery-quote`로 다시 받고,
 * **결제 시작이 보낸 배송지로 최종 확정한다** — 그래서 주문서 조회 금액과 실제 결제 금액이 다를 수 있다.
 */
export const checkoutDeliverySchema = z.object({
  baseFee: z.number().int().describe("기본 배송비 합계. 묶음마다 부과한 금액의 합이다"),
  remoteSurcharge: z
    .number()
    .int()
    .describe("제주·도서산간 추가 배송비 합계. 묶음마다 붙는다. 배송지를 모르면 0"),
  remoteArea: remoteAreaSchema.describe("배송지 지역 구분. 배송지를 모르면 NONE"),
  remoteAreaLabel: z
    .string()
    .nullable()
    .describe("지역 안내 이름(예: 제주특별자치도). 추가 배송비 지역이 아니면 null"),
  bundleCount: z.number().int().describe("배송 묶음 수 — 배송비를 부과한 횟수다"),
  freeByThreshold: z
    .boolean()
    .describe("상점 전체 무료배송 기준액을 넘겨 기본 배송비를 면제했는가"),
  zipCode: z
    .string()
    .nullable()
    .describe("이 금액에 반영한 배송지 우편번호. null이면 배송지 미반영(추가 배송비 0)이다"),
});

export type CheckoutDelivery = z.infer<typeof checkoutDeliverySchema>;

export const checkoutSessionSchema = z.object({
  checkoutId: z.string(),
  currency: z
    .string()
    .optional()
    .default("KRW")
    .describe(
      "주문서 통화. 주문서가 만든 때의 국가·통화로 고정되고 금액은 모두 이 통화의 최소 단위다. 옛 서버 응답은 KRW로 읽는다",
    ),
  items: z.array(
    z.object({
      lineId: z
        .string()
        .optional()
        .describe(
          "주문서 줄 id. 같은 `optionId`가 추가 선택·직접 입력이 달라 여러 줄에 나올 수 있어, 상품 쿠폰을 걸 줄은 이 값으로 지목한다. 서버는 항상 싣는다",
        ),
      productId: z.string(),
      productName: z.string(),
      thumbnailUrl: z
        .url()
        .nullable()
        .optional()
        .describe("주문서 시점의 상품 대표 이미지. 없으면 null. 옛 서버는 싣지 않는다"),
      /** variantId. 옵션 없는 상품은 default variant id */
      optionId: z.string().nullable(),
      optionName: z.string().nullable(),
      ...lineSelectionResponseShape,
      quantity: z.number().int(),
      unitPrice: z
        .number()
        .int()
        .describe("단가 — 할인 반영 판매가 + 조합 추가금 + 추가 선택 추가금"),
      totalPrice: z.number().int(),
      fulfillment: lineFulfillmentSchema.describe("주문서 시점 상품 이행"),
    }),
  ),
  amounts: z.object({
    productAmount: z.number().int(),
    deliveryFee: z.number().int(),
    totalAmount: z.number().int(),
    couponDiscountAmount: z
      .number()
      .int()
      .optional()
      .default(0)
      .describe(
        "쿠폰 할인(상품·주문 쿠폰). 주문서는 쿠폰 전이라 0이고, 결제 시작 응답은 적용한 쿠폰의 할인이다",
      ),
    deliveryDiscountAmount: z
      .number()
      .int()
      .optional()
      .default(0)
      .describe("배송비 쿠폰 할인. 쿠폰이 없으면 0"),
    pointAmount: z
      .number()
      .int()
      .optional()
      .default(0)
      .describe(
        "사용 적립금. 주문서는 적립금 전이라 0이고, 결제 시작 응답은 쓴 적립금이다. `totalAmount`는 적립금을 뺀 금액이다",
      ),
  }),
  points: z
    .object({
      enabled: z
        .boolean()
        .describe("이 주문서에서 적립금을 쓸 수 있는가. 비회원·사용 꺼짐이면 false"),
      balance: z.number().int().describe("내 적립금 잔액"),
      maxUsable: z
        .number()
        .int()
        .describe(
          "이 주문서(쿠폰 전, 배송지 반영 전)에서 쓸 수 있는 최대 금액. 쿠폰·배송지를 바꾸면 금액 미리보기로 다시 받는다",
        ),
      unit: z.number().int().describe("사용 단위(원)"),
      minAmount: z.number().int().describe("한 번에 쓰는 최소 금액(원)"),
      minBalance: z.number().int().describe("쓸 수 있는 최소 보유액(원)"),
    })
    .nullable()
    .optional()
    .default(null)
    .describe(
      "적립금 사용 안내. 비회원이거나 상점·주문서가 적립금 사용을 끄면 null(셀러 작성 주문서는 셀러가 정한다)",
    ),
  couponsEnabled: z
    .boolean()
    .optional()
    .default(true)
    .describe(
      "이 주문서에서 쿠폰을 쓸 수 있는가. 판매 권역이 쿠폰을 껐거나 셀러 작성 주문서가 쿠폰을 막았으면 false — 쿠폰 입력을 보이지 않는다. 옛 서버 응답은 true로 읽는다",
    ),
  additionalPayment: z
    .boolean()
    .optional()
    .default(false)
    .describe(
      "기존 주문에 대한 추가 결제인가. true면 결제하면 줄이 그 주문에 붙는다 — 주문자·배송지는 주문 것을 쓰므로 `guest`·`shippingAddress`를 받지 않는다. 옛 서버 응답은 false로 읽는다",
    ),
  orderPasswordRequired: z
    .boolean()
    .optional()
    .default(false)
    .describe(
      "결제 시작에 주문 조회 비밀번호(`orderPassword`)가 필요한가. 셀러가 만든 비회원 주문의 결제 요청이면 true다 — 구매자가 결제하며 비밀번호를 정한다. 옛 서버 응답은 false로 읽는다",
    ),
  memberOrder: z
    .boolean()
    .optional()
    .default(false)
    .describe(
      "결제하면 생기거나 붙는 주문이 회원 주문인가. 추가 결제(`additionalPayment`)면 그 주문의 회원 여부, 아니면 이 요청의 구매자가 회원인가다 — 결제 완료 안내(회원은 마이페이지, 비회원은 주문 조회 비밀번호)를 고르는 데 쓴다. 옛 서버 응답은 false로 읽는다",
    ),
  delivery: checkoutDeliverySchema.describe(
    "배송비 내역. 배송지를 입력하면 금액이 바뀔 수 있다 — 최종 금액은 결제 시작 응답의 `amounts`다",
  ),
  requiresShipping: z
    .boolean()
    .describe(
      "택배 배송이 필요한 상품이 있는가. false면 배송지를 받지 않는다 — 결제 시작에 `shippingAddress`를 보내지 않아도 된다",
    ),
  expiresAt: z.string(),
  paymentOptions: z
    .lazy(() => paymentOptionListSchema)
    .describe(
      "이 주문서에서 고를 수 있는 결제 옵션, PG 우선순위순. 셀러가 켠 PG·결제수단·간편결제만 담긴다. 비어 있으면 지금 결제할 수 없다",
    ),
  testPayment: z
    .boolean()
    .describe(
      "지금 결제하면 테스트 결제(샌드박스)인가. true면 실제로 돈이 나가지 않습니다 — 주문서에 테스트 결제 안내를 표시합니다. 결제 요청 시점에 상점 결제 설정으로 다시 정해지니 최종 값은 결제 요청 응답의 `testPayment`입니다",
    ),
});

export type CheckoutSession = z.infer<typeof checkoutSessionSchema>;

/**
 * 배송비 미리보기 요청 — 배송지 우편번호로 배송비를 다시 계산한다. 주문서를 바꾸지 않는다(읽기 계산이다).
 *
 * 구매자가 배송지를 입력하거나 고칠 때 부르면 제주·도서산간 추가 배송비가 반영된 금액을 미리 보여 줄 수 있다.
 */
export const deliveryQuoteRequestSchema = z.union([
  z.object({
    countryCode: z.literal("KR").optional().describe("배송 국가. 국내는 생략하거나 `KR`이다"),
    zipCode: z
      .string()
      .regex(/^[0-9]{5}$/, "우편번호 5자리를 입력해 주십시오")
      .describe("배송지 우편번호 5자리"),
  }),
  z.object({
    countryCode: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .refine((code) => code !== "KR")
      .describe(
        "해외 배송 국가. 지역 추가 배송비는 국내 배송지에만 붙으므로 우편번호를 받지 않는다",
      ),
  }),
]);

export type DeliveryQuoteRequest = z.infer<typeof deliveryQuoteRequestSchema>;

/** 배송비 미리보기 응답 — 이 배송지로 결제하면 나갈 금액이다 */
export const deliveryQuoteSchema = z.object({
  amounts: checkoutSessionSchema.shape.amounts.describe("이 배송지 기준 금액"),
  delivery: checkoutDeliverySchema,
});

export type DeliveryQuoteResult = z.infer<typeof deliveryQuoteSchema>;

export const paymentMethodSchema = z.enum([
  "CARD",
  "BANK_TRANSFER",
  "VIRTUAL_ACCOUNT",
  "MOBILE",
  "EASY_PAY",
]);

export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

/**
 * 응답에 실리는 결제수단 — 아는 값(`PaymentMethod`)이거나 이 SDK가 모르는 새 값(문자열)이다. 서버가 결제수단을 더해도
 * 응답 파싱이 깨지지 않게 넓게 받는다(`responsePlanCodeSchema`·`easyPayProviderResponseSchema`와 같은 방식).
 * 적립금 전액 결제 주문은 `POINT`가 온다. 화면은 아는 값으로 분기하고 모르는 값은 그대로 표시하거나 「기타」로 다룬다.
 * 요청(결제 옵션)은 값을 골라 보내는 자리라 `paymentMethodSchema`(enum) 그대로다.
 */
export const responsePaymentMethodSchema = z
  .union([paymentMethodSchema, z.string()])
  .describe(
    "결제수단. `CARD` 카드 · `BANK_TRANSFER` 계좌이체 · `VIRTUAL_ACCOUNT` 가상계좌 · `MOBILE` 휴대폰 · `EASY_PAY` 간편결제 · " +
      "`POINT` 적립금 전액 결제. 값이 추가될 수 있어 문자열로 받는다",
  );
export type ResponsePaymentMethod = PaymentMethod | (string & {});

/**
 * 결제를 처리하는 PG. 셀러가 직접 계약하고 상점 플랫폼 설정 › 결제에서 연결한다.
 * `kakaopay`·`naverpay`는 간편결제 전용 PG(직접 연동)라 옵션이 `EASY_PAY` + 그 간편결제사 하나다.
 * `paypal`은 간편결제 전용 PG(직접 연동, 외화)라 옵션이 `EASY_PAY` + `PAYPAL` 하나이고 원화 주문서에는 나오지 않는다
 */
export const pgProviderSchema = z.enum([
  "tosspayments",
  "portone",
  "kakaopay",
  "naverpay",
  "paypal",
]);
export type PgProvider = z.infer<typeof pgProviderSchema>;

/** 간편결제사. 토스페이먼츠·포트원 모두 같은 코드를 쓴다. `PAYPAL`은 PayPal 전용 PG의 옵션에만 나온다 */
export const easyPayProviderSchema = z.enum(["NAVERPAY", "KAKAOPAY", "TOSSPAY", "PAYCO", "PAYPAL"]);
export type EasyPayProvider = z.infer<typeof easyPayProviderSchema>;

/**
 * 응답에 실리는 간편결제사 — 서버가 간편결제사를 추가해도 파싱이 깨지지 않게 문자열로 받는다
 * (`pgProvider`·결제 상태와 같은 방식). 요청과 결제 옵션은 값을 골라 보내는 자리라 enum 그대로다.
 */
export const easyPayProviderResponseSchema = z.string();

const pg = pgProviderSchema.describe("결제를 처리할 PG");

/**
 * 결제 옵션 — 어느 PG로 어떤 결제수단을 쓸지. `method`로 좁히면 필요한 필드가 타입으로 정해진다
 * (`EASY_PAY`만 `provider`가 있다). 주문서의 `paymentOptions` 항목을 그대로 넘기거나 직접 써도 된다.
 * 셀러가 켜지 않은 조합이면 서버가 409 `PAYMENT_OPTION_UNAVAILABLE`로 거절한다.
 */
export const paymentOptionSchema = z.discriminatedUnion("method", [
  z.object({ pg, method: z.literal("CARD") }),
  z.object({
    pg,
    method: z.literal("EASY_PAY"),
    provider: easyPayProviderSchema.describe("간편결제사 — 이 간편결제 결제창을 바로 연다"),
  }),
  z.object({ pg, method: z.literal("BANK_TRANSFER") }),
  z.object({ pg, method: z.literal("VIRTUAL_ACCOUNT") }),
  z.object({ pg, method: z.literal("MOBILE") }),
]);
export type PaymentOption = z.infer<typeof paymentOptionSchema>;

/** 주문서가 내려주는 결제 옵션 — 결제 옵션 + 표시 이름·로고 */
export const availablePaymentOptionSchema = paymentOptionSchema.and(
  z.object({
    label: z.string().describe("결제수단 표시 이름 (예: 신용·체크카드, 네이버페이)"),
    pgName: z.string().describe("PG 표시 이름 (예: 토스페이먼츠)"),
    logoUrl: z
      .string()
      .nullish()
      .describe(
        "간편결제사 로고 이미지 주소(256px 정사각 PNG). 간편결제가 아니거나 로고가 없으면 null이다. " +
          "`?w=48&f=webp`를 붙이면 크기를 줄인 WebP를 받는다",
      ),
  }),
);
export type AvailablePaymentOption = z.infer<typeof availablePaymentOptionSchema>;

/**
 * 결제 옵션 목록 — 서버가 나중에 추가한 결제수단·PG를 이 SDK가 모르면 **그 항목만 빼고** 읽는다(목록 파싱은 깨지지 않는다).
 *
 * 모르는 항목을 버리는 일은 `preprocess`가 하고 항목 타입은 그대로 남는다 — OpenAPI 문서에 `items` 없는
 * 배열로 나가지 않게 하기 위해서다(`z.array(z.unknown()).transform(...)`은 출력 타입을 표현하지 못한다).
 */
export const paymentOptionListSchema = z.preprocess(
  (value) =>
    Array.isArray(value)
      ? value.filter((item) => availablePaymentOptionSchema.safeParse(item).success)
      : value,
  z.array(availablePaymentOptionSchema),
);

/** 결제 옵션을 화면 키로 — 라디오 value·React key. 예: `tosspayments:CARD`, `portone:EASY_PAY:NAVERPAY` */
export function paymentOptionKey(option: PaymentOption): string {
  return option.method === "EASY_PAY"
    ? `${option.pg}:EASY_PAY:${option.provider}`
    : `${option.pg}:${option.method}`;
}

/**
 * 배송·주문 연락처 — 휴대폰(010 등), 050 안심번호(0503~0508), 070, 지역번호 일반 전화. 숫자만 받는다(하이픈 없이).
 * 회원 가입의 휴대폰(`auth.ts`)은 본인 확인용이라 휴대폰만 받는다
 */
export const CONTACT_PHONE_PATTERN =
  /^(?:01[0-9]{8,9}|050[0-9]{8,9}|070[0-9]{8}|02[0-9]{7,8}|0[3-6][1-5][0-9]{7,8})$/;

/**
 * 국내 배송지(KR) — 지금의 형식이다. `countryCode`를 생략하면 국내 배송지다. 해외 배송지는 `internationalShippingAddressInputSchema`
 */
export const shippingAddressInputSchema = z.object({
  addressId: z.string().optional(),
  countryCode: z
    .literal("KR")
    .optional()
    .describe("배송 국가(ISO 3166-1 alpha-2). 국내 배송지는 생략하거나 `KR`이다"),
  receiverName: z.string().min(1, "수령인명을 입력해주십시오").max(50),
  phone: z
    .string()
    .regex(CONTACT_PHONE_PATTERN, "연락처 형식이 아닙니다 (예: 01012345678, 050712345678)"),
  zipCode: z.string().regex(/^[0-9]{5}$/, "우편번호는 5자리 숫자입니다"),
  address1: z.string().min(1, "기본 주소를 입력해주십시오"),
  address2: z.string().optional(),
  deliveryMemo: z.string().max(100).optional(),
  entranceCode: z.string().max(20).optional(),
});

export type ShippingAddressInput = z.infer<typeof shippingAddressInputSchema>;

/** 해외 연락처 — E.164(`+` 국가 번호 + 번호, 공백·하이픈 없이) */
export const INTERNATIONAL_PHONE_PATTERN = /^\+[1-9][0-9]{6,14}$/;

/**
 * 해외 배송지 — `countryCode`가 `KR`이 아닌 배송지다. 우편번호는 나라마다 형식이 달라 1~16자만 본다(없는 나라는 생략).
 * 배송 국가는 주문서 판매 권역의 국가여야 결제를 시작할 수 있다(409 `MARKET_COUNTRY_MISMATCH`·`COUNTRY_NOT_SOLD`)
 */
export const internationalShippingAddressInputSchema = z.object({
  addressId: z.string().optional(),
  countryCode: z
    .string()
    .regex(/^[A-Z]{2}$/, "국가 코드는 대문자 두 글자입니다(ISO 3166-1 alpha-2)")
    .refine((code) => code !== "KR", "국내 배송지는 `zipCode` 형식으로 보냅니다")
    .describe("배송 국가(ISO 3166-1 alpha-2, `KR` 제외)"),
  receiverName: z.string().min(1, "수령인명을 입력해주십시오").max(50),
  phone: z
    .string()
    .regex(
      INTERNATIONAL_PHONE_PATTERN,
      "연락처는 국가 번호를 포함한 E.164 형식입니다 (예: +14155550123)",
    ),
  postalCode: z
    .string()
    .trim()
    .min(1)
    .max(16)
    .optional()
    .describe("우편번호(나라별 형식). 없는 나라는 생략한다"),
  region: z.string().max(100).optional().describe("주·도·현 등 1차 행정 구역"),
  city: z.string().min(1, "도시를 입력해주십시오").max(100),
  address1: z.string().min(1, "기본 주소를 입력해주십시오").max(200),
  address2: z.string().max(200).optional(),
  deliveryMemo: z.string().max(100).optional(),
});

export type InternationalShippingAddressInput = z.infer<
  typeof internationalShippingAddressInputSchema
>;

/**
 * 주문자 연락처 — 국내 연락처(`CONTACT_PHONE_PATTERN`) 또는 국가 번호를 포함한 E.164(`INTERNATIONAL_PHONE_PATTERN`). 주문자는 배송 국가와 따로다
 * (국내 주문자가 해외로 보내는 주문, 해외 주문자). 비회원 주문 조회도 주문할 때 적은 이 값으로 한다
 */
export const ORDERER_PHONE_PATTERN = new RegExp(
  `${CONTACT_PHONE_PATTERN.source}|${INTERNATIONAL_PHONE_PATTERN.source}`,
);

export const guestInfoSchema = z.object({
  name: z.string().min(1),
  phone: z
    .string()
    .regex(ORDERER_PHONE_PATTERN)
    .describe("주문자 연락처. 국내 연락처(숫자만) 또는 국가 번호를 포함한 E.164(예: +14155550123)"),
  email: z.email(),
  orderPassword: z
    .string()
    .min(6, "주문 조회 비밀번호는 6자 이상이어야 합니다")
    .max(128, "주문 조회 비밀번호는 128자까지입니다"),
});

export type GuestInfo = z.infer<typeof guestInfoSchema>;

/** 현금영수증을 신청할 수 있는 결제수단 — 계좌이체·가상계좌 */
export const CASH_RECEIPT_METHODS = ["BANK_TRANSFER", "VIRTUAL_ACCOUNT"] as const;

/** 이 결제수단으로 현금영수증을 신청할 수 있는가 */
export function cashReceiptAvailable(method: string): boolean {
  return (CASH_RECEIPT_METHODS as readonly string[]).includes(method);
}

/** 현금영수증 용도 — `INCOME_DEDUCTION` 소득공제(개인) · `EXPENSE_PROOF` 지출증빙(사업자) */
export const cashReceiptTypeSchema = z.enum(["INCOME_DEDUCTION", "EXPENSE_PROOF"]);
export type CashReceiptType = z.infer<typeof cashReceiptTypeSchema>;

/** 현금영수증 식별 번호 종류 — 휴대폰 번호 · 현금영수증카드 번호 · 사업자등록번호 */
export type CashReceiptIdentityType = "PHONE" | "CARD" | "BUSINESS";

/**
 * 주민등록번호·외국인등록번호 형식인가 — 현금영수증 식별 번호로는 받지 않는다.
 *
 * 현금영수증카드 번호의 아래 끝(13자리)이 주민등록번호 길이와 겹친다. 개인 식별 번호는 최소로 받는다는 원칙이라
 * 주민등록번호로 읽히는 값은 카드 번호 자리로도 받지 않는다.
 *
 * **13자리 숫자 전부를 막지 않는다.** 13자리 현금영수증카드를 쓰는 구매자가 신청할 수 없게 되기 때문이다.
 * 대신 주민등록번호 형식 — 생년월일 6자리(월 01~12, 일 01~31) + 성별·세기 코드(1~8, 5~8은 외국인등록번호) — 으로
 * 판정해 오탐을 줄인다(13자리 숫자 중 이 형식에 걸리는 비율은 약 3%다).
 *
 * 검증번호(뒤 1자리 mod 11)까지는 보지 않는다. 한 자리 오타가 난 주민등록번호도 생년월일을 담고 있어 막아야 하고,
 * 2020년 10월 이후 발급된 외국인등록번호에는 검증번호 규칙이 없다.
 *
 * `cashReceiptIdentityTypeOf`와 같이 하이픈·공백은 빼고 판정한다.
 */
export function residentNumberLike(identityNumber: string): boolean {
  const digits = identityNumber.replace(/[\s-]/g, "");
  if (!/^[0-9]{13}$/.test(digits)) return false;
  const month = Number(digits.slice(2, 4));
  const day = Number(digits.slice(4, 6));
  const genderCode = Number(digits[6]);
  return month >= 1 && month <= 12 && day >= 1 && day <= 31 && genderCode >= 1 && genderCode <= 8;
}

/**
 * 식별 번호 → 종류. 하이픈·공백은 빼고 판정한다. 용도에 맞지 않는 번호면 null이다.
 * - 소득공제: 휴대폰 번호(01로 시작하는 10~11자리) 또는 현금영수증카드 번호(13~19자리)
 * - 지출증빙: 사업자등록번호(10자리) 또는 현금영수증카드 번호(13~19자리)
 *
 * 자릿수 근거. PG 문서는 식별 번호의 최대 길이만 정하고 종류별 자릿수는 정하지 않는다
 * (토스페이먼츠 `customerIdentityNumber` "최대 길이는 30자", 소득공제는 휴대폰 번호·현금영수증카드 번호,
 * 지출증빙은 사업자등록번호: https://docs.tosspayments.com/common/apis/cash-receipt /
 * 포트원 V2는 종류만 PHONE·CARD·BUSINESS로 나눈다: https://developers.portone.io/api/rest-v2/payment.cashReceipt).
 * 그래서 자릿수는 국세청이 정하는 발급수단 규격을 따른다 — 홈택스 소비자 발급수단 등록의 카드 번호는
 * 13~19자리 숫자이고(https://thisthatbase.com/cash-receipts-card-registration/ 가 옮긴 홈택스 안내,
 * 원본은 https://www.hometax.go.kr/ 소비자 발급수단 관리), 사업자등록번호는 10자리, 휴대폰 번호는 01X + 7~8자리다.
 * 국세청 자진발급 번호(010-000-1234)도 휴대폰 형식으로 통과한다.
 */
export function cashReceiptIdentityTypeOf(
  type: CashReceiptType,
  identityNumber: string,
): CashReceiptIdentityType | null {
  const digits = identityNumber.replace(/[\s-]/g, "");
  if (!/^[0-9]+$/.test(digits)) return null;
  if (residentNumberLike(digits)) return null;
  if (/^[0-9]{13,19}$/.test(digits)) return "CARD";
  if (type === "INCOME_DEDUCTION") return /^01[016789][0-9]{7,8}$/.test(digits) ? "PHONE" : null;
  return /^[0-9]{10}$/.test(digits) ? "BUSINESS" : null;
}

/**
 * 현금영수증 신청 — 계좌이체·가상계좌 결제에서만 보낼 수 있다. 결제가 승인되면 sayren이 결제한 PG로 발급하고,
 * 환불하면 그만큼 취소한다. 식별 번호는 암호화해 저장하고 응답에는 가린 값만 나간다.
 */
export const cashReceiptRequestSchema = z
  .object({
    type: cashReceiptTypeSchema.describe(
      "용도. `INCOME_DEDUCTION` 소득공제(개인) · `EXPENSE_PROOF` 지출증빙(사업자)",
    ),
    identityNumber: z
      .string()
      .max(30)
      .describe(
        "식별 번호. 소득공제는 휴대폰 번호(01X + 7~8자리) 또는 현금영수증카드 번호(13~19자리), 지출증빙은 " +
          "사업자등록번호(10자리) 또는 현금영수증카드 번호(13~19자리). 하이픈은 빼고 읽는다. " +
          "주민등록번호는 받지 않는다(`RESIDENT_NUMBER_NOT_ALLOWED`)",
      ),
  })
  .superRefine((value, ctx) => {
    // 주민등록번호는 단순 형식 오류와 가른다 — 구매자에게 다른 번호를 입력하라고 안내해야 하고,
    // 셀러·개발자가 필드 오류 코드로 이 경로를 집계할 수 있어야 한다.
    // 필드 오류 코드는 메시지 끝의 `(CODE)`에서 나온다(api `zod-validation.pipe.ts`의 `extractCode`).
    if (residentNumberLike(value.identityNumber)) {
      ctx.addIssue({
        code: "custom",
        path: ["identityNumber"],
        message:
          "주민등록번호는 현금영수증 식별 번호로 쓸 수 없습니다. " +
          "휴대폰 번호 또는 현금영수증카드 번호를 입력해주십시오 (RESIDENT_NUMBER_NOT_ALLOWED)",
      });
      return;
    }
    if (!cashReceiptIdentityTypeOf(value.type, value.identityNumber)) {
      ctx.addIssue({
        code: "custom",
        path: ["identityNumber"],
        message:
          value.type === "INCOME_DEDUCTION"
            ? "휴대폰 번호 또는 현금영수증카드 번호를 입력해주십시오"
            : "사업자등록번호(10자리) 또는 현금영수증카드 번호를 입력해주십시오",
      });
    }
  });
export type CashReceiptRequest = z.infer<typeof cashReceiptRequestSchema>;

const cashReceiptField = cashReceiptRequestSchema
  .optional()
  .describe(
    "현금영수증 신청. 계좌이체·가상계좌 옵션에서만 보낼 수 있다(그 밖의 옵션이면 400 `CASH_RECEIPT_NOT_AVAILABLE`). 결제가 승인되면 발급한다",
  );

/**
 * 결제 시작 — 배송지를 확정하고 고른 결제 옵션으로 결제 시도를 연다. 응답의 `payUrl`(결제 서비스)을 팝업(`mode=popup`)이나
 * 전체 페이지로 열면 결제 서비스가 PG 결제창을 띄우고 승인까지 한다. 리다이렉트 결제가 끝나면 구매자는 `returnUrl`로 돌아온다.
 * `returnUrl`의 도메인은 상점 결제 도메인(상점 플랫폼 설정 › 결제)에 등록돼 있어야 한다(테스트 결제는 localhost 허용).
 */
export const startPaymentRequestSchema = z.object({
  option: paymentOptionSchema
    .optional()
    .describe(
      "결제 옵션. 결제 금액이 남으면 필수이고 없으면 400 `VALIDATION_FAILED`다. 적립금이 결제 금액 전체를 덮는 주문(0원 결제)은 생략한다",
    ),
  returnUrl: z
    .url()
    .max(2048)
    .describe(
      "결제를 마치면 돌아올 스토어프론트 주소. 상점 결제 도메인에 등록된 도메인이어야 한다",
    ),
  shippingAddress: z
    .union([shippingAddressInputSchema, internationalShippingAddressInputSchema])
    .optional()
    .describe(
      "배송지. 주문서의 `requiresShipping`이 true면 필수이고 없으면 400 `SHIPPING_ADDRESS_REQUIRED`다. " +
        "배송이 필요 없는 주문(배송 없는 상품만)은 보내지 않아도 된다. 보내면 형식을 검사한 뒤 버린다. " +
        "국내 배송지는 `countryCode`를 생략하고, 해외 배송지는 `countryCode`·`city`·E.164 `phone`을 보낸다. 배송 국가는 주문서 판매 권역의 국가여야 한다",
    ),
  guest: guestInfoSchema.optional(),
  orderPassword: guestInfoSchema.shape.orderPassword
    .optional()
    .describe(
      "주문 조회 비밀번호. 주문서의 `orderPasswordRequired`가 true면 필수이고 없으면 400 `ORDER_PASSWORD_REQUIRED`다. 그 밖에는 보내도 버린다",
    ),
  cashReceipt: cashReceiptField,
  coupons: couponApplicationListSchema
    .optional()
    .describe(
      "적용할 쿠폰. 결제 시작이 쿠폰을 예약하고 할인한 금액으로 결제 금액을 정한다 — 응답의 `amounts`가 확정 금액이다. " +
        "적용하지 못하는 쿠폰이 하나라도 있으면 400 `COUPON_NOT_APPLICABLE`(`details`에 사유)이다. 결제가 실패하거나 만료되면 예약이 풀린다. " +
        "쿠폰을 바꾸려면 새로 결제를 시작한다(재시도는 같은 쿠폰을 쓴다)",
    ),
  pointAmount: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe(
      "쓸 적립금(회원만). 결제 시작이 예약하고 쿠폰 뒤 금액에서 뺀다 — 응답 `amounts.pointAmount`가 실제 사용액이다(단위로 내리고, 남는 결제 금액이 1~99원이면 100원을 남긴다). " +
        '적립금이 결제 금액 전체를 덮으면 결제창 없이 이 요청에서 주문이 만들어진다(응답 `status: "completed"`·`orderId`, `payUrl`·`attemptId`·`option`은 null). ' +
        "쓸 수 없으면 400 `POINT_NOT_APPLICABLE`(`details.reason`), 그 사이 잔액이 줄었으면 409 `POINT_BALANCE_CHANGED`다. " +
        "결제가 실패하거나 만료되면 예약이 풀린다",
    ),
});

export type StartPaymentRequest = z.infer<typeof startPaymentRequestSchema>;

/**
 * 같은 결제에서 다른 결제 옵션으로 다시 시도. `returnUrl`을 생략하면 결제 시작 때의 복귀 주소를 쓴다.
 * `cashReceipt`를 보내면 현금영수증 신청을 이 값으로 바꾸고, 생략하면 결제 시작 때의 신청을 그대로 둔다
 * (승인된 결제수단이 계좌이체·가상계좌가 아니면 발급하지 않는다)
 */
export const retryPaymentRequestSchema = z.object({
  option: paymentOptionSchema,
  returnUrl: startPaymentRequestSchema.shape.returnUrl.optional(),
  cashReceipt: cashReceiptField,
});

export type RetryPaymentRequest = z.infer<typeof retryPaymentRequestSchema>;

/**
 * PG 결제창 호출 값 — `type`이 PG다. 값은 PG 문서의 요청 형태 그대로이고 공개 값만 담는다(시크릿 없음).
 *
 * - `tosspayments`: `clientKey`·`request` → 토스페이먼츠 SDK v2 `TossPayments(clientKey).payment({customerKey}).requestPayment(request)`
 * - `portone`: `request` → 포트원 브라우저 SDK v2 `PortOne.requestPayment(request)`
 * - `kakaopay`: `redirectUrl.pc`·`redirectUrl.mobile` → 카카오페이 결제 준비가 돌려준 결제창 주소로 이동한다
 * - `naverpay`: `sdk`(`mode`·`clientId`·`chainId`)·`request` → 네이버페이 SDK `Naver.Pay.create(sdk).open(request)`
 * - `mock`: `redirectUrl` → 개발 서버의 모의 결제. PG 없이 그 주소로 이동하면 결제를 마친 것처럼 돌아온다
 *
 * `callbackToken`·`attemptId`는 결제창을 열지 못했을 때 실패 보고(`POST /payments/{paymentId}/failure`)에 쓴다.
 * PG가 늘면 `type`이 추가된다 — 모르는 값이면 `payUrl`(결제 서비스)을 연다.
 */
export const paymentLaunchSchema = z.looseObject({
  type: z
    .string()
    .describe(
      "PG 구분 — `tosspayments`·`portone`·`kakaopay`·`naverpay`·`paypal`·`mock`(값이 추가될 수 있다)",
    ),
  attemptId: z.string().describe("이 결제창의 결제 시도 id"),
  callbackToken: z
    .string()
    .describe(
      "이 시도의 콜백 토큰. 결제 승인·실패 보고에 그대로 보낸다(복귀 주소의 `sayrenToken`과 같은 값)",
    ),
});
export type PaymentLaunch = z.infer<typeof paymentLaunchSchema>;

/** 결제 승인 요청 — 복귀 화면이 PG 결과 값으로 부른다(`@sayren/storefront-sdk/payments`의 `result()`가 한다) */
export const confirmPaymentRequestSchema = z.object({
  attemptId: z.string().min(1).describe("승인할 결제 시도 id — 복귀 주소의 `sayrenAttemptId`"),
  callbackToken: z
    .string()
    .min(1)
    .describe(
      "복귀 주소의 `sayrenToken`. 결제 id·시도 id만 아는 쪽이 남의 결제를 승인하지 못하게 한다",
    ),
  pgToken: z
    .string()
    .min(1)
    .max(500)
    .describe(
      "PG 승인 키 — 토스페이먼츠 `paymentKey`, 포트원 `txId`, 카카오페이 `pg_token`, 네이버페이 `paymentId`",
    ),
  amount: z
    .number()
    .int()
    .nonnegative()
    .optional()
    .describe(
      "결제창이 돌려준 결제 금액. 토스페이먼츠 시도는 **필수**(누락 400 `VALIDATION_FAILED`, 불일치 400 `AMOUNT_MISMATCH`)이고 다른 PG는 무시한다",
    ),
});
export type ConfirmPaymentRequest = z.infer<typeof confirmPaymentRequestSchema>;

export const paymentConfirmResultSchema = z.object({
  orderId: z.string().describe("만들어진 주문 번호"),
  status: z.string().describe("주문 상태(`PAID`)"),
  totalAmount: z.number().int(),
  paidAt: z.string(),
});
export type PaymentConfirmResult = z.infer<typeof paymentConfirmResultSchema>;

/** 결제창 실패 보고 — 서버가 PG 기록으로 확인한 뒤 시도를 닫는다 */
export const reportPaymentFailureRequestSchema = z.object({
  attemptId: z.string().min(1).describe("실패한 결제 시도 id"),
  callbackToken: z
    .string()
    .min(1)
    .describe("복귀 주소의 `sayrenToken`(또는 `launch.callbackToken`)"),
  category: z
    .enum(["PREPARE_FAILURE", "DECLINED", "USER_CANCELED"])
    .describe(
      "`PREPARE_FAILURE` 결제창을 띄우지 못함 · `DECLINED` 결제 실패 · `USER_CANCELED` 구매자가 결제창을 닫음",
    ),
  code: z.string().max(100).optional().describe("PG가 준 오류 코드"),
  message: z.string().max(500).optional().describe("PG가 준 오류 메시지"),
});
export type ReportPaymentFailureRequest = z.infer<typeof reportPaymentFailureRequestSchema>;

export const paymentFailureResultSchema = z.object({
  paymentId: z.string(),
  attemptId: z.string(),
  category: z.string().describe("서버가 PG 기록으로 확인한 실효 분류. 보고와 다를 수 있다"),
});
export type PaymentFailureResult = z.infer<typeof paymentFailureResultSchema>;

/**
 * 결제 시작 상태 — `pending`이면 `payUrl`로 결제창을 연다. `completed`면 결제창 없이 결제가 끝나 주문이 만들어졌고
 * `orderId`가 있다(적립금으로 결제 금액 전체를 낸 주문). 값이 추가될 수 있어 응답은 문자열로 받는다.
 */
export const PAYMENT_START_STATUS_VALUES = ["pending", "completed"] as const;
export type KnownPaymentStartStatus = (typeof PAYMENT_START_STATUS_VALUES)[number];

export const paymentStartSchema = z.object({
  paymentId: z.string().describe("결제 id. 상태 조회·재시도의 키다"),
  status: z
    .string()
    .optional()
    .default("pending")
    .describe(
      "결제 시작 상태. `pending`이면 `payUrl`로 결제창을 연다. `completed`면 결제창 없이 결제가 끝났고(적립금 전액 결제) `orderId`가 주문 번호다. " +
        "그 밖의 값은 결제 상태 조회(`GET /payments/{paymentId}`)로 확정한다. 이 필드가 없던 서버 응답은 `pending`으로 읽는다",
    ),
  orderId: z
    .string()
    .nullable()
    .optional()
    .default(null)
    .describe("만들어진 주문 번호. `status`가 `completed`일 때만 값이 있고 그 밖에는 null"),
  orderNo: z
    .string()
    .nullable()
    .optional()
    .default(null)
    .describe(
      "만들어진 주문의 숫자 주문번호(14자리). `status`가 `completed`일 때만 값이 있다. 구매자 화면에는 `formatOrderNo`로 표시한다",
    ),
  attemptId: z
    .string()
    .nullable()
    .describe(
      "결제 시도 id. PG 주문번호(토스 orderId, 포트원 paymentId)다. 결제창 없이 끝난 결제(`completed`)는 null",
    ),
  option: paymentOptionSchema
    .nullable()
    .describe("이 시도의 결제 옵션. 결제창 없이 끝난 결제(`completed`)는 null"),
  payUrl: z
    .string()
    .nullable()
    .describe(
      "결제 서비스 주소. 팝업으로 열려면 쿼리 `mode=popup`을 붙이고, 그대로 이동하면 리다이렉트 결제다. " +
        "결제창 없이 끝난 결제(`completed`)는 null이다. 새 스토어프론트는 `launch`로 PG 결제창을 직접 연다",
    ),
  launch: paymentLaunchSchema
    .nullable()
    .optional()
    .default(null)
    .describe(
      "PG 결제창 호출 값 — 스토어프론트가 PG 스크립트로 결제창을 직접 연다(`@sayren/storefront-sdk/payments`가 한다). " +
        "PG가 결제 결과를 들고 `returnUrl`로 돌아오면 복귀 화면이 결제 승인(`POST /payments/{paymentId}/confirm`)이나 " +
        "실패 보고(`POST /payments/{paymentId}/failure`)를 부른다. 결제창 없이 끝난 결제(`completed`)는 null이다. " +
        "이 필드가 없던 서버 응답은 null로 읽는다(그때는 `payUrl`을 연다)",
    ),
  expiresAt: z.string().describe("결제 요청 만료 시각"),
  testPayment: z
    .boolean()
    .describe(
      "테스트 결제(샌드박스) 여부. true면 실제로 돈이 나가지 않는다 — 결제 화면에 테스트 결제 안내를 표시한다",
    ),
  amounts: checkoutSessionSchema.shape.amounts.describe(
    "**확정 결제 금액** — 보낸 배송지로 배송비를 다시 계산한 값이다. 주문서 조회 시점의 `amounts`와 다를 수 있다(제주·도서산간 추가 배송비)",
  ),
  delivery: checkoutDeliverySchema.describe(
    "확정 배송비 내역. `zipCode`는 보낸 배송지의 우편번호다",
  ),
});

export type PaymentStart = z.infer<typeof paymentStartSchema>;

/** 결제창에서 결제하지 못한 이유 */
export const paymentFailureCategorySchema = z.enum([
  "PREPARE_FAILURE",
  "DECLINED",
  "USER_CANCELED",
]);
export type PaymentFailureCategory = z.infer<typeof paymentFailureCategorySchema>;

/**
 * 결제 상태 조회의 현재 상태 값 — 응답 스키마는 서버가 상태를 추가해도 파싱이 깨지지 않게 문자열로 받는다
 * (`pgProvider`와 같은 방식). 화면 분기는 이 목록으로 하고 모르는 값은 확인 중으로 다룬다.
 */
export const PAYMENT_STATUS_VALUES = [
  "pending",
  "processing",
  "completed",
  "failed",
  "expired",
] as const;
export type KnownPaymentStatus = (typeof PAYMENT_STATUS_VALUES)[number];

/** 결제 결과 구분 — 결제 서비스가 스토어프론트에 돌려주는 값과 같다 */
export const PAYMENT_RESULT_VALUES = [
  "COMPLETED",
  "PROCESSING",
  "CANCELED",
  "FAILED",
  "EXPIRED",
  "PENDING",
] as const;
export type KnownPaymentResult = (typeof PAYMENT_RESULT_VALUES)[number];

export const paymentStatusSchema = z.object({
  paymentId: z.string(),
  status: z
    .string()
    .describe(
      "결제 상태. 현재 값은 `pending` 결제 대기 · `processing` 승인 확인 중 · `completed` 결제 완료(주문 생성) · `failed` 실패 · " +
        "`expired` 만료입니다. 상태가 추가될 수 있어 문자열로 받습니다 — 모르는 값은 `processing`처럼 다루고 계속 조회하십시오",
    ),
  result: z
    .string()
    .describe(
      "화면 분기용 결과. `COMPLETED` 결제 완료 · `PROCESSING` 결과 확인 중 · `CANCELED` 구매자가 결제창을 닫음 · " +
        "`FAILED` 결제 실패(다른 결제 옵션으로 재시도 가능) · `EXPIRED` 결제 요청 만료 · `PENDING` 결제 전입니다. " +
        "값이 추가될 수 있어 문자열로 받습니다 — 모르는 값은 `PROCESSING`처럼 다루십시오",
    ),
  orderId: z.string().nullable().describe("결제가 완료됐으면 주문 번호, 그 외에는 null"),
  orderNo: z
    .string()
    .nullable()
    .optional()
    .default(null)
    .describe(
      "결제가 완료됐으면 숫자 주문번호(14자리), 그 외에는 null. 구매자 화면에는 `formatOrderNo`로 표시한다",
    ),
  lastFailure: z
    .object({
      attemptId: z.string(),
      category: z
        .string()
        .describe("`PREPARE_FAILURE`·`DECLINED`·`USER_CANCELED`(값이 추가될 수 있다)"),
      code: z
        .string()
        .nullable()
        .describe("PG가 준 실패 코드. 내부 사유는 null입니다. 화면 분기는 `category`로 하십시오"),
      message: z.string().nullable().describe("구매자에게 보여 줄 안내 문구"),
      optionUnavailable: z
        .boolean()
        .optional()
        .describe(
          "true면 상점의 PG 설정 문제처럼 구매자가 고칠 수 없는 실패입니다. 같은 결제 옵션으로 다시 시도해도 실패하므로 " +
            "그 옵션을 고르지 못하게 하고 다른 결제수단을 고르게 하십시오. 이때 `message`는 그 안내입니다. 서버는 항상 싣습니다",
        ),
    })
    .nullable()
    .describe("현재 결제 시도가 실패·취소로 끝났으면 그 내용, 아니면 null"),
  testPayment: z
    .boolean()
    .describe("테스트 결제(샌드박스)인가. true면 실제로 돈이 나가지 않았습니다"),
  expiresAt: z.string().describe("결제 요청 만료 시각"),
});

export type PaymentStatus = z.infer<typeof paymentStatusSchema>;

/**
 * 결제 서비스가 팝업 opener에 보내는 메시지 — `type`으로 거르고 결과의 원천은 결제 상태 조회다.
 * 안내 문구는 싣지 않는다. 화면 문구는 상태 조회의 `lastFailure`를 쓴다
 */
export const paymentMessageSchema = z.object({
  type: z.literal("sayren:payment"),
  paymentId: z.string(),
  result: z.string(),
  orderId: z.string().optional(),
});

export type PaymentMessage = z.infer<typeof paymentMessageSchema>;
