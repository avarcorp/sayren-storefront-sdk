import * as z from "zod";
import {
  createHttp,
  path,
  type Query,
  resolveToken,
  SAYREN_STOREFRONT_API_BASE_URL,
  type TokenSource,
} from "./http";
import { ANALYTICS_SESSION_HEADER, ANALYTICS_VISITOR_HEADER } from "./schemas/analytics";
import type { LoginRequest, SignupRequest } from "./schemas/auth";
import {
  anonymousSessionSchema,
  type IdpAuthorizeRequest,
  type IdpTokenRequest,
  idpAuthorizeRequestSchema,
  idpAuthorizeResponseSchema,
  idpTokenRequestSchema,
  type LinkIdentityRequest,
  linkIdentityRequestSchema,
  loginRequestSchema,
  memberIdentitiesSchema,
  type PasswordResetRequest,
  passwordResetRequestSchema,
  type SocialProvider,
  signupRequestSchema,
  tokenPairSchema,
  type WithdrawRequest,
  withdrawRequestSchema,
} from "./schemas/auth";
import {
  type AddCartItemRequest,
  addCartItemRequestSchema,
  cartSchema,
  type UpdateCartItemRequest,
  updateCartItemRequestSchema,
} from "./schemas/cart";
import {
  type CollectionProductParams,
  categoryNodeSchema,
  collectionProductPageSchema,
  type ProductSearchParams,
  productCardSchema,
  productDetailSchema,
  productPageSchema,
  sitemapProductPageSchema,
  storefrontCollectionDetailSchema,
  storefrontCollectionSchema,
} from "./schemas/catalog";
import {
  type ConfirmPaymentRequest,
  type CreateCheckoutRequest,
  checkoutSessionSchema,
  confirmPaymentRequestSchema,
  createCheckoutRequestSchema,
  type DeliveryQuoteRequest,
  deliveryQuoteRequestSchema,
  deliveryQuoteSchema,
  paymentConfirmResultSchema,
  paymentFailureResultSchema,
  paymentStartSchema,
  paymentStatusSchema,
  type ReportPaymentFailureRequest,
  type RetryPaymentRequest,
  reportPaymentFailureRequestSchema,
  retryPaymentRequestSchema,
  type StartPaymentRequest,
  startPaymentRequestSchema,
} from "./schemas/checkout";
import {
  type CreateClaimRequest,
  claimPreviewSchema,
  createClaimRequestSchema,
  createClaimResultSchema,
  myClaimSchema,
} from "./schemas/claim";
import {
  flowActionRequestSchema,
  flowActionResultSchema,
  guestFlowActionRequestSchema,
  orderFlowActionResultSchema,
} from "./schemas/commerce-flow";
import {
  type ClaimStatus,
  type OrderItemStatus,
  type PageParams,
  pageSchema,
} from "./schemas/common";
import {
  type ConsentUpdateRequest,
  consentUpdateRequestSchema,
  memberConsentsSchema,
} from "./schemas/consent";
import {
  applicableCouponSchema,
  type CheckoutPricingRequest,
  checkoutBestCouponsSchema,
  checkoutPricingRequestSchema,
  checkoutPricingSchema,
  myCouponSchema,
  productCouponBenefitSchema,
  type RegisterCouponRequest,
  registerCouponRequestSchema,
  type StorefrontCouponListParams,
  storefrontCouponSchema,
} from "./schemas/coupon";
import {
  type CreateCustomerInquiryRequest,
  type CustomerInquiryCategory,
  createCustomerInquiryRequestSchema,
  customerInquirySchema,
} from "./schemas/customer-inquiry";
import { pickupLocationViewSchema } from "./schemas/fulfillment";
import { type CreateInquiryRequest, publicInquirySchema } from "./schemas/inquiry";
import {
  type MemberAddressWrite,
  memberAddressSchema,
  memberAddressWriteSchema,
  memberSchema,
  type UpdateProfileRequest,
  updateProfileRequestSchema,
} from "./schemas/member";
import { deliveryTrackingSchema, myOrderSchema } from "./schemas/order";
import {
  memberPointEntryPageSchema,
  memberPointsSchema,
  storefrontPointPolicySchema,
} from "./schemas/points";
import {
  type OrderInputUploadRequest,
  orderInputUploadRequestSchema,
} from "./schemas/product-options";
import {
  type CreateReviewRequest,
  createReviewRequestSchema,
  createReviewResultSchema,
  myReviewSchema,
  type ProductReviewParams,
  type ReviewImageUploadRequest,
  reviewImageUploadRequestSchema,
  reviewPageSchema,
  type UpdateReviewRequest,
  updateReviewRequestSchema,
  uploadTicketSchema,
  writableReviewSchema,
} from "./schemas/review";
import { calendarDayViewSchema } from "./schemas/stay";
import { storefrontStoreSchema } from "./schemas/store";
import type { StorefrontSession } from "./session";

