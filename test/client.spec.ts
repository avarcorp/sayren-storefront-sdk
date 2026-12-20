import { describe, expect, it, vi } from "vitest";
import {
  ApiError,
  buildQuery,
  createStorefrontClient,
  createStorefrontSession,
  type SessionStorage,
  STOREFRONT_SESSION_KEYS,
} from "../src";

/** Map 기반 인메모리 SessionStorage 어댑터 (앱의 쿠키/localStorage 어댑터 대역) */
function memoryStorage(seed?: Record<string, string>): SessionStorage {
  const map = new Map<string, string>(Object.entries(seed ?? {}));
  return {
    get: (key) => map.get(key) ?? null,
    set: (key, value) => {
      map.set(key, value);
    },
    remove: (key) => {
      map.delete(key);
    },
  };
}

describe("createStorefrontClient 기본 주소", () => {
  it("baseUrl을 생략하면 운영 스토어프론트 API 주소로 부르고, fetch를 주입하지 않으면 부를 때의 전역 fetch를 쓴다", async () => {
    const client = createStorefrontClient({ storeCode: "lumen" });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          meta: { status: 404, code: "X", message: "x", isSuccess: false },
          data: null,
          error: { code: "X", message: "x" },
        }),
        {
          status: 404,
          headers: { "content-type": "application/json" },
        },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      await client.catalog.listCategories().catch(() => undefined);
    } finally {
      vi.unstubAllGlobals();
    }
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.sayren.io/storefront/v1/categories");
    expect((init.headers as Record<string, string>)["x-store-code"]).toBe("lumen");
  });
});

function jsonResponse(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });
}

const emptyCart = {
  items: [],
  summary: { productAmount: 0, deliveryFee: 0, totalAmount: 0, requiresShipping: false },
};

describe("buildQuery", () => {
  it("undefined 값을 제외하고 쿼리스트링을 만든다", () => {
    expect(buildQuery({ keyword: "셔츠", page: 2, freeShipping: true, sort: undefined })).toBe(
      `?${new URLSearchParams({ keyword: "셔츠", page: "2", freeShipping: "true" })}`,
    );
    expect(buildQuery()).toBe("");
  });
});

