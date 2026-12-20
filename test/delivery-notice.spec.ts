import { describe, expect, it } from "vitest";
import { deliveryNoticeOf, productFulfillmentViewSchema } from "../src";

const shipping = (shipping: Record<string, unknown>) =>
  productFulfillmentViewSchema.parse({
    type: "SHIPPING",
    requiresShipping: true,
    shipping: {
      deliveryFee: 3000,
      conditionalFreeAmount: null,
      estimatedDays: "2~3일",
      returnDeliveryFee: 3000,
      exchangeDeliveryFee: 6000,
      ...shipping,
    },
  });

describe("배송 안내 판정 — 화면마다 따로 판정하면 같은 상품의 배송비 문구가 갈린다", () => {
  it("응답 이행 값을 무료·조건부 무료·유료·배송 없음·모름으로 나눈다", () => {
    expect(deliveryNoticeOf(shipping({ deliveryType: "FREE", deliveryFee: 0 }))).toEqual({
      kind: "FREE",
      estimatedDays: "2~3일",
    });
    // 유료 유형이라도 기본 배송비가 0원이면 무료다
    expect(deliveryNoticeOf(shipping({ deliveryType: "PAID", deliveryFee: 0 })).kind).toBe("FREE");
    expect(
      deliveryNoticeOf(
        shipping({ deliveryType: "CONDITIONAL_FREE", conditionalFreeAmount: 50000 }),
      ),
    ).toEqual({ kind: "CONDITIONAL_FREE", fee: 3000, freeOver: 50000, estimatedDays: "2~3일" });
    // 기준 금액이 없는 조건부 무료, 모르는 배송비 유형은 기본 배송비를 유료로 보인다
    expect(deliveryNoticeOf(shipping({ deliveryType: "CONDITIONAL_FREE" }))).toEqual({
      kind: "PAID",
      fee: 3000,
      estimatedDays: "2~3일",
    });
    expect(deliveryNoticeOf(shipping({ deliveryType: "REGIONAL", estimatedDays: " " }))).toEqual({
      kind: "PAID",
      fee: 3000,
      estimatedDays: null,
    });

    const manual = productFulfillmentViewSchema.parse({ type: "MANUAL", requiresShipping: false });
    expect(deliveryNoticeOf(manual)).toEqual({ kind: "NO_SHIPPING" });
    const futureShipping = productFulfillmentViewSchema.parse({
      type: "FREIGHT",
      requiresShipping: true,
    });
    expect(deliveryNoticeOf(futureShipping)).toEqual({ kind: "UNKNOWN" });
    const futureNoShipping = productFulfillmentViewSchema.parse({
      type: "TICKET",
      requiresShipping: false,
    });
    expect(deliveryNoticeOf(futureNoShipping)).toEqual({ kind: "NO_SHIPPING" });
  });
});
