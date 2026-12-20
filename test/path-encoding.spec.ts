import { describe, expect, it, vi } from "vitest";
import { createStorefrontClient } from "../src";

const BASE = "https://demo.store.example.com/storefront/v1";
/** `/`·`?`·`#`·`..`가 섞인 id — 인코딩하지 않으면 다른 경로·쿼리로 해석된다 */
const HOSTILE_ID = "a/../b?x=1#y";
const ENCODED = "a%2F..%2Fb%3Fx%3D1%23y";

function setup() {
  const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "DELETE" || init?.method === "PUT")
      return new Response(null, { status: 204 });
    return new Response(JSON.stringify({ meta: {}, data: {}, error: null }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  const client = createStorefrontClient({ baseUrl: BASE, storeCode: "mystore", fetch: fetchMock });
  const urlOf = () => String(fetchMock.mock.calls.at(-1)?.[0]);
  return { client, urlOf };
}

/** 응답 스키마 파싱 실패는 무시한다 — 이 테스트는 요청 URL만 본다 */
async function settle(promise: Promise<unknown>) {
  await promise.catch(() => undefined);
}

describe("경로 파라미터 인코딩 (path 태그)", () => {
  it("catalog.getProduct", async () => {
    const { client, urlOf } = setup();
    await settle(client.catalog.getProduct(HOSTILE_ID));
    expect(urlOf()).toBe(`${BASE}/products/${ENCODED}`);
  });

  it("catalog.listProductReviews — 경로는 인코딩하고 쿼리는 그대로 붙인다", async () => {
    const { client, urlOf } = setup();
    await settle(client.catalog.listProductReviews(HOSTILE_ID, { page: 1 }));
    expect(urlOf()).toBe(`${BASE}/products/${ENCODED}/reviews?page=1`);
  });

  it("cart.removeItem", async () => {
    const { client, urlOf } = setup();
    await client.cart.removeItem(HOSTILE_ID);
    expect(urlOf()).toBe(`${BASE}/cart/items/${ENCODED}`);
  });

  it("checkout.startPayment", async () => {
    const { client, urlOf } = setup();
    await settle(
      client.checkout.startPayment(HOSTILE_ID, {
        option: { pg: "tosspayments", method: "CARD" },
        returnUrl: "https://shop.example.com/checkout/return",
        shippingAddress: {
          receiverName: "홍길동",
          phone: "01012345678",
          zipCode: "06236",
          address1: "서울시 강남구 테헤란로 1",
        },
      }),
    );
    expect(urlOf()).toBe(`${BASE}/checkout/${ENCODED}/payment`);
  });

  it("payments.getStatus", async () => {
    const { client, urlOf } = setup();
    await settle(client.payments.getStatus(HOSTILE_ID));
    expect(urlOf()).toBe(`${BASE}/payments/${ENCODED}`);
  });

  it("payments.retry", async () => {
    const { client, urlOf } = setup();
    await settle(client.payments.retry(HOSTILE_ID, { option: { pg: "portone", method: "CARD" } }));
    expect(urlOf()).toBe(`${BASE}/payments/${ENCODED}/attempts`);
  });

  it("myOrders.getGuestOrder", async () => {
    const { client, urlOf } = setup();
    await settle(
      client.myOrders.getGuestOrder(HOSTILE_ID, { phone: "01012345678", orderPassword: "secret1" }),
    );
    expect(urlOf()).toBe(`${BASE}/guest/orders/${ENCODED}`);
  });

  it("member.deleteAddress", async () => {
    const { client, urlOf } = setup();
    await client.member.deleteAddress(HOSTILE_ID);
    expect(urlOf()).toBe(`${BASE}/me/addresses/${ENCODED}`);
  });

  it("평범한 id는 그대로다", async () => {
    const { client, urlOf } = setup();
    await settle(client.myOrders.get("ord_123-ABC"));
    expect(urlOf()).toBe(`${BASE}/me/orders/ord_123-ABC`);
  });
});
