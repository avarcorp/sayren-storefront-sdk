import * as z from "zod";
import { CURRENCIES } from "./currency";

/**
 * 스토어프론트 쿠폰 계약.
 *
 * 구매자는 주문서에서 쿠폰을 고르거나 코드를 입력한다. 금액 미리보기(`POST /checkout/{checkoutId}/pricing`)는
 * 주문서를 바꾸지 않는 읽기 계산이고, **확정은 결제 시작(`coupons` 필드)만 한다** — 결제 시작이 쿠폰을 예약하고 그 금액으로
 * 결제 금액을 정한다. 결제가 실패하거나 만료되면 예약이 풀려 같은 쿠폰을 다시 쓸 수 있다.
 *
 * 한 주문에 주문 쿠폰 1장, 주문상품 한 줄에 상품 쿠폰 1장까지다. 같은 쿠폰을 두 번 쓸 수 없다.
 */

/** 적용할 쿠폰 한 장 — 발급 쿠폰 id 또는 코드 중 하나 */
export const couponApplicationSchema = z
  .object({
    issueId: z
      .string()
      .min(1)
      .optional()
      .describe("내 쿠폰(발급 쿠폰) id — `GET /me/coupons`의 `issueId`"),
    code: z
      .string()
      .trim()
      .min(1)
      .max(30)
      .optional()
      .describe("쿠폰 코드. 대소문자를 구분하지 않는다"),
    optionId: z
      .string()
      .optional()
      .describe(
        "상품 쿠폰을 걸 주문서 항목의 `optionId`. 생략하면 할인이 가장 큰 항목에 건다. 주문 쿠폰에는 쓰지 않는다. " +
          "같은 `optionId`의 줄이 여럿이면 적용하지 못한다(`LINE_AMBIGUOUS`) — 그때는 `lineId`를 쓴다",
      ),
    lineId: z
      .string()
      .optional()
      .describe(
        "상품 쿠폰을 걸 주문서 줄의 `lineId`. 주면 `optionId`보다 우선한다. 주문 쿠폰에는 쓰지 않는다",
      ),
  })
  .refine((value) => (value.issueId ? 1 : 0) + (value.code ? 1 : 0) === 1, {
    message: "issueId와 code 중 하나만 보내 주십시오",
  });
export type CouponApplication = z.infer<typeof couponApplicationSchema>;

/** 한 번에 적용할 수 있는 쿠폰 수 */
export const MAX_COUPONS_PER_CHECKOUT = 5;

export const couponApplicationListSchema = z
  .array(couponApplicationSchema)
  .max(MAX_COUPONS_PER_CHECKOUT)
  .describe("적용할 쿠폰. 주문 쿠폰 1장, 주문상품 한 줄에 상품 쿠폰 1장까지 함께 쓴다");

/** 쿠폰 혜택 — 응답 표시용. 값이 늘 수 있어 방식은 문자열이다 */
export const couponBenefitViewSchema = z.object({
  type: z.string().describe("할인 방식. 현재 값은 `RATE`(정률 %)·`AMOUNT`(정액 원)"),
  value: z.number().int().describe("정률이면 %, 정액이면 원"),
  maxDiscountAmount: z.number().int().nullable().describe("정률 할인의 최대 할인액. 없으면 null"),
});

/**
 * 확장 혜택 — 응답 표시용. 있으면 `benefit`은 가장 가까운 값이고 이것이 혜택이다. 값이 늘 수 있어 방식은 문자열이다.
 * - `TIERED`: 구간 할인. `tiers`(기준 금액 하한 오름차순, 넘은 가장 높은 구간의 `benefit`)
 * - `BUY_X_GET_Y`: N+1. 같은 상품을 `buy + get`개 담을 때마다 `get`개를 `rate`% 할인(100이면 무료)
 * - `POINT`: 적립금 지급. 할인 대신 구매확정 때 `benefit`만큼 적립(`RATE`면 실결제의 %, 최대 `maxDiscountAmount`)
 */
