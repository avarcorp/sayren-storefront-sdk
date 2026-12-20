import { describe, expect, it, vi } from "vitest";
import {
  addCartItemRequestSchema,
  cartSchema,
  cashReceiptIdentityTypeOf,
  cashReceiptRequestSchema,
  checkoutSessionSchema,
  createCheckoutRequestSchema,
  createStorefrontClient,
  guestInfoSchema,
  myOrderSchema,
  productDetailSchema,
  residentNumberLike,
  shippingAddressInputSchema,
  signupRequestSchema,
  updateCartItemRequestSchema,
} from "../src";

describe("signupRequestSchema", () => {
  const base = {
    email: "buyer@example.com",
    name: "김구매",
    agreements: { terms: true, privacy: true, marketing: false },
  };

  it("영문+숫자 조합 10자 이상 비밀번호를 허용한다", () => {
    expect(signupRequestSchema.safeParse({ ...base, password: "abcdef1234" }).success).toBe(true);
  });

  it("한 종류 문자만으로 구성된 비밀번호를 거부한다", () => {
    expect(signupRequestSchema.safeParse({ ...base, password: "abcdefghij" }).success).toBe(false);
  });

  it("10자 미만 비밀번호를 거부한다", () => {
    expect(signupRequestSchema.safeParse({ ...base, password: "a1!" }).success).toBe(false);
  });

  it("필수 약관 미동의를 거부한다", () => {
    const result = signupRequestSchema.safeParse({
      ...base,
      password: "abcdef1234",
      agreements: { terms: false, privacy: true },
    });
    expect(result.success).toBe(false);
  });
});

describe("cart schemas", () => {
  it("수량 범위(1~999)를 검증한다", () => {
    expect(addCartItemRequestSchema.safeParse({ productId: "P1", quantity: 0 }).success).toBe(
      false,
    );
    expect(addCartItemRequestSchema.safeParse({ productId: "P1", quantity: 1000 }).success).toBe(
      false,
    );
    expect(addCartItemRequestSchema.safeParse({ productId: "P1", quantity: 3 }).success).toBe(true);
  });

  it("빈 부분 수정 요청을 거부한다 (minProperties: 1)", () => {
    expect(updateCartItemRequestSchema.safeParse({}).success).toBe(false);
    expect(updateCartItemRequestSchema.safeParse({ quantity: 2 }).success).toBe(true);
  });

  it("장바구니 응답 스키마를 파싱한다", () => {
    const cart = {
      items: [
        {
          cartItemId: "CI1",
          productId: "P1",
          productName: "티셔츠",
          thumbnailUrl: "https://cdn.example.com/1.jpg",
          optionId: null,
          optionName: null,
          quantity: 2,
          unitPrice: 15000,
          totalPrice: 30000,
          fulfillment: { type: "SHIPPING", requiresShipping: true },
          purchasable: true,
          unpurchasableReason: null,
        },
      ],
      summary: {
        productAmount: 30000,
        deliveryFee: 3000,
        totalAmount: 33000,
        requiresShipping: true,
      },
    };
    expect(cartSchema.parse(cart).items[0]?.totalPrice).toBe(30000);
  });
});

