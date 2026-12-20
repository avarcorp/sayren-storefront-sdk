import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type PaymentStart, type PaymentStatus } from "../src";
import {
  createPayments,
  type PaymentsEnv,
  paymentResultOf,
  resolvePaymentMode,
} from "../src/payments";
import { PG_SCRIPTS, readPaymentReturn, scrubReturnUrl } from "../src/payments/launch";

const RETURN = "https://shop.example.com/checkout/return";
const PAY_URL = "http://localhost:4003/pay_1?attemptId=att_1";

const CARD = { pg: "tosspayments", method: "CARD" } as const;

/** 스토어프론트 복귀 주소 + sayren 쿼리 — api가 PG 복귀 주소로 만드는 값 */
function returnUrl(pg: string, extra: Record<string, string> = {}): string {
  const url = new URL(RETURN);
  url.search = new URLSearchParams({
    sayrenPaymentId: "pay_1",
    sayrenAttemptId: "att_1",
    sayrenPg: pg,
    sayrenToken: "tok_1",
    ...extra,
  }).toString();
  return url.toString();
}

const TOSS_LAUNCH = {
  type: "tosspayments",
  attemptId: "att_1",
  callbackToken: "tok_1",
  clientKey: "test_ck_1",
  request: { orderId: "202610150001-01", successUrl: returnUrl("tosspayments") },
};

const start: PaymentStart = {
  paymentId: "pay_1",
  status: "pending",
  orderId: null,
  orderNo: null,
  attemptId: "att_1",
  option: CARD,
  payUrl: PAY_URL,
  launch: TOSS_LAUNCH,
  expiresAt: "2099-01-01T00:00:00.000Z",
  testPayment: true,
  // 결제 시작이 배송지로 확정한 금액 — 결제창 오케스트레이션은 이 값을 쓰지 않는다
  amounts: {
    productAmount: 30000,
    deliveryFee: 3000,
    totalAmount: 33000,
    couponDiscountAmount: 0,
    deliveryDiscountAmount: 0,
    pointAmount: 0,
  },
  delivery: {
    baseFee: 3000,
    remoteSurcharge: 0,
    remoteArea: "NONE",
    remoteAreaLabel: null,
    bundleCount: 1,
    freeByThreshold: false,
    zipCode: "04524",
  },
};

const status = (over: Partial<PaymentStatus> = {}): PaymentStatus => ({
  paymentId: "pay_1",
  status: "completed",
  result: "COMPLETED",
  orderId: "ord_1",
  orderNo: "26092512345678",
  lastFailure: null,
  testPayment: true,
  expiresAt: "2026-09-25T00:30:00.000Z",
  ...over,
});

const address = {
  receiverName: "김구매",
  phone: "01012345678",
  zipCode: "12345",
  address1: "서울시 어딘가",
};

interface Globals {
  requestPayment: ReturnType<typeof vi.fn>;
  portoneRequest: ReturnType<typeof vi.fn>;
  naverOpen: ReturnType<typeof vi.fn>;
  naverCreate: ReturnType<typeof vi.fn>;
  tossFactory: ReturnType<typeof vi.fn>;
}

function setup(options: { mobile?: boolean; current?: string; scriptFails?: boolean } = {}) {
  const requestPayment = vi.fn(async () => undefined);
  const tossFactory = vi.fn(() => ({ payment: () => ({ requestPayment }) }));
  const portoneRequest = vi.fn(async () => undefined);
  const naverOpen = vi.fn();
  const naverCreate = vi.fn(() => ({ open: naverOpen }));
  const globalsByName: Record<string, unknown> = {
    TossPayments: Object.assign(tossFactory, { ANONYMOUS: "@@ANONYMOUS" }),
    PortOne: { requestPayment: portoneRequest },
    Naver: { Pay: { create: naverCreate } },
  };
  const env: PaymentsEnv = {
    navigate: vi.fn(),
    currentUrl: () => options.current ?? RETURN,
    device: () =>
      options.mobile
        ? { userAgent: "Mozilla/5.0 (iPhone) Mobile", coarsePointer: true, viewportWidth: 390 }
        : { userAgent: "Mozilla/5.0 (Macintosh)", coarsePointer: false, viewportWidth: 1440 },
    loadScript: vi.fn(async (_src: string, global: string) => {
      if (options.scriptFails) throw new Error("blocked");
      return globalsByName[global];
    }),
    replaceUrl: vi.fn(),
  };
  const client = {
    checkout: { startPayment: vi.fn(async () => start) },
    payments: {
      getStatus: vi.fn(async () => status()),
      retry: vi.fn(async () => start),
      confirm: vi.fn(async () => ({
        orderId: "ord_1",
        status: "PAID",
        totalAmount: 1,
        paidAt: "",
      })),
      reportFailure: vi.fn(async () => ({
        paymentId: "pay_1",
        attemptId: "att_1",
        category: "USER_CANCELED",
      })),
    },
  };
  const payments = createPayments({ client: client as never, returnUrl: RETURN, env });
  const globals: Globals = { requestPayment, portoneRequest, naverOpen, naverCreate, tossFactory };
  return { client, env, payments, globals };
}

