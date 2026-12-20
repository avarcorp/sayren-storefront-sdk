import * as z from "zod";

/**
 * 사업자 정보 필드 — 전자상거래법 표기(푸터)용이다. 셀러가 정하지 않았으면 null이고, 그 항목은 표시하지 않으면 된다.
 * 옛 서버 응답에 없으면 null로 읽는다.
 */
const businessText = (description: string) =>
  z
    .string()
    .nullable()
    .optional()
    .default(null)
    .describe(`${description}. 정하지 않았으면 null. 서버는 항상 싣는다`);

/**
 * 상점 공개 설정 — `GET /store`. 스토어프론트가 화면을 그릴 때 읽는 값만 담는다.
 */
/** 판매 권역 공개 값 */
export const storefrontMarketSchema = z.object({
  marketId: z.string(),
  name: z.string(),
  currency: z.string().describe("이 권역의 통화"),
  countries: z.array(z.string()).describe("이 권역 국가(ISO 3166-1 alpha-2)"),
  checkoutAvailable: z
    .boolean()
    .optional()
    .default(true)
    .describe(
      "이 권역 통화로 주문을 받는가. 상점이 주문을 받지 않거나(`checkoutAvailable` false) 이 통화로 결제할 PG가 없으면 false이고, 주문서 생성이 409 `NO_PAYMENT_FOR_CURRENCY`다",
    ),
  locales: z
    .array(z.string())
    .optional()
    .describe(
      "이 권역 언어(BCP 47). 첫 언어가 대표 언어다. 언어 선택 메뉴에 쓴다. 비어 있지 않게 서버가 채운다(언어를 정하지 않은 권역은 상점 기본 언어). 옛 서버 응답에는 없다",
    ),
});

export type StorefrontMarket = z.infer<typeof storefrontMarketSchema>;