describe("productDetailSchema (축 × 값 → variant)", () => {
  const detail = {
    productId: "P1",
    name: "티셔츠",
    thumbnailUrl: "https://cdn.example.com/1.jpg",
    salePrice: 15000,
    discountedPrice: null,
    discountRate: null,
    freeShipping: true,
    averageRating: 4.5,
    reviewCount: 12,
    soldOut: false,
    description: "설명",
    images: ["https://cdn.example.com/1.jpg"],
    optionGroups: [
      {
        groupId: "G1",
        name: "색상",
        values: [
          { valueId: "V1", name: "블랙" },
          { valueId: "V2", name: "화이트" },
        ],
      },
    ],
    variants: [
      { variantId: "OPT1", valueIds: ["V1"], name: "블랙", additionalPrice: 0, soldOut: false },
      { variantId: "OPT2", valueIds: ["V2"], name: "화이트", additionalPrice: 1000, soldOut: true },
    ],
    fulfillment: {
      type: "SHIPPING",
      requiresShipping: true,
      shipping: {
        deliveryType: "FREE",
        deliveryFee: 0,
        conditionalFreeAmount: null,
        estimatedDays: "1~2일",
        returnDeliveryFee: 0,
        exchangeDeliveryFee: 0,
      },
    },
    returnPeriodDays: 7,
    categoryPath: [{ categoryId: "C1", name: "상의" }],
  };

  it("축·variant 구조를 파싱한다", () => {
    const parsed = productDetailSchema.parse(detail);
    expect(parsed.optionGroups[0]?.values.map((v) => v.valueId)).toEqual(["V1", "V2"]);
    expect(parsed.variants[1]?.soldOut).toBe(true);
  });

  it("구매 적립 예정액 — 없는 응답(옛 서버)은 null, 값은 그대로 읽는다", () => {
    expect(productDetailSchema.parse(detail).purchasePoint).toBeNull();
    expect(productDetailSchema.parse({ ...detail, purchasePoint: 590 }).purchasePoint).toBe(590);
  });

  it('옵션 없는 상품은 valueIds []·name "" 인 variant 1개다', () => {
    const parsed = productDetailSchema.parse({
      ...detail,
      optionGroups: [],
      variants: [{ variantId: "OPT0", valueIds: [], name: "", additionalPrice: 0, soldOut: false }],
    });
    expect(parsed.optionGroups).toEqual([]);
    // 조합 번호가 없는 옛 응답은 null로 읽는다
    expect(parsed.variants).toEqual([
      {
        variantId: "OPT0",
        variantNo: null,
        valueIds: [],
        name: "",
        additionalPrice: 0,
        soldOut: false,
      },
    ]);
  });

  it("구매자에게 수치 재고를 노출하지 않는다", () => {
    const parsed = productDetailSchema.parse({
      ...detail,
      variants: [
        {
          variantId: "OPT1",
          valueIds: ["V1"],
          name: "블랙",
          additionalPrice: 0,
          soldOut: false,
          stockQuantity: 7,
        },
      ],
    });
    expect(Object.keys(parsed.variants[0] ?? {}).sort()).toEqual([
      "additionalPrice",
      "name",
      "soldOut",
      "valueIds",
      "variantId",
      "variantNo",
    ]);
    expect(Object.keys(parsed).some((k) => /stock|quantity|inventory/i.test(k))).toBe(false);
    expect(Object.keys(parsed.optionGroups[0] ?? {}).sort()).toEqual(["groupId", "name", "values"]);
  });

  it("sortOrder는 구매자에게 노출하지 않는다 (배열 순서가 표시 순서)", () => {
    const parsed = productDetailSchema.parse(detail);
    expect("sortOrder" in (parsed.optionGroups[0] ?? {})).toBe(false);
    expect("sortOrder" in (parsed.optionGroups[0]?.values[0] ?? {})).toBe(false);
  });
});

describe("checkout schemas", () => {
  it("cartItemIds와 directItem을 동시에 전달하면 거부한다", () => {
    const result = createCheckoutRequestSchema.safeParse({
      cartItemIds: ["CI1"],
      directItem: { productId: "P1", quantity: 1 },
    });
    expect(result.success).toBe(false);
  });

  it("둘 중 하나는 반드시 전달해야 한다", () => {
    expect(createCheckoutRequestSchema.safeParse({}).success).toBe(false);
    expect(createCheckoutRequestSchema.safeParse({ cartItemIds: ["CI1"] }).success).toBe(true);
    expect(
      createCheckoutRequestSchema.safeParse({ directItem: { productId: "P1", quantity: 1 } })
        .success,
    ).toBe(true);
  });

  it("체크아웃 라인 아이템은 optionId(variantId)로 식별한다", () => {
    const session = {
      checkoutId: "CO1",
      items: [
        {
          productId: "P1",
          productName: "티셔츠",
          optionId: "OPT1",
          optionName: "블랙 / S",
          quantity: 2,
          unitPrice: 15000,
          totalPrice: 30000,
          fulfillment: { type: "SHIPPING", requiresShipping: true },
        },
        {
          productId: "P2",
          productName: "모자",
          optionId: "OPT0",
          optionName: null,
          quantity: 1,
          unitPrice: 9000,
          totalPrice: 9000,
          fulfillment: { type: "SHIPPING", requiresShipping: true },
        },
      ],
      amounts: { productAmount: 39000, deliveryFee: 3000, totalAmount: 42000 },
      delivery: {
        baseFee: 3000,
        remoteSurcharge: 0,
        remoteArea: "NONE",
        remoteAreaLabel: null,
        bundleCount: 1,
        freeByThreshold: false,
        zipCode: null,
      },
      requiresShipping: true,
      expiresAt: "2026-09-18T00:00:00.000Z",
      paymentOptions: [
        { pg: "tosspayments", method: "CARD", label: "신용·체크카드", pgName: "토스페이먼츠" },
      ],
      testPayment: false,
    };
    const parsed = checkoutSessionSchema.parse(session);
    expect(parsed.paymentOptions).toHaveLength(1);
    expect(parsed.items.map((i) => i.optionId)).toEqual(["OPT1", "OPT0"]);
  });

  it("optionId 누락은 거부한다 (nullable이지만 필수 키)", () => {
    expect(
      checkoutSessionSchema.safeParse({
        checkoutId: "CO1",
        items: [
          {
            productId: "P1",
            productName: "티셔츠",
            optionName: null,
            quantity: 1,
            unitPrice: 1000,
            totalPrice: 1000,
          },
        ],
        amounts: { productAmount: 1000, deliveryFee: 0, totalAmount: 1000 },
        expiresAt: "2026-09-18T00:00:00.000Z",
      }).success,
    ).toBe(false);
  });

  it("우편번호 5자리를 검증한다", () => {
    const address = {
      receiverName: "김수령",
      phone: "01012345678",
      zipCode: "123",
      address1: "서울시 강남구",
    };
    expect(shippingAddressInputSchema.safeParse(address).success).toBe(false);
    expect(shippingAddressInputSchema.safeParse({ ...address, zipCode: "06236" }).success).toBe(
      true,
    );
  });
});