export const couponRewardViewSchema = z.object({
  type: z.string().describe("현재 값은 `TIERED`·`BUY_X_GET_Y`·`POINT`이고 값이 늘 수 있다"),
  tiers: z
    .array(z.object({ minAmount: z.number().int(), benefit: couponBenefitViewSchema }))
    .optional(),
  buy: z.number().int().optional(),
  get: z.number().int().optional(),
  rate: z.number().int().optional(),
  benefit: couponBenefitViewSchema.optional(),
});
export type CouponRewardView = z.infer<typeof couponRewardViewSchema>;

const rewardField = couponRewardViewSchema
  .nullable()
  .optional()
  .default(null)
  .describe("확장 혜택. 없으면 null이고 `benefit`이 혜택이다. 서버는 항상 싣는다");

/** 쿠폰 한 장의 적용 결과 */
export const couponResultSchema = z.object({
  couponId: z.string(),
  issueId: z.string().nullable().describe("발급 쿠폰 id. 코드로 적용했으면 null"),
  code: z.string().nullable().describe("코드로 적용했으면 그 코드(대문자). 그 밖은 null"),
  name: z.string(),
  kind: z.string().describe("쿠폰 종류. 현재 값은 `ORDER`(주문 쿠폰)·`PRODUCT`(상품 쿠폰)"),
  benefit: couponBenefitViewSchema,
  reward: rewardField,
  applied: z.boolean(),
  discountAmount: z.number().int().describe("이 쿠폰의 할인액. 적용하지 못했으면 0"),
  rewardPoint: z
    .number()
    .int()
    .optional()
    .default(0)
    .describe(
      "적립금 지급 쿠폰이 구매확정 때 줄 적립금(지금 수량 기준). 그 밖은 0. 서버는 항상 싣는다",
    ),
  rejectReason: z
    .string()
    .nullable()
    .describe(
      "적용하지 못한 사유. `MIN_ORDER_AMOUNT`(최소 주문 금액 미달)·`NO_ELIGIBLE_ITEMS`(대상 상품 없음)·`NOT_STARTED`·`EXPIRED`·" +
        "`MEMBER_ONLY`(회원 전용)·`STACK_LIMIT`(같은 종류 쿠폰이 이미 적용됨)·`DUPLICATE_COUPON`·`LINE_NOT_ELIGIBLE`·`NO_DISCOUNT`·" +
        "`LINE_AMBIGUOUS`(같은 `optionId`의 줄이 여럿, `lineId`로 지목한다)·`IN_USE`(다른 결제에서 쓰는 중)·`LIMIT_REACHED`(1인 사용 한도)·`EXHAUSTED`(총 사용 한도)·`INACTIVE`(중지된 쿠폰). 값이 늘 수 있다",
    ),
  optionId: z
    .string()
    .nullable()
    .describe("상품 쿠폰이 걸린 주문서 항목의 `optionId`. 그 밖은 null"),
  lineId: z
    .string()
    .nullable()
    .optional()
    .default(null)
    .describe("상품 쿠폰이 걸린 주문서 줄의 `lineId`. 그 밖은 null. 서버는 항상 싣는다"),
});
export type CouponResult = z.infer<typeof couponResultSchema>;

/** 쿠폰을 반영한 금액 — 결제 금액 = productAmount − couponDiscountAmount + deliveryFee − deliveryDiscountAmount */
export const pricingAmountsSchema = z.object({
  productAmount: z.number().int(),
  deliveryFee: z.number().int(),
  couponDiscountAmount: z.number().int(),
  deliveryDiscountAmount: z.number().int(),
  pointAmount: z
    .number()
    .int()
    .optional()
    .default(0)
    .describe("사용 적립금. 요청에 `pointAmount`가 없으면 0. 서버는 항상 싣는다"),
  rewardPointAmount: z
    .number()
    .int()
    .optional()
    .describe(
      "적립금 지급 쿠폰의 적립 예정 합계(구매확정 때 준다). 결제 금액과 무관하다. 서버는 항상 싣는다",
    ),
  totalAmount: z.number().int().describe("결제 금액"),
});

