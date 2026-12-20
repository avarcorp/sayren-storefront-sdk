import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  ApiError,
  checkoutSessionSchema,
  createStorefrontClient,
  guestInfoSchema,
  paymentOptionKey,
  paymentOptionListSchema,
  paymentStartSchema,
} from "../src";

const BASE = "https://demo.store.example.com/storefront/v1";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function envelope(data: unknown, status = 200) {
  return jsonResponse(
    { meta: { status, code: "OK", message: "OK", isSuccess: true }, data, error: null },
    status,
  );
}

function envelopeError(status: number, code: string, message: string) {
  return jsonResponse(
    { meta: { status, code, message, isSuccess: false }, data: null, error: { code, message } },
    status,
  );
}

function setup(...responses: Response[]) {
  const fetchMock = vi.fn();
  for (const response of responses) fetchMock.mockResolvedValueOnce(response);
  const client = createStorefrontClient({ baseUrl: BASE, storeCode: "mystore", fetch: fetchMock });
  const call = (index = 0) => {
    const [url, init] = fetchMock.mock.calls[index] as [string, RequestInit];
    return {
      url,
      method: init.method,
      body: init.body === undefined ? undefined : JSON.parse(init.body as string),
    };
  };
  return { client, fetchMock, call };
}

const paymentRequest = {
  option: {
    pg: "tosspayments" as const,
    method: "EASY_PAY" as const,
    provider: "NAVERPAY" as const,
  },
  returnUrl: "https://shop.example.com/checkout/return",
  shippingAddress: {
    receiverName: "김구매",
    phone: "01012345678",
    zipCode: "12345",
    address1: "서울시 어딘가",
  },
};

const tossStart = {
  paymentId: "pay_1",
  attemptId: "att_1",
  option: { pg: "tosspayments", method: "EASY_PAY", provider: "NAVERPAY" },
  payUrl: "http://localhost:4003/pay_1?attemptId=att_1",
  expiresAt: "2026-09-19T00:30:00.000Z",
  testPayment: true,
  // 결제 시작이 배송지로 확정한 금액과 배송비 내역 — 주문서 조회 금액과 다를 수 있다
  amounts: { productAmount: 39000, deliveryFee: 6000, totalAmount: 45000 },
  delivery: {
    baseFee: 3000,
    remoteSurcharge: 3000,
    remoteArea: "JEJU",
    remoteAreaLabel: "제주특별자치도",
    bundleCount: 1,
    freeByThreshold: false,
    zipCode: "63000",
  },
};

describe("checkout.quoteDelivery", () => {
  it("POST /checkout/{id}/delivery-quote — 우편번호로 배송비를 다시 계산한다", async () => {
    const { client, call } = setup(
      envelope({
        amounts: { productAmount: 39000, deliveryFee: 6000, totalAmount: 45000 },
        delivery: {
          baseFee: 3000,
          remoteSurcharge: 3000,
          remoteArea: "JEJU",
          remoteAreaLabel: "제주특별자치도",
          bundleCount: 1,
          freeByThreshold: false,
          zipCode: "63000",
        },
      }),
    );
    const quote = await client.checkout.quoteDelivery("chk_1", { zipCode: "63000" });
    expect(call().method).toBe("POST");
    expect(call().url).toBe(`${BASE}/checkout/chk_1/delivery-quote`);
    expect(call().body).toEqual({ zipCode: "63000" });
    expect(quote.amounts.deliveryFee).toBe(6000);
    expect(quote.delivery.remoteAreaLabel).toBe("제주특별자치도");
  });

  it("우편번호 5자리가 아니면 보내기 전에 거절한다", () => {
    const { client } = setup(envelope({}));
    // 요청 스키마 검증은 동기다 — 네트워크를 타기 전에 던진다
    expect(() => client.checkout.quoteDelivery("chk_1", { zipCode: "630" })).toThrow();
  });
});