/** 페이지가 떠나는 결제창은 끝나지 않는 Promise다 — 마이크로태스크를 비운 뒤 상태를 본다 */
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.useRealTimers();
});

describe("resolvePaymentMode", () => {
  const desktop = {
    userAgent: "Mozilla/5.0 (Macintosh)",
    coarsePointer: false,
    viewportWidth: 1440,
  };

  it("명시한 모드를 그대로 쓴다", () => {
    expect(resolvePaymentMode("popup", desktop)).toBe("popup");
    expect(resolvePaymentMode("redirect", desktop)).toBe("redirect");
  });

  it("auto — 데스크톱은 팝업", () => {
    expect(resolvePaymentMode("auto", desktop)).toBe("popup");
    expect(resolvePaymentMode(undefined, desktop)).toBe("popup");
  });

  it("auto — 모바일 UA는 리다이렉트", () => {
    const ua =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
    expect(resolvePaymentMode("auto", { ...desktop, userAgent: ua })).toBe("redirect");
  });

  it("auto — 좁은 터치 화면은 리다이렉트", () => {
    expect(
      resolvePaymentMode("auto", { ...desktop, coarsePointer: true, viewportWidth: 390 }),
    ).toBe("redirect");
    expect(
      resolvePaymentMode("auto", { ...desktop, coarsePointer: true, viewportWidth: 1024 }),
    ).toBe("popup");
  });
});

describe("paymentResultOf", () => {
  it("COMPLETED — 주문 번호를 싣는다. 주문 번호가 없으면 확인 중이다", () => {
    expect(paymentResultOf(status())).toEqual({
      status: "COMPLETED",
      paymentId: "pay_1",
      orderId: "ord_1",
      orderNo: "26092512345678",
    });
    expect(paymentResultOf(status({ orderId: null })).status).toBe("PROCESSING");
  });

  it("CANCELED — 마지막 실패의 코드·메시지를 쓴다", () => {
    const result = paymentResultOf(
      status({
        status: "pending",
        result: "CANCELED",
        orderId: null,
        lastFailure: {
          attemptId: "att_1",
          category: "USER_CANCELED",
          code: "PAY_PROCESS_CANCELED",
          message: "사용자 취소",
        },
      }),
    );
    expect(result).toMatchObject({ status: "CANCELED", code: "PAY_PROCESS_CANCELED" });
  });

  it("FAILED·EXPIRED — 실패 정보가 없으면 결과 값을 코드로 쓴다", () => {
    expect(
      paymentResultOf(status({ status: "failed", result: "FAILED", orderId: null })),
    ).toMatchObject({ status: "FAILED", code: "FAILED" });
    expect(
      paymentResultOf(status({ status: "expired", result: "EXPIRED", orderId: null })),
    ).toMatchObject({ status: "FAILED", code: "EXPIRED" });
  });

  it("FAILED — 구매자가 고칠 수 없는 실패면 optionUnavailable을 싣는다", () => {
    const failed = (optionUnavailable?: boolean) =>
      paymentResultOf(
        status({
          status: "pending",
          result: "FAILED",
          orderId: null,
          lastFailure: {
            attemptId: "att_1",
            category: "DECLINED",
            code: "V105",
            message: "이 결제수단은 지금 사용할 수 없습니다. 다른 결제수단을 선택하십시오",
            optionUnavailable,
          },
        }),
      );
    expect(failed(true)).toEqual({
      status: "FAILED",
      paymentId: "pay_1",
      code: "V105",
      message: "이 결제수단은 지금 사용할 수 없습니다. 다른 결제수단을 선택하십시오",
      optionUnavailable: true,
    });
    // 옛 서버(필드 없음)·false면 싣지 않는다
    expect(failed(false)).not.toHaveProperty("optionUnavailable");
    expect(failed(undefined)).not.toHaveProperty("optionUnavailable");
  });

  it("PENDING — 결제창이 닫혔으면 취소, 아니면 확인 중이다", () => {
    const pending = status({ status: "pending", result: "PENDING", orderId: null });
    expect(paymentResultOf(pending)).toEqual({ status: "PROCESSING", paymentId: "pay_1" });
    expect(paymentResultOf(pending, { popupClosed: true })).toMatchObject({
      status: "CANCELED",
      code: "POPUP_CLOSED",
    });
  });

  it("모르는 result는 확인 중으로 다룬다", () => {
    expect(paymentResultOf(status({ result: "SOMETHING_NEW", orderId: null })).status).toBe(
      "PROCESSING",
    );
  });
});