/** `POST /checkout/{checkoutId}/pricing` 요청 */
export const checkoutPricingRequestSchema = z.object({
  zipCode: z
    .string()
    .regex(/^[0-9]{5}$/, "우편번호 5자리를 입력해 주십시오")
    .optional()
    .describe("배송지 우편번호. 주면 제주·도서산간 추가 배송비까지 반영한다"),
  coupons: couponApplicationListSchema,
  pointAmount: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe(
      "쓸 적립금(회원만). 결제 시작과 같은 규칙으로 실제 사용액을 계산한다(예약하지 않는다)",
    ),
});
export type CheckoutPricingRequest = z.infer<typeof checkoutPricingRequestSchema>;

/** 결제 금액의 하한 — 쿠폰 적용 뒤 결제 금액이 이보다 작으면 결제를 시작할 수 없다 */
export const MIN_PAYMENT_AMOUNT = CURRENCIES.KRW.minPayment;

export const checkoutPricingSchema = z.object({
  amounts: pricingAmountsSchema,
  coupons: z.array(couponResultSchema).describe("요청한 쿠폰마다 한 줄, 요청 순서대로"),
  items: z
    .array(
      z.object({
        optionId: z.string().nullable(),
        lineId: z.string().optional().describe("주문서 줄의 `lineId`. 서버는 항상 싣는다"),
        couponDiscountAmount: z.number().int().describe("이 항목에 들어간 쿠폰 할인"),
        pointAllocation: z
          .number()
          .int()
          .optional()
          .default(0)
          .describe("이 항목에 배분한 적립금. 서버는 항상 싣는다"),
      }),
    )
    .describe("주문서 항목별 쿠폰 할인 — 주문서 `items`와 같은 순서"),
  points: z
    .object({
      balance: z.number().int().describe("내 적립금 잔액"),
      maxUsable: z.number().int().describe("이 금액(쿠폰·배송지 반영)에서 쓸 수 있는 최대 적립금"),
      adjustReason: z
        .string()
        .nullable()
        .describe("요청보다 적게 쓴 이유. `MIN_PAYMENT`: 결제 금액 100원을 남기려고 줄였다"),
      rejectReason: z
        .string()
        .nullable()
        .describe(
          "요청했지만 쓰지 못한 이유 — `MIN_BALANCE`·`MIN_AMOUNT`·`NOT_PAYABLE`. 값이 추가될 수 있다",
        ),
    })
    .nullable()
    .optional()
    .default(null)
    .describe("적립금. 비회원이거나 적립금 사용이 꺼져 있으면 null"),
  payable: z
    .boolean()
    .describe(
      "이 금액으로 결제를 시작할 수 있는가 — 적용하지 못한 쿠폰이 있거나 결제 금액이 1~99원이면 false(0원은 적립금 전액 결제라 true)",
    ),
  paymentRequired: z
    .boolean()
    .optional()
    .default(true)
    .describe(
      "결제수단으로 낼 금액이 남는가. false면 적립금이 결제 금액 전체를 덮어 결제창 없이 끝나므로 결제수단을 고르지 않고 결제 시작에 " +
        "`option`을 보내지 않는다. 판단은 서버가 한다 — 스토어프론트가 금액을 계산해 정하지 않는다. 필드가 없는 이전 응답은 true로 읽는다",
    ),
});
export type CheckoutPricing = z.infer<typeof checkoutPricingSchema>;

/**
 * 쿠폰 사용 조건 한 줄 — 셀러가 정한 조건을 구매자에게 보일 문구다. `label`을 그대로 보이면 되고, 구조화 값(`field`·`operator`·`value`)은
 * 화면을 직접 꾸밀 때 쓴다. 여러 조건이 「또는」으로 묶인 묶음은 `field: "group"`이고 문구만 있다. 조건이 없으면 빈 목록이다.
 */