describe("checkout.startPayment", () => {
  it("POST /checkout/{id}/payment — 옵션·복귀 주소를 보내고 결제 서비스 주소를 받는다", async () => {
    const { client, call } = setup(envelope(tossStart));
    const start = await client.checkout.startPayment("chk_1", paymentRequest);
    expect(call().method).toBe("POST");
    expect(call().url).toBe(`${BASE}/checkout/chk_1/payment`);
    expect(call().body.option).toEqual({
      pg: "tosspayments",
      method: "EASY_PAY",
      provider: "NAVERPAY",
    });
    expect(call().body.returnUrl).toBe(paymentRequest.returnUrl);
    expect(start.payUrl).toBe("http://localhost:4003/pay_1?attemptId=att_1");
    expect(start.attemptId).toBe("att_1");
    expect(start.testPayment).toBe(true);
    // 확정 금액과 배송비 내역이 그대로 온다 — 스토어프론트가 이 값으로 결제 금액을 보여 준다
    expect(start.amounts.totalAmount).toBe(45000);
    expect(start.delivery).toMatchObject({ remoteArea: "JEJU", remoteSurcharge: 3000 });
  });

  it("결제 시작 응답 — status·orderId가 없던 서버 응답은 pending·null로 읽는다", () => {
    const parsed = paymentStartSchema.parse(tossStart);
    expect(parsed.status).toBe("pending");
    expect(parsed.orderId).toBeNull();
  });

  it("결제창 없이 끝난 결제 시작 응답(completed, payUrl·attemptId·option null)을 받는다", () => {
    const parsed = paymentStartSchema.parse({
      ...tossStart,
      status: "completed",
      orderId: "ord_1",
      attemptId: null,
      option: null,
      payUrl: null,
    });
    expect(parsed).toMatchObject({ status: "completed", orderId: "ord_1", payUrl: null });
  });

  it("결제 시작 응답의 알 수 없는 필드는 버리고, launch는 싣는다(없던 서버 응답은 null)", () => {
    const parsed = paymentStartSchema.parse({ ...tossStart, somethingNew: 1 });
    expect(parsed).not.toHaveProperty("somethingNew");
    expect(parsed.launch).toBeNull();
    const launch = {
      type: "tosspayments",
      attemptId: "att_1",
      callbackToken: "tok",
      clientKey: "k",
    };
    // PG별 필드는 그대로 둔다 — 이 SDK가 모르는 PG가 와도 파싱이 깨지지 않는다
    expect(paymentStartSchema.parse({ ...tossStart, launch }).launch).toEqual(launch);
    expect(
      paymentStartSchema.parse({ ...tossStart, launch: { ...launch, type: "inicis" } }).launch
        ?.type,
    ).toBe("inicis");
  });

  it("EASY_PAY 옵션은 간편결제사가 없으면 요청 전에 거부한다", () => {
    const { client } = setup();
    expect(() =>
      client.checkout.startPayment("chk_1", {
        ...paymentRequest,
        option: { pg: "tosspayments", method: "EASY_PAY" } as never,
      }),
    ).toThrow();
  });

  it.each([
    [409, "PAYMENT_NOT_CONFIGURED"],
    [409, "PAYMENT_OPTION_UNAVAILABLE"],
    [503, "PAYMENT_PROVIDER_UNAVAILABLE"],
  ])("%i %s를 ApiError로 던진다", async (status, code) => {
    const { client } = setup(envelopeError(status, code, "결제 수단 준비 중"));
    const error = await client.checkout
      .startPayment("chk_1", paymentRequest)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(status);
    expect((error as ApiError).code).toBe(code);
  });
});

describe("paymentOptions — OpenAPI 문서화", () => {
  it("주문서 응답의 결제 옵션이 항목 타입(items)을 가진 배열로 문서화된다", () => {
    const json = z.toJSONSchema(checkoutSessionSchema, { io: "output" }) as unknown as {
      properties: Record<string, { type?: string; items?: unknown } | undefined>;
    };
    const options = json.properties.paymentOptions ?? {};
    expect(options.type).toBe("array");
    expect(options.items).toBeTruthy();
    // 항목 안에 결제수단·PG가 실제로 들어 있어야 한다(빈 객체 items면 문서가 비어 보인다)
    expect(JSON.stringify(options.items)).toContain("tosspayments");
  });
});

describe("paymentOptions", () => {
  const option = (extra: Record<string, unknown>) => ({ label: "x", pgName: "y", ...extra });

  it("모르는 결제수단·PG 항목은 빼고 읽는다 (옛 SDK도 목록 파싱이 깨지지 않는다)", () => {
    const parsed = paymentOptionListSchema.parse([
      option({ pg: "tosspayments", method: "CARD" }),
      option({ pg: "tosspayments", method: "EASY_PAY", provider: "NAVERPAY" }),
      option({ pg: "tosspayments", method: "CRYPTO" }),
      option({ pg: "newpg", method: "CARD" }),
      option({ pg: "portone", method: "EASY_PAY", provider: "APPLEPAY" }),
    ]);
    expect(parsed.map(paymentOptionKey)).toEqual([
      "tosspayments:CARD",
      "tosspayments:EASY_PAY:NAVERPAY",
    ]);
  });
});