describe("cashReceiptRequestSchema — 식별 번호", () => {
  const issue = (type: string, identityNumber: string) =>
    cashReceiptRequestSchema.safeParse({ type, identityNumber }).error?.issues[0];

  it("소득공제는 휴대폰 번호와 현금영수증카드 번호(13~19자리)를 받는다", () => {
    expect(cashReceiptIdentityTypeOf("INCOME_DEDUCTION", "010-1234-5678")).toBe("PHONE");
    expect(cashReceiptIdentityTypeOf("INCOME_DEDUCTION", "1234567890123")).toBe("CARD");
    expect(cashReceiptIdentityTypeOf("INCOME_DEDUCTION", "1234567890123456789")).toBe("CARD");
    // 국세청 자진발급 번호
    expect(cashReceiptIdentityTypeOf("INCOME_DEDUCTION", "010-000-1234")).toBe("PHONE");
  });

  it("지출증빙은 사업자등록번호(10자리)와 현금영수증카드 번호를 받고 휴대폰 번호는 거부한다", () => {
    expect(cashReceiptIdentityTypeOf("EXPENSE_PROOF", "123-45-67890")).toBe("BUSINESS");
    expect(cashReceiptIdentityTypeOf("EXPENSE_PROOF", "1234567890123456")).toBe("CARD");
    expect(cashReceiptIdentityTypeOf("EXPENSE_PROOF", "01012345678")).toBeNull();
  });

  it("카드 번호 자릿수 범위(13~19자리) 밖은 거부한다", () => {
    expect(cashReceiptIdentityTypeOf("EXPENSE_PROOF", "123456789012")).toBeNull();
    expect(cashReceiptIdentityTypeOf("EXPENSE_PROOF", "12345678901234567890")).toBeNull();
  });

  it("주민등록번호 형식은 별도 오류 코드로 거부한다", () => {
    expect(residentNumberLike("9001011234567")).toBe(true);
    expect(residentNumberLike("900101-1234567")).toBe(true);
    expect(cashReceiptIdentityTypeOf("INCOME_DEDUCTION", "900101-1234567")).toBeNull();
    expect(cashReceiptIdentityTypeOf("EXPENSE_PROOF", "9001011234567")).toBeNull();

    const found = issue("INCOME_DEDUCTION", "900101-1234567");
    expect(found?.path).toEqual(["identityNumber"]);
    expect(found?.message).toContain("(RESIDENT_NUMBER_NOT_ALLOWED)");
  });

  it("외국인등록번호 성별 코드(5~8)도 주민등록번호 형식으로 본다", () => {
    expect(residentNumberLike("9001015234567")).toBe(true);
    expect(residentNumberLike("9001018234567")).toBe(true);
  });

  it("주민등록번호로 읽히지 않는 13자리는 카드 번호로 받는다", () => {
    // 월 13은 생년월일이 아니다
    expect(residentNumberLike("9013011234567")).toBe(false);
    // 성별·세기 코드 자리가 0·9다
    expect(residentNumberLike("9001010234567")).toBe(false);
    expect(residentNumberLike("9001019234567")).toBe(false);
    expect(cashReceiptIdentityTypeOf("INCOME_DEDUCTION", "9013011234567")).toBe("CARD");
  });

  it("용도에 맞지 않는 번호는 주민등록번호 코드 없이 형식 오류로 거부한다", () => {
    const found = issue("EXPENSE_PROOF", "01012345678");
    expect(found?.path).toEqual(["identityNumber"]);
    expect(found?.message).not.toContain("RESIDENT_NUMBER_NOT_ALLOWED");
  });

  it("숫자가 아닌 값과 30자 초과를 거부한다", () => {
    expect(cashReceiptIdentityTypeOf("INCOME_DEDUCTION", "010-12ab-5678")).toBeNull();
    expect(
      cashReceiptRequestSchema.safeParse({
        type: "INCOME_DEDUCTION",
        identityNumber: "0".repeat(31),
      }).success,
    ).toBe(false);
  });
});