describe("createStorefrontClient", () => {
  it("Bearer 토큰과 X-Cart-Token 헤더를 첨부한다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(emptyCart));
    const client = createStorefrontClient({
      baseUrl: "https://demo.store.example.com/api/v1",
      accessToken: () => "AT",
      cartToken: "CT",
      fetch: fetchMock,
    });

    await client.cart.get();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://demo.store.example.com/api/v1/cart");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer AT");
    expect((init.headers as Record<string, string>)["x-cart-token"]).toBe("CT");
  });

  it("storeCode를 X-Store-Code 헤더로 전송한다 (멀티테넌트 격리)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(emptyCart));
    const client = createStorefrontClient({
      baseUrl: "https://shop.api.example.com/storefront/v1",
      storeCode: () => "acme",
      fetch: fetchMock,
    });

    await client.cart.get();

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)["x-store-code"]).toBe("acme");
  });

  it("country·host를 X-Buyer-Country·X-Storefront-Host로 보내고 생략하면 보내지 않는다", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => jsonResponse(emptyCart));
    await createStorefrontClient({
      baseUrl: "https://shop.api.example.com/storefront/v1",
      country: () => "US",
      host: "shop.example.com",
      fetch: fetchMock,
    }).cart.get();
    await createStorefrontClient({
      baseUrl: "https://shop.api.example.com/storefront/v1",
      fetch: fetchMock,
    }).cart.get();

    const [, withMarket] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(withMarket.headers).toMatchObject({
      "x-buyer-country": "US",
      "x-storefront-host": "shop.example.com",
    });
    const [, without] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(without.headers).not.toHaveProperty("x-buyer-country");
    expect(without.headers).not.toHaveProperty("x-storefront-host");
  });

  it("서버가 발급한 X-Cart-Token을 onCartToken으로 전달한다", async () => {
    const onCartToken = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(emptyCart, {
        headers: { "content-type": "application/json", "x-cart-token": "NEW" },
      }),
    );
    const client = createStorefrontClient({
      baseUrl: "https://demo.store.example.com/api/v1",
      onCartToken,
      fetch: fetchMock,
    });

    await client.cart.get();

    expect(onCartToken).toHaveBeenCalledWith("NEW");
  });

  it("에러 응답을 ApiError(code/message)로 변환한다", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { code: "INSUFFICIENT_STOCK", message: "재고가 부족합니다", traceId: "t-1" },
          { status: 409 },
        ),
      );
    const client = createStorefrontClient({
      baseUrl: "https://demo.store.example.com/api/v1",
      fetch: fetchMock,
    });

    const error = await client.cart
      .addItem({ productId: "P1", quantity: 1 })
      .then(() => null)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(409);
    expect((error as ApiError).code).toBe("INSUFFICIENT_STOCK");
    expect((error as ApiError).traceId).toBe("t-1");
  });

  it("요청 본문을 zod로 사전 검증한다", async () => {
    const fetchMock = vi.fn();
    const client = createStorefrontClient({
      baseUrl: "https://demo.store.example.com/api/v1",
      fetch: fetchMock,
    });

    expect(() => client.cart.addItem({ productId: "P1", quantity: 0 })).toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("표준 응답 엔벨로프", () => {
  const envelope = (content: unknown) => ({
    meta: { status: 200, code: "OK", message: "OK", isSuccess: true },
    content,
    error: null,
  });

  it("성공 엔벨로프의 $.content를 언랩해 파싱한다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(envelope(emptyCart)));
    const client = createStorefrontClient({
      baseUrl: "https://demo.store.example.com/api/v1",
      fetch: fetchMock,
    });
    const cart = await client.cart.get();
    expect(cart.summary.totalAmount).toBe(0);
  });

  it("실패 엔벨로프의 $.error를 ApiError로 매핑한다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          meta: {
            status: 409,
            code: "OUT_OF_STOCK",
            message: "재고가 부족합니다",
            isSuccess: false,
          },
          content: null,
          error: { code: "OUT_OF_STOCK", message: "재고가 부족합니다", traceId: "t-9" },
        },
        { status: 409 },
      ),
    );
    const client = createStorefrontClient({
      baseUrl: "https://demo.store.example.com/api/v1",
      fetch: fetchMock,
    });
    const error = await client.cart
      .addItem({ productId: "P1", quantity: 1 })
      .then(() => null)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe("OUT_OF_STOCK");
    expect((error as ApiError).traceId).toBe("t-9");
    // docs 매핑이 없는 코드에는 필드가 없다
    expect((error as ApiError).docs).toBeUndefined();
  });

  it("$.error.docs를 ApiError.docs로 보존한다 — URL이 아니면 버린다", async () => {
    const errorFor = async (docs: unknown) => {
      const fetchMock = vi.fn().mockResolvedValue(
        jsonResponse(
          {
            meta: {
              status: 403,
              code: "GUEST_CHECKOUT_DISABLED",
              message: "차단",
              isSuccess: false,
            },
            data: null,
            error: { code: "GUEST_CHECKOUT_DISABLED", message: "차단", traceId: "t-10", docs },
          },
          { status: 403 },
        ),
      );
      const client = createStorefrontClient({
        baseUrl: "https://demo.store.example.com/api/v1",
        fetch: fetchMock,
      });
      return (await client.cart
        .get()
        .then(() => null)
        .catch((e: unknown) => e)) as ApiError;
    };

    const url = "https://docs.sayren.io/guides/customers";
    expect((await errorFor(url)).docs).toBe(url);
    // 형식이 틀린 값은 버리고 나머지는 유지한다(진단이 에러 처리 자체를 깨뜨리지 않게)
    const broken = await errorFor("not-a-url");
    expect(broken).toBeInstanceOf(ApiError);
    expect(broken.docs).toBeUndefined();
    expect(broken.code).toBe("GUEST_CHECKOUT_DISABLED");
  });
});