describe("payments.retry", () => {
  it("POST /payments/{id}/attempts — 다른 옵션으로 새 시도", async () => {
    const { client, call } = setup(envelope(tossStart));
    await client.payments.retry("pay_1", {
      option: { pg: "portone", method: "CARD" },
      returnUrl: "https://shop.example.com/checkout/return",
    });
    expect(call().url).toBe(`${BASE}/payments/pay_1/attempts`);
    expect(call().body.option).toEqual({ pg: "portone", method: "CARD" });
  });

  it("returnUrl을 생략하면 본문에서도 뺀다 — 서버가 결제 시작 때의 복귀 주소를 쓴다", async () => {
    const { client, call } = setup(envelope(tossStart));
    await client.payments.retry("pay_1", { option: { pg: "portone", method: "CARD" } });
    expect(call().body).toEqual({ option: { pg: "portone", method: "CARD" } });
  });

  it("409 PAYMENT_IN_PROGRESS를 ApiError로 던진다", async () => {
    const { client } = setup(envelopeError(409, "PAYMENT_IN_PROGRESS", "승인 확인 중"));
    await expect(
      client.payments.retry("pay_1", { option: { pg: "portone", method: "CARD" } }),
    ).rejects.toMatchObject({ status: 409, code: "PAYMENT_IN_PROGRESS" });
  });
});

describe("payments.getStatus", () => {
  const status = {
    paymentId: "pay_1",
    status: "completed",
    result: "COMPLETED",
    orderId: "ord_1",
    orderNo: "26102612345678",
    lastFailure: null,
    testPayment: true,
    expiresAt: "2026-09-19T00:10:00.000Z",
  };

  it("GET /payments/{paymentId}, 엔벨로프를 언랩하고 testPayment를 파싱한다", async () => {
    const { client, call } = setup(envelope(status));
    const result = await client.payments.getStatus("pay_1");
    expect(result).toEqual(status);
    expect(call().method).toBe("GET");
    expect(call().url).toBe(`${BASE}/payments/pay_1`);
    expect(call().body).toBeUndefined();
  });

  it("paymentId를 경로 세그먼트로 인코딩한다", async () => {
    const { client, call } = setup(envelope(status));
    await client.payments.getStatus("pay/../x?y");
    expect(call().url).toBe(`${BASE}/payments/pay%2F..%2Fx%3Fy`);
  });

  it("완료 전에는 orderId null을 허용하고 알 수 없는 필드는 버린다", async () => {
    const { client } = setup(
      envelope({
        ...status,
        status: "processing",
        result: "PROCESSING",
        orderId: null,
        pgToken: "leak",
      }),
    );
    const result = await client.payments.getStatus("pay_1");
    expect(result.status).toBe("processing");
    expect(result.orderId).toBeNull();
    expect(result).not.toHaveProperty("pgToken");
  });

  it("404 PAYMENT_NOT_FOUND를 ApiError로 던진다", async () => {
    const { client } = setup(envelopeError(404, "PAYMENT_NOT_FOUND", "결제를 찾을 수 없습니다"));
    const error = await client.payments.getStatus("pay_x").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 404, code: "PAYMENT_NOT_FOUND" });
  });

  it("ApiError.details — 엔벨로프 error.details를 보존한다", async () => {
    const { client } = setup(
      new Response(
        JSON.stringify({
          meta: { status: 409, code: "X", message: "m", isSuccess: false },
          data: null,
          error: { code: "X", message: "m", details: { hint: 1 } },
        }),
        { status: 409, headers: { "content-type": "application/json" } },
      ),
    );
    const error = (await client.payments.getStatus("pay_1").catch((e: unknown) => e)) as ApiError;
    expect(error.details).toEqual({ hint: 1 });
  });
});

describe("guestInfoSchema — 주문자 연락처", () => {
  const guest = { name: "주문자", email: "buyer@example.com", orderPassword: "pass1234" };

  it("국내 연락처와 해외 연락처(E.164)를 받는다 — 주문자는 배송 국가와 따로다", () => {
    for (const phone of [
      "01012345678",
      "050712345678",
      "0212345678",
      "+14155550123",
      "+6561234567",
    ]) {
      expect(guestInfoSchema.safeParse({ ...guest, phone }).success, phone).toBe(true);
    }
  });

  it("형식이 아닌 번호는 거절한다", () => {
    for (const phone of ["1234", "010-1234-5678", "+0123456789", "14155550123", "+1"]) {
      expect(guestInfoSchema.safeParse({ ...guest, phone }).success, phone).toBe(false);
    }
  });
});