export interface StorefrontClientOptions {
  /** 스토어프론트 API 주소(버전 경로 포함). 생략하면 운영 주소(`SAYREN_STOREFRONT_API_BASE_URL`, `https://api.sayren.io/storefront/v1`) — 개발·로컬에서만 지정한다 */
  baseUrl?: string;
  /**
   * 테넌트 상점 코드 — `X-Store-Code` 헤더로 전송한다. 공유 API 호스트로 접근할 때
   * 서버가 Host 서브도메인을 추측하는 대신 명시적으로 테넌트를 지정한다(멀티테넌트 격리).
   * 함수로 전달하면 매 요청마다 재평가.
   */
  storeCode?: TokenSource;
  /** 회원 Access Token. 함수로 전달하면 매 요청마다 재평가 */
  accessToken?: TokenSource;
  /**
   * accessToken의 별칭 옵션 — `{ auth: { accessToken } }` 형태로 전달할 수 있다.
   * 우선순위: 명시적 `accessToken` 옵션 > `auth.accessToken` > `session.accessToken`.
   */
  auth?: { accessToken?: string };
  /** 비회원 장바구니 토큰 */
  cartToken?: TokenSource;
  /**
   * 방문 분석 식별자 — 방문자·세션 ID(`sy_vid`·`sy_sid` 쿠키 값). 실으면 서버가 장바구니 담기·결제 시작·구매를
   * 이 방문과 이어 기록한다. 브라우저는 `@sayren/storefront-sdk/analytics`의 `analytics.ids()`, SSR은
   * `analyticsIdsFromCookie(request.headers.get("cookie"))`로 얻는다. 함수로 전달하면 매 요청마다 재평가.
   */
  visitorId?: TokenSource;
  sessionId?: TokenSource;
  /**
   * 구매자 국가(ISO 3166-1 alpha-2) — `X-Buyer-Country` 헤더로 보낸다. 서버가 이 국가의 판매 권역·통화로 가격을 계산한다.
   * 구매자가 고른 국가(쿠키)를 먼저, 없으면 호스팅 환경의 국가 값(Cloudflare `CF-IPCountry` 등)을 넘긴다. 함수로 전달하면 매 요청마다 재평가
   */
  country?: TokenSource;
  /**
   * 스토어프론트 도메인 — `X-Storefront-Host` 헤더로 보낸다. 셀러가 직접 호스팅하고 그 도메인을 판매 권역에 연결했으면 국가보다 먼저
   * 그 권역으로 판정한다. 함수로 전달하면 매 요청마다 재평가
   */
  host?: TokenSource;
  /**
   * 구매자 언어 — `Accept-Language` 헤더 값으로 보낸다(`en-US`, `en-US,en;q=0.9,ko;q=0.8`). 서버가 판매 권역 언어 중 맞는 언어를 골라
   * 카테고리 이름 등 번역한 값을 내고, 고른 언어를 `GET /store`의 `locale`과 `Content-Language` 헤더로 알린다. 함수로 전달하면 매 요청마다 재평가
   */
  locale?: TokenSource;
  /** 서버가 새 X-Cart-Token을 발급했을 때 호출 */
  onCartToken?: (token: string) => void;
  /**
   * SDK 세션 매니저 — 전달하면 accessToken(Bearer)·401 refresh·복구불가 시 clear를
   * 자동 배선한다. `accessToken`/`auth.accessToken`을 명시하면 그쪽이 우선한다(하위호환).
   */
  session?: StorefrontSession;
  fetch?: typeof globalThis.fetch;
}