describe("payments.start — PG 결제창 직접 호출", () => {
  it("토스페이먼츠 — CDN 스크립트를 불러 clientKey로 requestPayment를 부른다(페이지가 떠난다)", async () => {
    const { client, env, payments, globals } = setup();
    let settled = false;
    void payments.start("chk_1", { option: CARD, shippingAddress: address }).then(() => {
      settled = true;
    });
    await flush();
    expect(client.checkout.startPayment).toHaveBeenCalledWith("chk_1", {
      option: CARD,
      shippingAddress: address,
      guest: undefined,
      returnUrl: RETURN,
    });
    expect(env.loadScript).toHaveBeenCalledWith(PG_SCRIPTS.tosspayments.src, "TossPayments");
    expect(globals.tossFactory).toHaveBeenCalledWith("test_ck_1");
    expect(globals.requestPayment).toHaveBeenCalledWith(TOSS_LAUNCH.request);
    expect(settled).toBe(false);
    // 결제 서비스로 가지 않는다
    expect(env.navigate).not.toHaveBeenCalled();
  });

  it("토스 PC 결제창을 닫으면(USER_CANCEL) 실패 보고 뒤 결제 상태로 결과를 돌려준다", async () => {
    const { client, payments, globals } = setup();
    globals.requestPayment.mockRejectedValueOnce(
      Object.assign(new Error("취소"), { code: "USER_CANCEL" }),
    );
    client.payments.getStatus.mockResolvedValueOnce(
      status({
        status: "pending",
        result: "CANCELED",
        orderId: null,
        lastFailure: {
          attemptId: "att_1",
          category: "USER_CANCELED",
          code: "USER_CANCEL",
          message: "취소",
        },
      }),
    );
    const result = await payments.start("chk_1", { option: CARD, shippingAddress: address });
    expect(client.payments.reportFailure).toHaveBeenCalledWith("pay_1", {
      attemptId: "att_1",
      callbackToken: "tok_1",
      category: "USER_CANCELED",
      code: "USER_CANCEL",
      message: "취소",
    });
    expect(result).toMatchObject({ status: "CANCELED", code: "USER_CANCEL" });
  });

  it("스크립트를 불러오지 못하면 준비 장애로 보고한다(광고 차단·CSP)", async () => {
    const { client, payments } = setup({ scriptFails: true });
    await payments.start("chk_1", { option: CARD, shippingAddress: address });
    expect(client.payments.reportFailure).toHaveBeenCalledWith(
      "pay_1",
      expect.objectContaining({ category: "PREPARE_FAILURE", code: "PG_SCRIPT_UNAVAILABLE" }),
    );
  });

  it("포트원 — PortOne.requestPayment에 request를 그대로 넘기고, 리다이렉트 전 오류 code는 실패 보고다", async () => {
    const { client, env, payments, globals } = setup();
    const portone = {
      ...start,
      launch: {
        type: "portone",
        attemptId: "att_1",
        callbackToken: "tok_1",
        request: { paymentId: "o", storeId: "s" },
      },
    };
    client.checkout.startPayment.mockResolvedValueOnce(portone);
    globals.portoneRequest.mockResolvedValueOnce({ code: "ChannelNotFound", message: "채널 없음" });
    await payments.start("chk_1", { option: CARD, shippingAddress: address });
    expect(env.loadScript).toHaveBeenCalledWith(PG_SCRIPTS.portone.src, "PortOne");
    expect(globals.portoneRequest).toHaveBeenCalledWith({ paymentId: "o", storeId: "s" });
    expect(client.payments.reportFailure).toHaveBeenCalledWith(
      "pay_1",
      expect.objectContaining({ category: "PREPARE_FAILURE", code: "ChannelNotFound" }),
    );
  });

  it("카카오페이 — 스크립트 없이 결제 준비가 준 결제창 주소로 이동한다(PC·모바일)", async () => {
    const kakao = {
      ...start,
      launch: {
        type: "kakaopay",
        attemptId: "att_1",
        callbackToken: "tok_1",
        redirectUrl: { pc: "https://kakao.example/pc", mobile: "https://kakao.example/m" },
      },
    };
    for (const mobile of [false, true]) {
      const { client, env, payments } = setup({ mobile });
      client.checkout.startPayment.mockResolvedValueOnce(kakao);
      void payments.start("chk_1", { option: CARD, shippingAddress: address });
      await flush();
      expect(env.loadScript).not.toHaveBeenCalled();
      expect(env.navigate).toHaveBeenCalledWith(
        mobile ? "https://kakao.example/m" : "https://kakao.example/pc",
      );
    }
  });

  it("PayPal — 스크립트 없이 주문 생성이 준 구매자 승인 주소로 이동한다(카카오페이와 같은 호출 값)", async () => {
    const approve = "https://www.sandbox.paypal.com/checkoutnow?token=9U5543707Y9788208";
    const { client, env, payments } = setup();
    client.checkout.startPayment.mockResolvedValueOnce({
      ...start,
      launch: {
        type: "paypal",
        attemptId: "att_1",
        callbackToken: "tok_1",
        redirectUrl: { pc: approve, mobile: approve },
      },
    });
    void payments.start("chk_1", { option: CARD, shippingAddress: address });
    await flush();
    expect(env.loadScript).not.toHaveBeenCalled();
    expect(env.navigate).toHaveBeenCalledWith(approve);
  });

  it("네이버페이 — Naver.Pay.create(sdk).open(request)를 부른다", async () => {
    const { client, env, payments, globals } = setup();
    const sdk = { mode: "development", clientId: "c", chainId: "ch" };
    const request = { merchantPayKey: "o", returnUrl: returnUrl("naverpay") };
    client.checkout.startPayment.mockResolvedValueOnce({
      ...start,
      launch: { type: "naverpay", attemptId: "att_1", callbackToken: "tok_1", sdk, request },
    });
    void payments.start("chk_1", { option: CARD, shippingAddress: address });
    await flush();
    expect(env.loadScript).toHaveBeenCalledWith(PG_SCRIPTS.naverpay.src, "Naver");
    expect(globals.naverCreate).toHaveBeenCalledWith(sdk);
    expect(globals.naverOpen).toHaveBeenCalledWith(request);
  });

  it("목 결제 — redirectUrl로 이동한다", async () => {
    const { client, env, payments } = setup();
    client.checkout.startPayment.mockResolvedValueOnce({
      ...start,
      launch: {
        type: "mock",
        attemptId: "att_1",
        callbackToken: "tok_1",
        redirectUrl: "https://shop.example.com/r",
      },
    });
    void payments.start("chk_1", { option: CARD, shippingAddress: address });
    await flush();
    expect(env.navigate).toHaveBeenCalledWith("https://shop.example.com/r");
  });

  it("launch가 없는 이전 서버 응답이나 이 SDK가 모르는 type이면 결제 서비스(payUrl)로 이동한다", async () => {
    for (const launch of [null, { type: "inicis", attemptId: "att_1", callbackToken: "tok_1" }]) {
      const { client, env, payments } = setup();
      client.checkout.startPayment.mockResolvedValueOnce({ ...start, launch });
      void payments.start("chk_1", { option: CARD, shippingAddress: address });
      await flush();
      expect(env.navigate).toHaveBeenCalledWith(PAY_URL);
    }
  });

  it("쿠폰·적립금을 결제 시작 본문에 싣는다", async () => {
    const { client, payments } = setup();
    void payments.start("chk_1", {
      option: CARD,
      shippingAddress: address,
      coupons: [{ code: "WELCOME" }],
      pointAmount: 1000,
    });
    await flush();
    expect(client.checkout.startPayment).toHaveBeenCalledWith(
      "chk_1",
      expect.objectContaining({ coupons: [{ code: "WELCOME" }], pointAmount: 1000 }),
    );
  });

  it("결제 시작 API가 실패하면 ApiError를 그대로 던지고, returnUrl이 없으면 던진다", async () => {
    const { client, payments } = setup();
    client.checkout.startPayment.mockRejectedValueOnce(
      new ApiError(409, "CHECKOUT_EXPIRED", "만료"),
    );
    await expect(
      payments.start("chk_1", { option: CARD, shippingAddress: address }),
    ).rejects.toBeInstanceOf(ApiError);
    const bare = createPayments({ client: client as never, env: setup().env });
    await expect(bare.start("chk_1", { option: CARD, shippingAddress: address })).rejects.toThrow(
      "returnUrl",
    );
  });

  it("결제창 없이 끝난 결제(completed)는 창을 열지 않고 바로 완료다", async () => {
    const { client, env, payments } = setup();
    client.checkout.startPayment.mockResolvedValueOnce({
      ...start,
      status: "completed",
      orderId: "ord_9",
      orderNo: "26092599990000",
      attemptId: null,
      option: null,
      payUrl: null,
      launch: null,
    });
    const result = await payments.start("chk_1", { shippingAddress: address, pointAmount: 33000 });
    expect(result).toEqual({
      status: "COMPLETED",
      paymentId: "pay_1",
      orderId: "ord_9",
      orderNo: "26092599990000",
    });
    expect(env.navigate).not.toHaveBeenCalled();
    expect(env.loadScript).not.toHaveBeenCalled();
  });

  it("prepareWindow는 창을 열지 않는 호환 핸들이고 open·retry는 그 핸들을 받아도 같게 동작한다", async () => {
    const { client, payments, globals } = setup();
    const handle = payments.prepareWindow();
    expect(handle.mode).toBe("redirect");
    void payments.open(start, { window: handle });
    void payments.retry("pay_1", { option: CARD, window: handle });
    await flush();
    expect(client.payments.retry).toHaveBeenCalledWith("pay_1", {
      option: CARD,
      returnUrl: RETURN,
    });
    expect(globals.requestPayment).toHaveBeenCalledTimes(2);
  });
});