export const couponRequirementSchema = z.object({
  field: z
    .string()
    .describe(
      "조건 필드(`cart.targetSubtotal`·`customer.daysSinceJoined` 등) 또는 묶음 `group`. 값이 늘 수 있다",
    ),
  operator: z.string().optional().describe("연산자(`>=`·`<=`·`=`·`between`·`in`). 묶음은 없다"),
  value: z
    .union([
      z.number(),
      z.boolean(),
      z.string(),
      z.null(),
      z.array(z.union([z.number(), z.string(), z.null()])),
    ])
    .optional()
    .describe(
      "조건 값 — 숫자·참거짓·문자열, 또는 목록(`in`의 값들, `between`의 `[from, to]`). 금액은 쿠폰 통화 최소 단위다. 묶음은 없다",
    ),
  label: z
    .string()
    .describe("구매자에게 보일 문구 — 「대상 상품 50,000원 이상」 「가입 30일 이상」"),
});
export type CouponRequirement = z.infer<typeof couponRequirementSchema>;

const requirementsField = z
  .array(couponRequirementSchema)
  .optional()
  .default([])
  .describe(
    "사용 조건. `minOrderAmount`보다 넓다 — 주문 금액 전체·구매자·요일 조건도 싣는다. 서버는 항상 싣는다",
  );

/** `GET /checkout/{checkoutId}/coupons` 항목 — 이 주문서에 쓸 수 있는 내 쿠폰 */
export const applicableCouponSchema = z.object({
  issueId: z.string(),
  couponId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  kind: z.string(),
  benefit: couponBenefitViewSchema,
  reward: rewardField,
  minOrderAmount: z.number().int(),
  requirements: requirementsField,
  validUntil: z.string().nullable().describe("유효 기간 끝(이 시각부터 못 쓴다). 없으면 null"),
  applicable: z.boolean().describe("이 주문서에 혼자 적용하면 할인이 되는가"),
  expectedDiscountAmount: z.number().int().describe("혼자 적용했을 때의 예상 할인액"),
  rejectReason: z
    .string()
    .nullable()
    .describe("적용할 수 없는 사유(`couponResultSchema.rejectReason`과 같은 값)"),
});
export type ApplicableCoupon = z.infer<typeof applicableCouponSchema>;

/** `POST /coupons/register` — 쿠폰 번호 등록. 셀러가 나눠 준 1회용 번호를 내 쿠폰으로 옮긴다 */
export const registerCouponRequestSchema = z.object({
  code: z.string().trim().min(1).max(40).describe("쿠폰 번호(대소문자 구분 없음)"),
});
export type RegisterCouponRequest = z.infer<typeof registerCouponRequestSchema>;

/** `GET /me/coupons` 항목 */
export const myCouponSchema = z.object({
  issueId: z.string(),
  couponId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  kind: z.string(),
  benefit: couponBenefitViewSchema,
  reward: rewardField,
  minOrderAmount: z.number().int(),
  requirements: requirementsField,
  status: z
    .string()
    .describe(
      "상태. 현재 값은 `AVAILABLE`(사용 가능)·`RESERVED`(결제 중)·`USED`(사용함)·`EXPIRED`(기간 지남)이고 값이 늘 수 있다",
    ),
  validFrom: z.string(),
  validUntil: z.string().nullable(),
  usedOrderId: z.string().nullable(),
  issuedAt: z.string(),
  source: z
    .string()
    .optional()
    .describe(
      "받은 경로. 현재 값은 `MANUAL`(셀러 지급)·`DOWNLOAD`(직접 받음)·`SIGNUP`(회원가입 축하)이고 값이 늘 수 있다. 서버는 항상 싣는다",
    ),
});
export type MyCoupon = z.infer<typeof myCouponSchema>;

export const myCouponListQuerySchema = z.object({
  status: z
    .enum(["available", "used", "expired"])
    .optional()
    .describe(
      "`available`=사용 가능(결제 중 포함), `used`=사용함, `expired`=기간 지남. 생략하면 전부",
    ),
});

/**
 * 받을 수 있는 쿠폰 — `GET /coupons`. 셀러가 「다운로드」 방식으로 만든 쿠폰 중 지금 받을 수 있는 것
 * (사용 중, 기간 안, 총 발급 한도가 남음)이다. 받은 쿠폰은 내 쿠폰(`GET /me/coupons`)과 주문서의 적용 가능 쿠폰에 그대로 뜬다.
 */
