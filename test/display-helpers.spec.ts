import { describe, expect, it } from "vitest";
import { optionChoicesOf, priceViewOf, sellerInfoOf } from "../src";

describe("화면 표시 판정 — 화면마다 따로 계산하면 같은 상품의 가격·옵션·사업자 표기가 갈린다", () => {
  it("낼 가격은 즉시할인가, 취소선은 정가가 더 클 때 정가 아니면 판매가다", () => {
    const base = { currency: "KRW", originalPrice: null, discountedPrice: null };
    expect(priceViewOf({ ...base, salePrice: 10000 })).toEqual({
      price: 10000,
      compareAt: null,
      discountRate: null,
      currency: "KRW",
    });
    expect(priceViewOf({ ...base, salePrice: 10000, discountedPrice: 8000 })).toMatchObject({
      price: 8000,
      compareAt: 10000,
      discountRate: 20,
    });
    expect(
      priceViewOf({ ...base, salePrice: 10000, discountedPrice: 8000, originalPrice: 16000 }),
    ).toMatchObject({ price: 8000, compareAt: 16000, discountRate: 50 });
    // 정가가 낼 가격보다 작거나 같으면 취소선을 보이지 않는다
    expect(priceViewOf({ ...base, salePrice: 10000, originalPrice: 9000 }).compareAt).toBeNull();
  });

  it("다른 축의 선택과 이어지는 조합으로 값의 품절·추가금을 정하고 다 고르면 조합을 낸다", () => {
    const product = {
      optionGroups: [
        {
          groupId: "g1",
          name: "색상",
          values: [
            { valueId: "red", name: "빨강" },
            { valueId: "blue", name: "파랑" },
          ],
        },
        {
          groupId: "g2",
          name: "크기",
          values: [
            { valueId: "s", name: "S" },
            { valueId: "l", name: "L" },
          ],
        },
      ],
      variants: [
        {
          variantId: "v1",
          variantNo: null,
          valueIds: ["red", "s"],
          name: "빨강 / S",
          additionalPrice: 0,
          soldOut: false,
        },
        {
          variantId: "v2",
          variantNo: null,
          valueIds: ["red", "l"],
          name: "빨강 / L",
          additionalPrice: 3000,
          soldOut: true,
        },
        {
          variantId: "v3",
          variantNo: null,
          valueIds: ["blue", "s"],
          name: "파랑 / S",
          additionalPrice: 1000,
          soldOut: true,
        },
      ],
    };
    const none = optionChoicesOf(product, [null, null]);
    expect(none.variant).toBeNull();
    // 파랑은 이어지는 조합(v3)이 모두 품절이다. 크기를 고르지 않아 추가금은 아직 없다
    expect(none.groups[0]?.values.map((v) => [v.state, v.additionalPrice])).toEqual([
      ["AVAILABLE", null],
      ["SOLD_OUT", null],
    ]);

    const red = optionChoicesOf(product, ["red", null]);
    expect(red.groups[1]?.values.map((v) => [v.valueId, v.state, v.additionalPrice])).toEqual([
      ["s", "AVAILABLE", 0],
      ["l", "SOLD_OUT", 3000],
    ]);

    const blueL = optionChoicesOf(product, ["blue", "l"]);
    expect(blueL.variant).toBeNull();
    expect(blueL.groups[0]?.values[0]).toMatchObject({
      valueId: "red",
      state: "SOLD_OUT",
      additionalPrice: 3000,
    });

    expect(optionChoicesOf(product, ["red", "s"]).variant?.variantId).toBe("v1");
    const single = { optionGroups: [], variants: product.variants.slice(0, 1) };
    expect(optionChoicesOf(single, []).variant?.variantId).toBe("v1");
  });

  it("사업자 정보는 정한 항목만 순서대로 내고 사업자등록번호를 끊는다", () => {
    expect(
      sellerInfoOf({
        businessName: "흙과 불",
        representativeName: null,
        businessNumber: "1234567890",
        mailOrderSalesNumber: "  ",
        businessAddress: null,
        customerCenterPhone: "02-123-4567",
        customerCenterEmail: null,
        privacyOfficerName: null,
        privacyOfficerEmail: null,
      }),
    ).toEqual([
      { field: "businessName", value: "흙과 불" },
      { field: "businessNumber", value: "123-45-67890" },
      { field: "customerCenterPhone", value: "02-123-4567" },
    ]);
  });
});