describe("createStorefrontClient — auth 별칭 옵션 (하위호환)", () => {
  it("auth.accessToken을 Bearer로 싣는다 (accessToken 옵션 없을 때)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(emptyCart));
    const client = createStorefrontClient({
      baseUrl: "https://demo.store.example.com/api/v1",
      auth: { accessToken: "AUTH_AT" },
      fetch: fetchMock,
    });

    await client.cart.get();

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer AUTH_AT");
  });

  it("명시적 accessToken 옵션이 auth.accessToken보다 우선한다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(emptyCart));
    const client = createStorefrontClient({
      baseUrl: "https://demo.store.example.com/api/v1",
      accessToken: "EXPLICIT_AT",
      auth: { accessToken: "AUTH_AT" },
      fetch: fetchMock,
    });

    await client.cart.get();

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer EXPLICIT_AT");
  });
});

describe("createStorefrontClient — session 배선", () => {
  const BASE = "https://demo.store.example.com/api/v1";

  it("session.accessToken을 Bearer로 싣고, 401 시 session.refresh로 1회 재시도한다", async () => {
    const storage = memoryStorage({
      [STOREFRONT_SESSION_KEYS.accessToken]: "AT1",
      [STOREFRONT_SESSION_KEYS.refreshToken]: "RT1",
    });
    const sessionFetch = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ accessToken: "AT2", refreshToken: "RT2", expiresIn: 3600 }),
      );
    const session = createStorefrontSession({ baseUrl: BASE, storage, fetch: sessionFetch });

    const apiFetch = vi
      .fn()
      // 첫 호출: 만료된 AT1로 401
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      // 재시도: 새 AT2로 200
      .mockResolvedValueOnce(jsonResponse(emptyCart));

    const client = createStorefrontClient({ baseUrl: BASE, session, fetch: apiFetch });
    await client.cart.get();

    const [, secondInit] = apiFetch.mock.calls[1] as [string, RequestInit];
    expect((secondInit.headers as Record<string, string>).authorization).toBe("Bearer AT2");
    expect(client.accessToken).toBe("AT2");
  });

  it("복구 불가 401이면 session.clear로 세션을 비운다", async () => {
    const storage = memoryStorage({ [STOREFRONT_SESSION_KEYS.accessToken]: "AT1" });
    const session = createStorefrontSession({ baseUrl: BASE, storage, fetch: vi.fn() });
    // refreshToken이 없어 refresh는 false → onUnauthorized(clear)로 넘어간다
    const apiFetch = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));

    const client = createStorefrontClient({ baseUrl: BASE, session, fetch: apiFetch });
    await expect(client.cart.get()).rejects.toThrow();
    expect(client.accessToken).toBeNull();
  });

  it("accessToken/refreshToken getter가 session 값을 반영, session 없으면 null", async () => {
    const storage = memoryStorage({
      [STOREFRONT_SESSION_KEYS.accessToken]: "AT1",
      [STOREFRONT_SESSION_KEYS.refreshToken]: "RT1",
    });
    const session = createStorefrontSession({ baseUrl: BASE, storage });
    const withSession = createStorefrontClient({ baseUrl: BASE, session });
    expect(withSession.accessToken).toBe("AT1");
    expect(withSession.refreshToken).toBe("RT1");

    const withoutSession = createStorefrontClient({ baseUrl: BASE });
    expect(withoutSession.accessToken).toBeNull();
    expect(withoutSession.refreshToken).toBeNull();
  });

  it("userinfo()는 session에 위임하고, session 없으면 던진다", async () => {
    const storage = memoryStorage({ [STOREFRONT_SESSION_KEYS.accessToken]: "AT1" });
    const member = {
      memberId: "M1",
      email: "buyer@example.com",
      name: "구매자",
      phone: null,
      point: 0,
      marketingAgreed: false,
      joinedAt: "2026-01-01T00:00:00.000Z",
      reconsentRequired: false,
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(member));
    const session = createStorefrontSession({ baseUrl: BASE, storage, fetch: fetchMock });
    const client = createStorefrontClient({ baseUrl: BASE, session });

    expect(await client.userinfo()).toEqual(member);

    const withoutSession = createStorefrontClient({ baseUrl: BASE });
    expect(() => withoutSession.userinfo()).toThrow("세션 없음");
  });
});