export const storefrontCouponTargetSchema = z.object({
  allProducts: z
    .boolean()
    .describe("전 상품 대상인가(포함 목록이 비어 있다). 제외 목록은 따로 본다"),
  includeProductIds: z.array(z.string()).describe("대상 상품 id"),
  includeCategoryIds: z
    .array(z.string())
    .describe("대상 카테고리 id. 하위 카테고리 상품도 대상이다"),
  excludeProductIds: z.array(z.string()).describe("제외 상품 id. 포함보다 우선한다"),
  excludeCategoryIds: z.array(z.string()).describe("제외 카테고리 id. 포함보다 우선한다"),
});

export const storefrontCouponSchema = z.object({
  couponId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  kind: z.string().describe("쿠폰 종류. 현재 값은 `ORDER`(주문 쿠폰)·`PRODUCT`(상품 쿠폰)"),
  benefit: couponBenefitViewSchema,
  reward: rewardField,
  minOrderAmount: z.number().int().describe("최소 주문 금액(원). 0이면 조건 없음"),
  requirements: requirementsField,
  stackWithInstantDiscount: z
    .boolean()
    .describe("즉시할인 중인 상품에도 쓰는가. false면 할인 중인 상품에는 적용되지 않는다"),
  target: storefrontCouponTargetSchema,
  startsAt: z.string().nullable().describe("사용 시작 시각. 없으면 null"),
  endsAt: z
    .string()
    .nullable()
    .describe("사용 종료 시각(이 시각부터 받거나 쓸 수 없다). 없으면 null"),
  validDaysAfterIssue: z
    .number()
    .int()
    .nullable()
    .describe("받은 뒤 유효 일수. 쿠폰 종료 시각과 둘 중 먼저 끝나는 쪽이 적용된다. 없으면 null"),
  issueStartsAt: z
    .string()
    .nullable()
    .optional()
    .default(null)
    .describe(
      "받기 시작 시각. 이 시각 전에는 목록에 보여도 받을 수 없다(「오픈 예정」). 없으면 사용 시작 시각을 따른다(null). 서버는 항상 싣는다",
    ),
  issueEndsAt: z
    .string()
    .nullable()
    .optional()
    .default(null)
    .describe("받기 종료 시각(이 시각부터 받을 수 없다). 없으면 사용 종료 시각을 따른다(null)"),
  remainingIssueCount: z
    .number()
    .int()
    .nullable()
    .optional()
    .default(null)
    .describe(
      "남은 수량 — 총 발급 한도에서 발급한 수를 뺀 값. 총 발급 한도가 없으면 null. 서버는 항상 싣는다",
    ),
  remainingTodayCount: z
    .number()
    .int()
    .nullable()
    .optional()
    .default(null)
    .describe(
      "오늘 남은 수량 — 하루 발급 한도(한국 시간 0시 기준)에서 오늘 발급한 수를 뺀 값. 0이면 오늘 마감(`downloadable` false)이다. 하루 한도가 없으면 null",
    ),
  perMemberIssueLimit: z.number().int().describe("1인이 받을 수 있는 장수"),
  loginRequired: z.boolean().describe("받으려면 로그인이 필요한가 — 회원 토큰 없이 부르면 true"),
  downloaded: z
    .boolean()
    .nullable()
    .describe("이미 받았는가(회수되지 않은 발급이 있다). 회원 토큰이 없으면 null"),
  downloadable: z
    .boolean()
    .nullable()
    .describe("지금 더 받을 수 있는가(1인 장수가 남았다). 회원 토큰이 없으면 null"),
});
export type StorefrontCoupon = z.infer<typeof storefrontCouponSchema>;

export const storefrontCouponListQuerySchema = z.object({
  productId: z
    .string()
    .optional()
    .describe(
      "이 상품에 쓸 수 있는 쿠폰만(대상 상품·카테고리 기준). 주문 쿠폰은 제외 대상이 아니면 싣는다",
    ),
  page: z.string().optional().describe("페이지 번호 (1부터, 기본 1)"),
  size: z.string().optional().describe("페이지 크기 (기본 20, 최대 100)"),
});

export interface StorefrontCouponListParams {
  productId?: string;
  page?: number;
  size?: number;
}