describe("myOrderSchema — 선택 배송지 필드의 null 응답 (회귀)", () => {
  const order = {
    orderId: "ord_1",
    orderedAt: "2026-09-19T00:00:00.000Z",
    items: [],
    requiresShipping: true,
    shippingAddress: {
      receiverName: "홍길동",
      phone: "01012345678",
      zipCode: "06236",
      address1: "서울시 강남구 테헤란로 1",
      deliveryMemo: null,
      entranceCode: null,
    },
    payment: { method: "CARD", totalAmount: 10000, paidAt: null, receiptUrl: null },
    testPayment: false,
  };

  it("deliveryMemo·entranceCode·address2가 null이어도 파싱한다", () => {
    const parsed = myOrderSchema.parse({
      ...order,
      shippingAddress: { ...order.shippingAddress, address2: null },
    });
    expect(parsed.shippingAddress.entranceCode).toBeNull();
    expect(parsed.shippingAddress.deliveryMemo).toBeNull();
    expect(parsed.shippingAddress.address2).toBeNull();
  });

  it("선택 필드가 아예 없어도 파싱한다", () => {
    const { deliveryMemo: _m, entranceCode: _e, ...rest } = order.shippingAddress;
    expect(myOrderSchema.safeParse({ ...order, shippingAddress: rest }).success).toBe(true);
  });

  it("간편결제사 — 없는 응답은 null이고, 서버가 실으면 그대로 쓴다", () => {
    expect(myOrderSchema.parse(order).payment.easyPayProvider).toBeNull();
    const parsed = myOrderSchema.parse({
      ...order,
      payment: { ...order.payment, method: "EASY_PAY", easyPayProvider: "NAVERPAY" },
    });
    expect(parsed.payment.easyPayProvider).toBe("NAVERPAY");
    // 서버가 간편결제사를 추가해도 파싱이 깨지지 않는다 — 화면이 모르는 값을 원문으로 보여 준다
    const unknown = myOrderSchema.parse({
      ...order,
      payment: { ...order.payment, method: "EASY_PAY", easyPayProvider: "SSGPAY" },
    });
    expect(unknown.payment.easyPayProvider).toBe("SSGPAY");
  });

  it("결제수단 — 이 SDK가 모르는 값(POINT 등)도 파싱한다", () => {
    const parsed = myOrderSchema.parse({
      ...order,
      payment: { ...order.payment, method: "POINT" },
    });
    expect(parsed.payment.method).toBe("POINT");
    const future = myOrderSchema.parse({
      ...order,
      payment: { ...order.payment, method: "GIFT_CARD" },
    });
    expect(future.payment.method).toBe("GIFT_CARD");
  });

  it("응답에는 요청 형식 검증(연락처 regex 등)을 적용하지 않는다", () => {
    const parsed = myOrderSchema.parse({
      ...order,
      shippingAddress: { ...order.shippingAddress, phone: "02-123-4567" },
    });
    expect(parsed.shippingAddress.phone).toBe("02-123-4567");
  });

  it("목록 페이지 — null 배송지 주문이 하나 섞여도 전체 파싱이 성공한다", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          meta: { status: 200, code: "OK", message: "OK", isSuccess: true },
          data: {
            page: 0,
            size: 20,
            totalElements: 2,
            totalPages: 1,
            contents: [
              order,
              {
                ...order,
                orderId: "ord_2",
                shippingAddress: { ...order.shippingAddress, deliveryMemo: "문 앞" },
              },
            ],
          },
          error: null,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const client = createStorefrontClient({
      baseUrl: "https://x.example.com/storefront/v1",
      fetch: fetchMock,
    });
    const page = await client.myOrders.list();
    expect(page.contents.map((o) => o.shippingAddress.deliveryMemo)).toEqual([null, "문 앞"]);
  });

  it("요청 스키마(shippingAddressInputSchema)는 그대로 null을 거부한다", () => {
    expect(shippingAddressInputSchema.safeParse({ ...order.shippingAddress }).success).toBe(false);
  });
});

describe("배송·주문 연락처", () => {
  it("휴대폰·050 안심번호·070·지역번호를 받고, 그 밖은 거절한다", () => {
    for (const phone of [
      "01012345678",
      "0101234567",
      "050713656094",
      "05071234567",
      "07012345678",
      "0212345678",
      "0311234567",
      "0641234567",
    ]) {
      expect(guestInfoSchema.shape.phone.safeParse(phone).success, phone).toBe(true);
      expect(shippingAddressInputSchema.shape.phone.safeParse(phone).success, phone).toBe(true);
    }
    for (const phone of ["010-1234-5678", "12345678", "0001234567", "0901234567", "0101234"]) {
      expect(guestInfoSchema.shape.phone.safeParse(phone).success, phone).toBe(false);
    }
  });
});