describe("readPaymentReturn — PG 복귀 쿼리 해석", () => {
  const read = (url: string) => readPaymentReturn(new URL(url).searchParams);

  it("콜백 토큰이 없으면(옛 결제 서비스 복귀·직접 연 주소) 상태 조회만 한다", () => {
    expect(read(`${RETURN}?sayrenPaymentId=pay_1&sayrenResult=COMPLETED`)).toEqual({
      kind: "status",
      paymentId: "pay_1",
    });
    expect(read(RETURN)).toEqual({ kind: "status", paymentId: null });
  });

  it("PG별 성공 값을 승인 키로 읽는다", () => {
    expect(
      read(
        returnUrl("tosspayments", { sayrenResult: "success", paymentKey: "pk", amount: "33000" }),
      ),
    ).toMatchObject({ kind: "confirm", pgToken: "pk", amount: 33000, callbackToken: "tok_1" });
    expect(read(returnUrl("portone", { paymentId: "o", txId: "tx" }))).toMatchObject({
      kind: "confirm",
      pgToken: "tx",
    });
    expect(read(returnUrl("kakaopay", { sayrenResult: "success", pg_token: "pg" }))).toMatchObject({
      kind: "confirm",
      pgToken: "pg",
    });
    expect(read(returnUrl("naverpay", { resultCode: "Success", paymentId: "np" }))).toMatchObject({
      kind: "confirm",
      pgToken: "np",
    });
  });

  it("PG별 실패·취소를 분류한다", () => {
    expect(
      read(
        returnUrl("tosspayments", {
          sayrenResult: "fail",
          code: "PAY_PROCESS_CANCELED",
          message: "m",
        }),
      ),
    ).toMatchObject({ kind: "failure", category: "USER_CANCELED" });
    expect(
      read(returnUrl("portone", { code: "FAILURE_TYPE_PG", pgCode: "V105", pgMessage: "미설정" })),
    ).toMatchObject({
      kind: "failure",
      category: "DECLINED",
      code: "V105",
    });
    expect(read(returnUrl("kakaopay", { sayrenResult: "cancel" }))).toMatchObject({
      kind: "failure",
      category: "USER_CANCELED",
    });
    expect(read(returnUrl("kakaopay", { sayrenResult: "fail" }))).toMatchObject({
      kind: "failure",
      category: "DECLINED",
    });
    expect(
      read(returnUrl("naverpay", { resultCode: "UserCancel", resultMessage: "취소" })),
    ).toMatchObject({
      kind: "failure",
      category: "USER_CANCELED",
    });
    expect(read(returnUrl("naverpay", { resultCode: "TimeExpired" }))).toMatchObject({
      kind: "failure",
      category: "DECLINED",
    });
  });

  it("값이 모자란 복귀는 아무것도 보고하지 않는다(살아 있는 시도 보호)", () => {
    expect(read(returnUrl("tosspayments", { sayrenResult: "success" })).kind).toBe("status");
    expect(read(returnUrl("tosspayments", { sayrenResult: "fail" })).kind).toBe("status");
    expect(read(returnUrl("kakaopay", { sayrenResult: "success" })).kind).toBe("status");
    expect(read(returnUrl("naverpay")).kind).toBe("status");
  });

  it("scrubReturnUrl은 승인 키·토큰을 지우고 결제 id만 남긴다", () => {
    const cleaned = new URL(
      scrubReturnUrl(
        returnUrl("tosspayments", { sayrenResult: "success", paymentKey: "pk", amount: "1" }),
      ),
    );
    expect(Object.fromEntries(cleaned.searchParams)).toEqual({ sayrenPaymentId: "pay_1" });
  });
});