/** 최대 할인 조합의 쿠폰 한 장 */
export const bestCouponEntrySchema = z.object({
  couponId: z.string(),
  issueId: z
    .string()
    .nullable()
    .describe("가진 쿠폰이면 발급 쿠폰 id. 아직 받지 않은 쿠폰이면 null(`needsDownload: true`)"),
  name: z.string(),
  kind: z.string().describe("쿠폰 종류. 현재 값은 `ORDER`·`PRODUCT`이고 값이 늘 수 있다"),
  discountAmount: z.number().int().describe("이 쿠폰의 할인액"),
  lineId: z
    .string()
    .nullable()
    .describe("상품 쿠폰이 걸린 주문서 줄(`line_{index}`). 주문 쿠폰·상품 기준 계산은 null"),
  needsDownload: z
    .boolean()
    .describe("받아야 쓸 수 있는 쿠폰인가 — 받기(`me.downloadCoupon`) 뒤 같은 할인이 된다"),
});
export type BestCouponEntry = z.infer<typeof bestCouponEntrySchema>;

/**
 * `GET /products/{productId}/coupon-benefit` — 이 상품을 사면 받을 수 있는 최대 쿠폰 할인. 가진 쿠폰 + 지금 받을 수 있는
 * 쿠폰 중 함께 쓸 수 있는 조합을 서버가 고른다. 배송비와 배송비 쿠폰, 코드 입력형 쿠폰은 넣지 않는다. 금액은 서버가 판단한다 — 화면은 그대로 보인다
 */
export const productCouponBenefitSchema = z.object({
  productId: z.string(),
  currency: z.string().describe("금액 통화(요청 판매 권역의 통화). 금액은 이 통화의 최소 단위다"),
  quantity: z.number().int(),
  amount: z.number().int().describe("쿠폰 전 금액 — 즉시할인 반영 판매가 × 수량(옵션 추가금 제외)"),
  maxDiscountAmount: z.number().int().describe("받을 수 있는 최대 쿠폰 할인. 쓸 쿠폰이 없으면 0"),
  priceAfterDiscount: z.number().int().describe("쿠폰 적용 뒤 금액 = `amount − maxDiscountAmount`"),
  coupons: z.array(bestCouponEntrySchema).describe("최대 할인 조합"),
  withPoints: z.boolean().describe("이 조합과 적립금을 함께 쓸 수 있는가"),
  loginRequired: z
    .boolean()
    .describe("로그인하면 더 받을 수 있다 — 회원 토큰 없이 불러 구매자 조건 쿠폰을 빼고 계산했다"),
});
export type ProductCouponBenefit = z.infer<typeof productCouponBenefitSchema>;

export const productCouponBenefitQuerySchema = z.object({
  quantity: z
    .string()
    .regex(/^[1-9]\d{0,2}$/)
    .optional()
    .describe("수량(1~999 정수, 기본 1)"),
  optionId: z
    .string()
    .min(1)
    .max(100)
    .optional()
    .describe(
      "고른 조합(`variants[].optionId`). 주면 조합 추가금이 든 단가로 계산한다. 옵션 없는 상품은 무시한다",
    ),
});

/**
 * `GET /checkout/{checkoutId}/best-coupons` — 가진 쿠폰으로 이 주문서의 쿠폰 할인이 가장 큰 조합(회원 전용).
 * `applications`를 그대로 금액 미리보기·결제 시작의 `coupons`로 넣으면 같은 금액이다. 적립금은 넣지 않고 계산한다
 */
export const checkoutBestCouponsSchema = z.object({
  applications: z
    .array(couponApplicationSchema)
    .describe("결제 시작 `coupons`에 그대로 넣는 값 — 발급 쿠폰 id와 상품 쿠폰의 줄"),
  coupons: z.array(bestCouponEntrySchema),
  discountAmount: z.number().int().describe("쿠폰 할인 합(상품·주문 + 배송비)"),
  totalAmount: z.number().int().describe("이 조합으로 계산한 결제 금액(적립금 전)"),
  withPoints: z.boolean().describe("이 조합과 적립금을 함께 쓸 수 있는가"),
});
export type CheckoutBestCoupons = z.infer<typeof checkoutBestCouponsSchema>;