describe("쿠폰 받기", () => {
  const mine = {
    issueId: "cpi_1",
    couponId: "cpn_1",
    name: "받기 5천 원",
    description: null,
    kind: "ORDER",
    benefit: { type: "AMOUNT", value: 5000, maxDiscountAmount: null },
    minOrderAmount: 0,
    status: "AVAILABLE",
    validFrom: "2026-10-02T00:00:00.000Z",
    validUntil: null,
    usedOrderId: null,
    issuedAt: "2026-10-02T00:00:00.000Z",
    source: "DOWNLOAD",
  };

  it("listCoupons는 GET /coupons에 productId·page를 싣는다", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse({ page: 1, size: 20, totalElements: 0, totalPages: 1, contents: [] }),
      );
    const client = createStorefrontClient({
      baseUrl: "https://api.example.com/sf",
      fetch: fetchMock,
    });
    await client.catalog.listCoupons({ productId: "prod_1", page: 2 });
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.example.com/sf/coupons?productId=prod_1&page=2");
  });

  it("downloadCoupon은 POST /coupons/{id}/download이고 내 쿠폰 한 장을 돌려준다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(mine, { status: 201 }));
    const client = createStorefrontClient({
      baseUrl: "https://api.example.com/sf",
      accessToken: "AT",
      fetch: fetchMock,
    });
    const issued = await client.me.downloadCoupon("cpn/1");
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.example.com/sf/coupons/cpn%2F1/download");
    expect(init.method).toBe("POST");
    expect(issued.source).toBe("DOWNLOAD");
  });
});

describe("최대 쿠폰 할인", () => {
  const entry = {
    couponId: "cpn_1",
    issueId: null,
    name: "받기 20%",
    kind: "PRODUCT",
    discountAmount: 10980,
    lineId: null,
    needsDownload: true,
  };

  it("getCouponBenefit은 GET /products/{id}/coupon-benefit에 quantity·optionId를 싣는다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        productId: "prod_1",
        currency: "KRW",
        quantity: 2,
        amount: 109800,
        maxDiscountAmount: 10980,
        priceAfterDiscount: 98820,
        coupons: [entry],
        withPoints: true,
        loginRequired: false,
      }),
    );
    const client = createStorefrontClient({
      baseUrl: "https://api.example.com/sf",
      fetch: fetchMock,
    });
    const benefit = await client.catalog.getCouponBenefit("prod/1", {
      quantity: 2,
      optionId: "opt_1",
    });
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://api.example.com/sf/products/prod%2F1/coupon-benefit?quantity=2&optionId=opt_1",
    );
    expect(benefit.coupons[0]?.needsDownload).toBe(true);
  });

  it("bestCoupons는 GET /checkout/{id}/best-coupons이고 applications를 그대로 돌려준다", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        applications: [{ issueId: "cpi_1", lineId: "line_0" }],
        coupons: [{ ...entry, issueId: "cpi_1", lineId: "line_0", needsDownload: false }],
        discountAmount: 10980,
        totalAmount: 46920,
        withPoints: true,
      }),
    );
    const client = createStorefrontClient({
      baseUrl: "https://api.example.com/sf",
      accessToken: "AT",
      fetch: fetchMock,
    });
    const best = await client.checkout.bestCoupons("chk_1");
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.example.com/sf/checkout/chk_1/best-coupons");
    expect(best.applications).toEqual([{ issueId: "cpi_1", lineId: "line_0" }]);
  });
});