describe("payments.result — 복귀 화면", () => {
  it("sayrenPaymentId가 없으면 INVALID다", async () => {
    const { payments } = setup();
    expect(await payments.result(`${RETURN}?foo=1`)).toMatchObject({ status: "INVALID" });
  });

  it("PG 성공 복귀 — 승인하고 주소에서 키를 지운 뒤 결제 상태로 결과를 만든다", async () => {
    const current = returnUrl("tosspayments", {
      sayrenResult: "success",
      paymentKey: "pk",
      amount: "33000",
    });
    const { client, env, payments } = setup({ current });
    const result = await payments.result();
    expect(env.replaceUrl).toHaveBeenCalledWith(`${RETURN}?sayrenPaymentId=pay_1`);
    expect(client.payments.confirm).toHaveBeenCalledWith("pay_1", {
      attemptId: "att_1",
      callbackToken: "tok_1",
      pgToken: "pk",
      amount: 33000,
    });
    expect(result).toEqual({
      status: "COMPLETED",
      paymentId: "pay_1",
      orderId: "ord_1",
      orderNo: "26092512345678",
    });
  });

  it("같은 복귀를 두 번 읽어도 승인은 한 번이다(React 이중 effect)", async () => {
    const current = returnUrl("kakaopay", { sayrenResult: "success", pg_token: "pg" });
    const { client, payments } = setup({ current });
    await Promise.all([payments.result(current), payments.result(current)]);
    expect(client.payments.confirm).toHaveBeenCalledTimes(1);
  });

  it("ATTEMPT_CAPTURED면 서버가 확인한 거래 id로 한 번 더 승인한다", async () => {
    const current = returnUrl("portone", { code: "PAY_PROCESS_CANCELED" });
    const { client, payments } = setup({ current });
    client.payments.reportFailure.mockRejectedValueOnce(
      new ApiError(409, "ATTEMPT_CAPTURED", "매입", undefined, undefined, {
        pgTransactionId: "tx_srv",
        amount: 33000,
      }),
    );
    await payments.result();
    expect(client.payments.confirm).toHaveBeenCalledWith("pay_1", {
      attemptId: "att_1",
      callbackToken: "tok_1",
      pgToken: "tx_srv",
      amount: 33000,
    });
  });

  it("승인이 거절·불명이어도 던지지 않고 결제 상태로 결과를 만든다", async () => {
    const current = returnUrl("naverpay", { resultCode: "Success", paymentId: "np" });
    const { client, payments } = setup({ current });
    client.payments.confirm.mockRejectedValueOnce(
      new ApiError(409, "PAYMENT_IN_PROGRESS", "진행 중"),
    );
    client.payments.getStatus.mockResolvedValueOnce(
      status({ status: "processing", result: "PROCESSING", orderId: null }),
    );
    expect(await payments.result()).toEqual({ status: "PROCESSING", paymentId: "pay_1" });
  });

  it("주소를 넘기면 그 주소를 읽고 주소 표시줄은 바꾸지 않는다", async () => {
    const { client, env, payments } = setup();
    await payments.result(`${RETURN}?sayrenPaymentId=pay_2`);
    expect(client.payments.getStatus).toHaveBeenCalledWith("pay_2");
    expect(env.replaceUrl).not.toHaveBeenCalled();
    expect(client.payments.confirm).not.toHaveBeenCalled();
  });
});