export const storefrontStoreSchema = z.object({
  storeCode: z.string(),
  markets: z
    .array(storefrontMarketSchema)
    .optional()
    .default([])
    .describe(
      "판매 권역 — 국가 선택 메뉴에 쓴다. 판매 국가는 모든 권역 국가의 합이다. 옛 서버 응답은 빈 목록",
    ),
  market: z
    .object({
      marketId: z.string(),
      currency: z.string(),
      matched: z
        .boolean()
        .describe(
          "요청 국가(`X-Buyer-Country`)·도메인(`X-Storefront-Host`)이 권역에 맞았는가. false면 기본 권역 가격으로 둘러보기만 하고 결제할 수 없다",
        ),
      couponsEnabled: z
        .boolean()
        .optional()
        .default(true)
        .describe(
          "이 권역에서 쿠폰을 쓸 수 있는가. false면 주문서·금액 미리보기의 쿠폰이 409 `COUPONS_UNAVAILABLE_IN_MARKET`이다. 옛 서버 응답은 true",
        ),
    })
    .nullable()
    .optional()
    .default(null)
    .describe("이 요청의 판매 권역. 금액 표시는 이 통화다. 옛 서버 응답은 null"),
  locale: z
    .string()
    .optional()
    .default("ko")
    .describe(
      "이 요청의 언어. `Accept-Language`를 이 권역 언어에 맞춰 고른 값이고, 맞는 언어가 없으면 권역 대표 언어다. 카테고리 이름 등 번역 값이 이 언어다(번역이 없는 칸은 기본 언어). 옛 서버 응답은 ko",
    ),
  defaultLocale: z
    .string()
    .optional()
    .default("ko")
    .describe("상점 기본 언어. 번역이 없는 칸이 이 언어로 보인다. 옛 서버 응답은 ko"),
  name: z.string(),
  logoUrl: z.string().nullable(),
  customerCenterPhone: z.string().nullable(),
  businessHours: z.string().nullable(),
  businessName: businessText("상호(사업자등록증의 상호). 상점명(`name`)과 다를 수 있다"),
  representativeName: businessText("대표자명"),
  businessNumber: businessText(
    "사업자등록번호. 관리 API로 저장한 값은 숫자 10자리(하이픈 없음)이고 표시할 때 `123-45-67890`으로 끊으면 된다",
  ),
  mailOrderSalesNumber: businessText("통신판매업 신고번호. 셀러가 적은 그대로다"),
  businessAddress: businessText("사업장 주소"),
  customerCenterEmail: businessText("고객센터 이메일"),
  privacyOfficerName: businessText("개인정보 보호책임자 성명"),
  privacyOfficerEmail: businessText("개인정보 보호책임자 이메일"),
  /**
   * 비회원 주문 허용. false면 로그인하지 않은 구매자의 주문서 생성·결제 요청이 403 `GUEST_CHECKOUT_DISABLED`다.
   * 장바구니 담기는 된다 — 주문 버튼을 로그인 안내로 바꾸면 된다
   */
  guestCheckout: z.boolean(),
  /**
   * 켜진 로그인 방법 — 화면에 이 순서대로 버튼을 그리면 된다. `password`가 없으면 이메일·비밀번호 가입·로그인이 꺼져 있다
   */
  loginMethods: z.array(z.enum(["password", "kakao", "naver", "google"])),
  /**
   * 지금 주문(결제)을 받을 수 있는가. false면 결제 요청(`POST /checkout/{checkoutId}/payment`)이 409
   * `PAYMENT_NOT_CONFIGURED`다. 장바구니·주문 버튼을 숨기거나 문의 안내로 바꾸면 된다. 장바구니 담기·주문서 생성은 막지 않는다
   */
  checkoutAvailable: z
    .boolean()
    .optional()
    .default(true)
    .describe(
      "지금 주문(결제)을 받을 수 있는가. false면 결제 요청이 409 `PAYMENT_NOT_CONFIGURED`이므로 장바구니·주문 버튼을 숨기거나 문의 안내로 바꾸면 된다. 서버는 항상 싣는다",
    ),
  /** 주문을 받을 때의 결제 환경 — `TEST`면 테스트 결제(돈이 오가지 않는다)다. 주문을 받지 않으면 null */
  checkoutMode: z
    .enum(["LIVE", "TEST"])
    .nullable()
    .optional()
    .default(null)
    .describe(
      "주문을 받을 때의 결제 환경. `TEST`면 테스트 결제라 돈이 오가지 않는다. 주문을 받지 않으면 null. 서버는 항상 싣는다",
    ),
  /**
   * 주문을 받지 않는 사유 — `PAYMENT_NOT_CONFIGURED`(사용 중인 결제 수단 없음). 주문을 받으면 null.
   * `PAYMENT_NOT_LIVE`는 더 싣지 않는다(2026-10-23, 테스트 결제도 주문을 받는다) — 옛 응답을 읽는 클라이언트를 위해 enum에 남긴다
   */
  checkoutUnavailableReason: z
    .enum(["PAYMENT_NOT_CONFIGURED", "PAYMENT_NOT_LIVE"])
    .nullable()
    .optional()
    .default(null)
    .describe(
      "주문을 받지 않는 사유. `PAYMENT_NOT_CONFIGURED`는 사용 중인 결제 수단이 없음이다. 주문을 받으면 null. 서버는 항상 싣는다. `PAYMENT_NOT_LIVE`는 더 싣지 않는다",
    ),
});

export type StorefrontStore = z.infer<typeof storefrontStoreSchema>;

/** 사업자등록번호 10자리를 `123-45-67890`으로 끊는다. 10자리 숫자가 아니면 적힌 그대로다 */
export function formatBusinessNumber(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits.length === 10
    ? `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`
    : value.trim();
}

export type SellerInfoField =
  | "businessName"
  | "representativeName"
  | "businessNumber"
  | "mailOrderSalesNumber"
  | "businessAddress"
  | "customerCenterPhone"
  | "customerCenterEmail"
  | "privacyOfficerName"
  | "privacyOfficerEmail";

const SELLER_INFO_FIELDS: readonly SellerInfoField[] = [
  "businessName",
  "representativeName",
  "businessNumber",
  "mailOrderSalesNumber",
  "businessAddress",
  "customerCenterPhone",
  "customerCenterEmail",
  "privacyOfficerName",
  "privacyOfficerEmail",
];

/**
 * 푸터·판매자 정보에 보일 사업자 정보 줄 — 셀러가 정한 항목만 이 순서로 낸다(비었으면 줄째 없다). 사업자등록번호는 끊어 보인다.
 * 라벨(「상호」 등)은 화면이 정한다. 값을 화면 코드에 적지 않고 이 결과만 그린다
 */
export function sellerInfoOf(
  store: Pick<StorefrontStore, SellerInfoField>,
): { field: SellerInfoField; value: string }[] {
  return SELLER_INFO_FIELDS.flatMap((field) => {
    const value = store[field]?.trim();
    if (!value) return [];
    return [{ field, value: field === "businessNumber" ? formatBusinessNumber(value) : value }];
  });
}
