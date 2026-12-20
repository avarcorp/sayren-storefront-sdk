import { describe, expect, it } from "vitest";
import {
  addCartItemRequestSchema,
  cartItemSchema,
  customInputLength,
  normalizeCustomInputValue,
  productDetailSchema,
} from "../src";

describe("직접 입력값 글자 수", () => {
  it("앞뒤 공백을 지운 뒤 코드 포인트로 센다 — 이모지·한글은 1자", () => {
    expect(customInputLength("  Hello  ")).toBe(5);
    expect(customInputLength("🎁")).toBe(1);
    expect("🎁".length).toBe(2);
    expect(customInputLength("가나다🎁")).toBe(4);
    expect(customInputLength("   ")).toBe(0);
  });

  it("제어 문자(줄바꿈)는 공백으로 바꾼다", () => {
    expect(normalizeCustomInputValue(" a\nb\t ")).toBe("a b");
    expect(normalizeCustomInputValue("abc\u202edef\u200b")).toBe("abcdef");
    // NFD 한글은 NFC로 모아 음절 하나를 1자로 센다
    expect(customInputLength("\u1100\u1161")).toBe(1);
  });
});

describe("옵션 계약 가산", () => {
  it("새 필드가 없는 옛 응답은 빈 배열로 읽힌다", () => {
    const item = cartItemSchema.parse({
      cartItemId: "c",
      productId: "p",
      productName: "n",
      thumbnailUrl: null,
      optionId: null,
      optionName: null,
      quantity: 1,
      unitPrice: 100,
      totalPrice: 100,
      fulfillment: { type: "SHIPPING", requiresShipping: true },
      purchasable: true,
      unpurchasableReason: null,
    });
    expect(item.optionSelections).toEqual([]);
    expect(item.customInputs).toEqual([]);
    expect(productDetailSchema.shape.addonGroups.parse(undefined)).toEqual([]);
  });

  it("담기 요청은 addons·customInputs를 받는다", () => {
    expect(
      addCartItemRequestSchema.parse({
        productId: "p",
        quantity: 1,
        addons: [{ groupId: "g", valueId: "v" }],
        customInputs: [{ inputId: "i", value: "x" }],
      }),
    ).toMatchObject({ addons: [{ groupId: "g", valueId: "v" }] });
  });
});