export function createStorefrontClient(options: StorefrontClientOptions) {
  const { session } = options;

  // 우선순위: 명시적 accessToken 옵션 > auth.accessToken 별칭 > session.accessToken.
  // session만 전달되고 나머지가 없으면 그쪽에서 배선(하위호환 — 기존 옵션 조합은 그대로 동작).
  const accessTokenSource: TokenSource =
    options.accessToken ??
    options.auth?.accessToken ??
    (session ? () => session.accessToken : undefined);
  const refresh = session ? () => session.refresh() : undefined;
  const onUnauthorized = session ? () => session.clear() : undefined;

  const http = createHttp({
    baseUrl: options.baseUrl ?? SAYREN_STOREFRONT_API_BASE_URL,
    fetch: options.fetch,
    headers: () => {
      const headers: Record<string, string> = {};
      const storeCode = resolveToken(options.storeCode);
      if (storeCode) headers["x-store-code"] = storeCode;
      const accessToken = resolveToken(accessTokenSource);
      if (accessToken) headers.authorization = `Bearer ${accessToken}`;
      const cartToken = resolveToken(options.cartToken);
      if (cartToken) headers["x-cart-token"] = cartToken;
      const visitorId = resolveToken(options.visitorId);
      if (visitorId) headers[ANALYTICS_VISITOR_HEADER] = visitorId;
      const sessionId = resolveToken(options.sessionId);
      if (sessionId) headers[ANALYTICS_SESSION_HEADER] = sessionId;
      const country = resolveToken(options.country);
      if (country) headers["x-buyer-country"] = country;
      const host = resolveToken(options.host);
      if (host) headers["x-storefront-host"] = host;
      const locale = resolveToken(options.locale);
      if (locale) headers["accept-language"] = locale;
      return headers;
    },
    onResponse: (response) => {
      const issued = response.headers.get("x-cart-token");
      if (issued) options.onCartToken?.(issued);
    },
    refresh,
    onUnauthorized,
  });

  return {
    /** 현재 세션 accessToken (session 미전달 시 null) */
    get accessToken(): string | null {
      return session ? session.accessToken : null;
    },
    /** 현재 세션 refreshToken (session 미전달 시 null) */
    get refreshToken(): string | null {
      return session ? session.refreshToken : null;
    },
    /** session.userinfo() 위임 — session 미전달 시 에러 */
    userinfo() {
      if (!session) throw new Error("세션 없음 — createStorefrontSession 필요");
      return session.userinfo();
    },
    auth: {
      /** 비회원 익명 세션 발급 — 응답의 cartToken을 `cartToken` 옵션(X-Cart-Token)으로 쓴다 */
      anonymous: () => http.request("POST", "/auth/anonymous", anonymousSessionSchema),
      signup: (body: SignupRequest) =>
        http.request("POST", "/auth/signup", tokenPairSchema, {
          body: signupRequestSchema.parse(body),
        }),
      login: (body: LoginRequest) =>
        http.request("POST", "/auth/login", tokenPairSchema, {
          body: loginRequestSchema.parse(body),
        }),
      refresh: (refreshToken: string) =>
        http.request("POST", "/auth/token/refresh", tokenPairSchema, { body: { refreshToken } }),
      logout: () => http.requestVoid("POST", "/auth/logout"),
      /** 소셜 로그인 시작 — 공급자 로그인 주소를 받는다. PKCE·state는 `@sayren/storefront-sdk/auth`의 `idp()`가 만든다 */
      idpAuthorize: (provider: SocialProvider, body: IdpAuthorizeRequest) =>
        http.request("POST", path`/auth/idp/${provider}/authorize`, idpAuthorizeResponseSchema, {
          body: idpAuthorizeRequestSchema.parse(body),
        }),
      /** 소셜 로그인 마무리 — 돌아온 1회용 code + codeVerifier를 구매자 토큰으로 바꾼다 */
      idpToken: (body: IdpTokenRequest) =>
        http.request("POST", "/auth/idp/token", tokenPairSchema, {
          body: idpTokenRequestSchema.parse(body),
        }),
      /** 비밀번호 재설정 메일 요청 — 가입 여부와 무관하게 늘 성공한다 */
      requestPasswordReset: (body: PasswordResetRequest) =>
        http.requestVoid("POST", "/auth/password-reset", {
          body: passwordResetRequestSchema.parse(body),
        }),
      /** 구매자 탈퇴 — 로그인 상태(accessToken)에서 비밀번호로 본인 확인. 성공하면 토큰은 모두 무효 */
      withdraw: (body: WithdrawRequest) =>
        http.requestVoid("POST", "/auth/withdraw", { body: withdrawRequestSchema.parse(body) }),
      /** 로그인 수단 — 비밀번호 여부와 연결된 소셜 계정(로그인 필요) */
      identities: () => http.request("GET", "/me/identities", memberIdentitiesSchema),
      /** 소셜 계정 연결 시작(로그인 필요) — 공급자 로그인 주소를 받는다. 본문은 `idpAuthorize`와 같다 */
      linkIdentityAuthorize: (provider: SocialProvider, body: IdpAuthorizeRequest) =>
        http.request(
          "POST",
          path`/me/identities/${provider}/authorize`,
          idpAuthorizeResponseSchema,
          { body: idpAuthorizeRequestSchema.parse(body) },
        ),
      /** 소셜 계정 연결 마무리 — 돌아온 code + codeVerifier로 이 구매자에 연결한다 */
      linkIdentity: (provider: SocialProvider, body: LinkIdentityRequest) =>
        http.request("POST", path`/me/identities/${provider}`, memberIdentitiesSchema, {
          body: linkIdentityRequestSchema.parse(body),
        }),
      /** 소셜 계정 연결 해제 — 마지막 로그인 수단이면 409 `LAST_LOGIN_METHOD` */
      unlinkIdentity: (provider: SocialProvider) =>
        http.request("DELETE", path`/me/identities/${provider}`, memberIdentitiesSchema),
    },

    store: {
      /** 상점 공개 설정 — 이름·고객센터·비회원 주문 허용 여부 */
      get: () => http.request("GET", "/store", storefrontStoreSchema),
    },

    catalog: {
      listCategories: () => http.request("GET", "/categories", z.array(categoryNodeSchema)),
      /** `GET /point-policy` — 상점 적립 정책(리뷰·구매 적립, 유효 기간, 리뷰 작성·수정 기한). 리뷰 혜택 안내에 쓴다 */
      getPointPolicy: () => http.request("GET", "/point-policy", storefrontPointPolicySchema),
      searchProducts: (params?: ProductSearchParams) =>
        http.request("GET", "/products", productPageSchema, { query: params as Query }),
      /** `GET /products/{productId}` — 상품 id(`prod_…`) 또는 숫자 상품번호(`productNo`). 번호는 문자열로 넘긴다 */
      getProduct: (productId: string) =>
        http.request("GET", path`/products/${productId}`, productDetailSchema),
      /** 상품 리뷰 목록 — `variantId`로 옵션(조합)별 리뷰만 받는다(상품 상세 `variants[].variantId`) */
      listProductReviews: (productId: string, params?: ProductReviewParams) =>
        http.request("GET", path`/products/${productId}/reviews`, reviewPageSchema, {
          query: params as Query,
        }),
      listProductInquiries: (productId: string, params?: PageParams) =>
        http.request(
          "GET",
          path`/products/${productId}/inquiries`,
          pageSchema(publicInquirySchema),
          {
            query: params as Query,
          },
        ),
      /**
       * `GET /products/{productId}/calendar` — 날짜별 재고 상품(상세 `inventoryMode: "DATED"`)의 날마다 예약 가능 여부·가격.
       * 기간은 포함이고 최대 120일이다. `variantId`를 생략하면 기본 조합이다
       */
      getProductCalendar: (
        productId: string,
        params: { from: string; to: string; variantId?: string },
      ) =>
        http.request("GET", path`/products/${productId}/calendar`, z.array(calendarDayViewSchema), {
          query: params as Query,
        }),
      createInquiry: (productId: string, body: CreateInquiryRequest) =>
        http.requestVoid("POST", path`/products/${productId}/inquiries`, { body }),
      /**
       * `GET /sitemap/products` — 사이트맵용 판매 중 상품(id·이름·수정 시각, 상품 id 순, 페이지 최대 500).
       * 주소 조립과 XML 변환은 스토어프론트가 한다
       */
      listSitemapProducts: (params?: PageParams) =>
        http.request("GET", "/sitemap/products", sitemapProductPageSchema, {
          query: params as Query,
        }),
      /** 노출 중인 컬렉션(노출 켜짐 + 기간 안) — 셀러가 정한 순서 */
      listCollections: (params?: PageParams) =>
        http.request("GET", "/collections", pageSchema(storefrontCollectionSchema), {
          query: params as Query,
        }),
      /**
       * `GET /coupons` — 지금 받을 수 있는 쿠폰. `productId`를 주면 그 상품에 쓸 수 있는 쿠폰만 싣는다.
       * 회원 토큰이 있으면 항목마다 `downloaded`·`downloadable`을 싣는다. 받기는 `me.downloadCoupon`이다
       */
      listCoupons: (params?: StorefrontCouponListParams) =>
        http.request("GET", "/coupons", pageSchema(storefrontCouponSchema), {
          query: params as Query,
        }),
      /**
       * `GET /products/{productId}/coupon-benefit` — 이 상품의 최대 쿠폰 할인. 가진 쿠폰 + 받을 수 있는 쿠폰 중 함께 쓸 수 있는
       * 조합을 서버가 고른다(「받으면 최대 n원 할인」). 회원 토큰이 없으면 `loginRequired`다
       */
      getCouponBenefit: (productId: string, params?: { quantity?: number; optionId?: string }) =>
        http.request(
          "GET",
          path`/products/${productId}/coupon-benefit`,
          productCouponBenefitSchema,
          { query: params as Query },
        ),
      /** 숨김·기간 밖·없음은 모두 404 `COLLECTION_NOT_FOUND` */
      getCollection: (slug: string) =>
        http.request("GET", path`/collections/${slug}`, storefrontCollectionDetailSchema),
      /** 컬렉션 상품(판매 중만). `sort`를 생략하면 컬렉션의 기본 정렬이다 */
      listCollectionProducts: (slug: string, params?: CollectionProductParams) =>
        http.request("GET", path`/collections/${slug}/products`, collectionProductPageSchema, {
          query: params as Query,
        }),
    },

    /** `GET /pickup-locations` — 방문 수령 장소. 주문서의 `pickupLocationId`로 고른다 */
    pickupLocations: {
      /**
       * `productId`(와 `optionId`)를 주면 장소마다 `purchasable`(그 장소 재고로 방문 수령할 수 있는가)을 싣는다. 생략하면 장소만 준다
       */
      list: (params?: { productId?: string; optionId?: string }) =>
        http.request("GET", "/pickup-locations", z.array(pickupLocationViewSchema), {
          query: params as Query,
        }),
    },

    cart: {
      get: () => http.request("GET", "/cart", cartSchema),
      addItem: (body: AddCartItemRequest) =>
        http.request("POST", "/cart/items", cartSchema, {
          body: addCartItemRequestSchema.parse(body),
        }),
      updateItem: (cartItemId: string, body: UpdateCartItemRequest) =>
        http.request("PATCH", path`/cart/items/${cartItemId}`, cartSchema, {
          body: updateCartItemRequestSchema.parse(body),
        }),
      removeItem: (cartItemId: string) =>
        http.requestVoid("DELETE", path`/cart/items/${cartItemId}`),
      /**
       * 직접 입력 이미지(`type: "image"`) 업로드 자리 — 응답 `uploadUrl`에 파일을 PUT한 뒤 `url`을 담기·바로 구매의
       * `customInputs` 값에 넣는다(여러 장이면 줄바꿈으로 잇는다). 비회원도 부를 수 있다.
       * 형식·크기가 맞지 않으면 400 `UNSUPPORTED_FILE_TYPE`·413 `FILE_TOO_LARGE`, 연타하면 429 `TOO_MANY_REQUESTS`다
       */
      createInputImageUpload: (body: OrderInputUploadRequest) =>
        http.request("POST", "/uploads/order-inputs", uploadTicketSchema, {
          body: orderInputUploadRequestSchema.parse(body),
        }),
    },

    checkout: {
      create: (body: CreateCheckoutRequest) =>
        http.request("POST", "/checkout", checkoutSessionSchema, {
          body: createCheckoutRequestSchema.parse(body),
        }),
      /**
       * `GET /checkout/{checkoutId}` — 만들어 둔 주문서 조회. 셀러가 만든 주문서 링크로 들어온 구매자가 그 주문서로 결제할 때 쓴다.
       *
       * 에러(`ApiError.code`): 404 `CHECKOUT_NOT_FOUND`, 409 `CHECKOUT_EXPIRED`, 409 `ALREADY_PAID`
       */
      get: (checkoutId: string) =>
        http.request("GET", path`/checkout/${checkoutId}`, checkoutSessionSchema),
      /**
       * `POST /checkout/{checkoutId}/delivery-quote` — 배송비 미리보기. 배송지 우편번호로 배송비를 다시 계산한다.
       *
       * 주문서를 만들 때는 배송지를 모르므로 제주·도서산간 추가 배송비가 빠져 있다. 구매자가 배송지를 입력하거나
       * 고칠 때 이 메서드로 금액을 갱신하면 결제 직전에 금액이 바뀌는 일을 피할 수 있다. 주문서를 바꾸지 않는
       * 읽기 계산이고, **최종 금액은 결제 시작 응답의 `amounts`다.**
       *
       * 에러(`ApiError.code`): 404 `CHECKOUT_NOT_FOUND`, 409 `CHECKOUT_EXPIRED`, 409 `ALREADY_PAID`
       */
      quoteDelivery: (checkoutId: string, body: DeliveryQuoteRequest) =>
        http.request("POST", path`/checkout/${checkoutId}/delivery-quote`, deliveryQuoteSchema, {
          body: deliveryQuoteRequestSchema.parse(body),
        }),
      /**
       * `POST /checkout/{checkoutId}/payment` — 결제 시작. 배송지와 결제 옵션(`paymentOptions` 항목 또는 직접 쓴 옵션)으로
       * 결제 세션·첫 시도를 만들고 결제 서비스 주소(`payUrl`)를 돌려준다. 그 주소를 열어 결제를 진행하는 것은
       * `@sayren/storefront-sdk/payments`의 `createPayments().start()`다 — 이 메서드는 값만 받는다.
       *
       * 에러(`ApiError.code`):
       * - 409 `PAYMENT_OPTION_UNAVAILABLE`: 이 상점에서 쓸 수 없는 옵션. `details.paymentOptions`에 지금 목록
       * - 409 `PAYMENT_NOT_CONFIGURED`: 사용 중인 PG가 없다
       * - 400 `RETURN_URL_NOT_ALLOWED`: `returnUrl`이 https가 아니거나(테스트 결제의 localhost는 예외),
       *   상점이 결제 도메인을 등록했는데 그 안이 아니다. 등록하지 않았으면 https 주소는 모두 받는다
       * - 503 `PAYMENT_PROVIDER_UNAVAILABLE`: 고른 PG의 결제창을 준비하지 못했다(다른 옵션으로 다시 시도)
       */
      startPayment: (checkoutId: string, body: StartPaymentRequest) =>
        http.request("POST", path`/checkout/${checkoutId}/payment`, paymentStartSchema, {
          body: startPaymentRequestSchema.parse(body),
        }),
      /**
       * `POST /checkout/{checkoutId}/pricing` — 쿠폰 금액 미리보기. 주문서를 바꾸지 않고 쿠폰을 예약하지 않는다.
       * 확정은 결제 시작의 `coupons`다. 코드 입력은 구매자당 분당 10회까지다(429 `TOO_MANY_REQUESTS`).
       *
       * 에러: 404 `COUPON_NOT_FOUND`(없는 코드·남의 쿠폰)
       */
      pricing: (checkoutId: string, body: CheckoutPricingRequest) =>
        http.request("POST", path`/checkout/${checkoutId}/pricing`, checkoutPricingSchema, {
          body: checkoutPricingRequestSchema.parse(body),
        }),
      /** `GET /checkout/{checkoutId}/coupons` — 이 주문서에 쓸 수 있는 내 쿠폰과 예상 할인(회원 전용) */
      applicableCoupons: (checkoutId: string) =>
        http.request("GET", path`/checkout/${checkoutId}/coupons`, z.array(applicableCouponSchema)),
      /**
       * `GET /checkout/{checkoutId}/best-coupons` — 가진 쿠폰으로 할인이 가장 큰 조합(회원 전용). `applications`를 그대로
       * `pricing`·결제 시작의 `coupons`에 넣는다
       */
      bestCoupons: (checkoutId: string) =>
        http.request("GET", path`/checkout/${checkoutId}/best-coupons`, checkoutBestCouponsSchema),
    },

    payments: {
      /**
       * `GET /storefront/v1/payments/{paymentId}` — 결제 상태 조회. 복귀 화면에서 결과가 확인 중(`processing`)이면
       * `expiresAt`까지 폴링한다. `completed`면 `orderId`로 완료 화면, `failed`·`expired`면 실패 안내다.
       * TTL이 지난 `pending`은 `expired`로 보고된다. `testPayment`는 완료면 주문 플래그, 아니면 세션 환경이다.
       *
       * 에러: 404 `PAYMENT_NOT_FOUND`(없음·다른 상점) · 410 `STORE_CLOSED` · 503 `STORE_SUSPENDED`
       */
      getStatus: (paymentId: string) =>
        http.request("GET", path`/payments/${paymentId}`, paymentStatusSchema),
      /**
       * `POST /payments/{paymentId}/attempts` — 같은 결제에서 다른 결제 옵션으로 다시 시도한다. 새 시도의 결제창 값을
       * 돌려준다. 승인 중이거나 결과 확인 중이면 409 `PAYMENT_IN_PROGRESS`다.
       */
      retry: (paymentId: string, body: RetryPaymentRequest) =>
        http.request("POST", path`/payments/${paymentId}/attempts`, paymentStartSchema, {
          body: retryPaymentRequestSchema.parse(body),
        }),
      /**
       * `POST /payments/{paymentId}/confirm` — PG 결제창이 돌려준 승인 키로 결제를 승인하고 주문을 만든다(복귀 화면).
       * 같은 승인 키의 재호출은 저장된 결과를 돌려준다(멱등).
       *
       * 에러: 403 `CALLBACK_TOKEN_INVALID` · 400 `AMOUNT_MISMATCH` · 402 `PAYMENT_DECLINED` · 409 `ATTEMPT_NOT_CURRENT`·`PAYMENT_IN_PROGRESS`·
       * `ALREADY_PROCESSED` · 409 `ATTEMPT_CAPTURED`(`details.pgTransactionId`로 다시 승인)
       */
      confirm: (paymentId: string, body: ConfirmPaymentRequest) =>
        http.request("POST", path`/payments/${paymentId}/confirm`, paymentConfirmResultSchema, {
          body: confirmPaymentRequestSchema.parse(body),
        }),
      /**
       * `POST /payments/{paymentId}/failure` — 결제창 실패(준비 장애·거절·구매자 취소)를 보고한다. 서버가 PG 기록으로 확인한 뒤
       * 시도를 닫고, 그 뒤 같은 결제를 다른 옵션으로 `retry`할 수 있다. PG에서 이미 매입됐으면 409 `ATTEMPT_CAPTURED`
       * (`details.pgTransactionId`로 승인한다), 확인할 수 없으면 409 `ATTEMPT_RESULT_PENDING`·503 `PG_LOOKUP_UNAVAILABLE`이다.
       */
      reportFailure: (paymentId: string, body: ReportPaymentFailureRequest) =>
        http.request("POST", path`/payments/${paymentId}/failure`, paymentFailureResultSchema, {
          body: reportPaymentFailureRequestSchema.parse(body),
        }),
    },

    myOrders: {
      list: (params?: PageParams & { status?: OrderItemStatus; from?: string }) =>
        http.request("GET", "/me/orders", pageSchema(myOrderSchema), { query: params as Query }),
      get: (orderId: string) => http.request("GET", path`/me/orders/${orderId}`, myOrderSchema),
      /**
       * 비회원 주문 조회 — 주문 id(`ord_…`) 또는 숫자 주문번호(`orderNo`, 하이픈 허용) + 주문할 때 적은 연락처·주문 조회 비밀번호.
       *
       * 에러: 404 `ORDER_NOT_FOUND`(주문이 없거나 연락처·비밀번호가 다름 — 둘을 구분하지 않는다) ·
       * 429 `TOO_MANY_REQUESTS`(주문번호마다 10분에 5번까지 확인하고, 5번째가 틀리면 30분 잠금.
       * 주문번호마다 하루 15번, 상점 전체 분당 한도도 있다. 남은 시간은 `ApiError.details.retryAfterSeconds`).
       * 맞게 조회하면 주문번호의 횟수가 초기화된다. 본문 형식은 `guestInfoSchema`의 `phone`·`orderPassword`와 같다.
       * 429는 연락처·비밀번호가 맞아도 난다 — 「잠시 후 다시 시도」로 안내한다.
       */
      getGuestOrder: (orderId: string, body: { phone: string; orderPassword: string }) =>
        http.request("POST", path`/guest/orders/${orderId}`, myOrderSchema, { body }),
      getDelivery: (orderItemId: string) =>
        http.request("GET", path`/me/order-items/${orderItemId}/delivery`, deliveryTrackingSchema),
      decidePurchase: (orderItemId: string) =>
        http.requestVoid("POST", path`/me/order-items/${orderItemId}/purchase-decision`),
      /**
       * `POST /me/order-items/{id}/actions/{key}` — 주문상품 `actions`에 켜진 행동을 실행한다(시안 승인 등).
       * 응답의 `flowState`·`actions`로 화면을 바로 바꾼다. 에러: 409 `ACTION_NOT_AVAILABLE`(`details.reason`)
       */
      act: (orderItemId: string, key: string, input: Record<string, unknown> = {}) =>
        http.request(
          "POST",
          path`/me/order-items/${orderItemId}/actions/${key}`,
          flowActionResultSchema,
          {
            body: flowActionRequestSchema.parse({ input }),
          },
        ),
      /** 비회원 행동 — 비회원 주문 조회와 같은 연락처·비밀번호 확인과 시도 한도를 지난다 */
      guestAct: (
        orderId: string,
        orderItemId: string,
        key: string,
        body: { phone: string; orderPassword: string; input?: Record<string, unknown> },
      ) =>
        http.request(
          "POST",
          path`/guest/orders/${orderId}/items/${orderItemId}/actions/${key}`,
          flowActionResultSchema,
          { body: guestFlowActionRequestSchema.parse(body) },
        ),
      /**
       * `POST /me/orders/{id}/actions/{key}` — 주문 전체 행동(예: 주문 전체 취소). 그 행동이 켜진 주문상품마다 실행하고 결과를
       * 주문상품별로 준다(부분 실행). 켜진 주문상품이 하나도 없으면 409 `ACTION_NOT_AVAILABLE`
       */
      actOnOrder: (orderId: string, key: string, input: Record<string, unknown> = {}) =>
        http.request(
          "POST",
          path`/me/orders/${orderId}/actions/${key}`,
          orderFlowActionResultSchema,
          {
            body: flowActionRequestSchema.parse({ input }),
          },
        ),
      /** 비회원 주문 전체 행동 — 비회원 주문 조회와 같은 확인·시도 한도 */
      guestActOnOrder: (
        orderId: string,
        key: string,
        body: { phone: string; orderPassword: string; input?: Record<string, unknown> },
      ) =>
        http.request(
          "POST",
          path`/guest/orders/${orderId}/actions/${key}`,
          orderFlowActionResultSchema,
          { body: guestFlowActionRequestSchema.parse(body) },
        ),
    },

    myClaims: {
      create: (orderItemId: string, body: CreateClaimRequest) =>
        http.request("POST", path`/me/order-items/${orderItemId}/claims`, createClaimResultSchema, {
          body: createClaimRequestSchema.parse(body),
        }),
      /** `POST /me/order-items/{id}/claims/preview` — 신청 전 예상 환불·차감. 접수하지 않는다 */
      preview: (orderItemId: string, body: CreateClaimRequest) =>
        http.request(
          "POST",
          path`/me/order-items/${orderItemId}/claims/preview`,
          claimPreviewSchema,
          { body: createClaimRequestSchema.parse(body) },
        ),
      list: (params?: PageParams & { status?: ClaimStatus }) =>
        http.request("GET", "/me/claims", pageSchema(myClaimSchema), { query: params as Query }),
      withdraw: (claimId: string) => http.requestVoid("POST", path`/me/claims/${claimId}/withdraw`),
    },

    member: {
      me: () => http.request("GET", "/me", memberSchema),
      /** `GET /me/points` — 내 적립금 잔액과 30일 안 소멸 예정액 */
      getPoints: () => http.request("GET", "/me/points", memberPointsSchema),
      /** `GET /me/points/history` — 내 적립금 내역(최신순) */
      listPointHistory: (params?: PageParams) =>
        http.request("GET", "/me/points/history", memberPointEntryPageSchema, {
          query: params as Query,
        }),
      updateMe: (body: UpdateProfileRequest) =>
        http.requestVoid("PATCH", "/me", { body: updateProfileRequestSchema.parse(body) }),
      /** 약관·개인정보·마케팅 동의의 현재 상태와 재동의 필요 여부 */
      consents: () => http.request("GET", "/me/consents", memberConsentsSchema),
      /** 재동의·마케팅 동의 변경 — 바꾼 뒤의 상태를 돌려준다 */
      updateConsents: (body: ConsentUpdateRequest) =>
        http.request("POST", "/me/consents", memberConsentsSchema, {
          body: consentUpdateRequestSchema.parse(body),
        }),
      listAddresses: () => http.request("GET", "/me/addresses", z.array(memberAddressSchema)),
      createAddress: (body: MemberAddressWrite) =>
        http.requestVoid("POST", "/me/addresses", { body: memberAddressWriteSchema.parse(body) }),
      updateAddress: (addressId: string, body: MemberAddressWrite) =>
        http.requestVoid("PUT", path`/me/addresses/${addressId}`, {
          body: memberAddressWriteSchema.parse(body),
        }),
      deleteAddress: (addressId: string) =>
        http.requestVoid("DELETE", path`/me/addresses/${addressId}`),
      listWishlist: (params?: PageParams) =>
        http.request("GET", "/me/wishlist", pageSchema(productCardSchema), {
          query: params as Query,
        }),
      addWishlist: (productId: string) =>
        http.requestVoid("POST", "/me/wishlist", { body: { productId } }),
      removeWishlist: (productId: string) =>
        http.requestVoid("DELETE", path`/me/wishlist/${productId}`),
    },

    reviews: {
      /** 내가 쓴 리뷰 — 최신순. 수정·삭제는 항목의 `reviewId`로 한다 */
      listMine: (params?: PageParams) =>
        http.request("GET", "/me/reviews", pageSchema(myReviewSchema), {
          query: params as Query,
        }),
      listWritable: () =>
        http.request("GET", "/me/reviews/writable", z.array(writableReviewSchema)),
      /**
       * 리뷰 사진 업로드 자리 — 응답 `uploadUrl`에 파일을 PUT한 뒤 `url`을 `create`·`update`의 `images`에 넣는다.
       * 형식·크기가 맞지 않으면 400 `UNSUPPORTED_FILE_TYPE`·413 `FILE_TOO_LARGE`, 연타하면 429 `TOO_MANY_REQUESTS`다
       */
      createImageUpload: (body: ReviewImageUploadRequest) =>
        http.request("POST", "/me/uploads", uploadTicketSchema, {
          body: reviewImageUploadRequestSchema.parse(body),
        }),
      create: (orderItemId: string, body: CreateReviewRequest) =>
        http.request(
          "POST",
          path`/me/order-items/${orderItemId}/review`,
          createReviewResultSchema,
          {
            body: createReviewRequestSchema.parse(body),
          },
        ),
      update: (reviewId: string, body: UpdateReviewRequest) =>
        http.requestVoid("PUT", path`/me/reviews/${reviewId}`, {
          body: updateReviewRequestSchema.parse(body),
        }),
      remove: (reviewId: string) => http.requestVoid("DELETE", path`/me/reviews/${reviewId}`),
    },

    inquiries: {
      listMine: (params?: PageParams & { answered?: boolean }) =>
        http.request("GET", "/me/inquiries", pageSchema(publicInquirySchema), {
          query: params as Query,
        }),
    },

    me: {
      /** `GET /me/coupons` — 내 쿠폰. `status`로 사용 가능·사용함·기간 지남을 거른다 */
      coupons: (params?: { status?: "available" | "used" | "expired" }) =>
        http.request("GET", "/me/coupons", z.array(myCouponSchema), { query: params as Query }),
      /**
       * `POST /coupons/{couponId}/download` — 쿠폰 받기(회원 전용). 받은 쿠폰 한 장(내 쿠폰 항목)을 돌려준다.
       *
       * 에러(`ApiError.code`): 401 `UNAUTHORIZED`, 404 `COUPON_NOT_FOUND`(없음·중지·종료·다운로드 쿠폰 아님),
       * 409 `COUPON_ALREADY_DOWNLOADED`(1인 장수를 다 받음)·`COUPON_SOLD_OUT`(총 발급 한도 소진)·`COUPON_NOT_STARTED`·
       * `COUPON_EXPIRED`, 429 `TOO_MANY_REQUESTS`
       */
      downloadCoupon: (couponId: string) =>
        http.request("POST", path`/coupons/${couponId}/download`, myCouponSchema),
      /**
       * `POST /coupons/register` — 쿠폰 번호 등록(회원 전용). 셀러가 나눠 준 1회용 번호를 내 쿠폰으로 옮기고 그 한 장을 돌려준다.
       *
       * 에러(`ApiError.code`): 404 `COUPON_CODE_NOT_FOUND`(없는 번호·중지·종료·대상 아님), 409 `COUPON_CODE_USED`(이미 등록된 번호)·
       * `COUPON_LIMIT_REACHED`(1인 발급 한도)·`COUPON_SOLD_OUT`·`COUPON_EXPIRED`, 429 `TOO_MANY_REQUESTS`(회원당 분당 10회)
       */
      registerCoupon: (body: RegisterCouponRequest) =>
        http.request("POST", "/coupons/register", myCouponSchema, {
          body: registerCouponRequestSchema.parse(body),
        }),
      customerInquiries: {
        create: (body: CreateCustomerInquiryRequest) =>
          http.request("POST", "/me/customer-inquiries", customerInquirySchema, {
            body: createCustomerInquiryRequestSchema.parse(body),
          }),
        list: (params?: PageParams & { answered?: boolean; category?: CustomerInquiryCategory }) =>
          http.request("GET", "/me/customer-inquiries", pageSchema(customerInquirySchema), {
            query: params as Query,
          }),
        get: (inquiryId: string) =>
          http.request("GET", path`/me/customer-inquiries/${inquiryId}`, customerInquirySchema),
      },
    },
  };
}

export type StorefrontClient = ReturnType<typeof createStorefrontClient>;
