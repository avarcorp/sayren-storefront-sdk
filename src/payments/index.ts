import type { createStorefrontClient } from "../client";
import { ApiError } from "../http";
import type {
  CashReceiptRequest,
  GuestInfo,
  PaymentOption,
  PaymentStart,
  PaymentStatus,
  ShippingAddressInput,
  StartPaymentRequest,
} from "../schemas/checkout";
import {
  type LaunchEnv,
  type LaunchFailure,
  launchable,
  launchPayment,
  type ReturnDecision,
  readPaymentReturn,
  scrubReturnUrl,
} from "./launch";

/**
 * 스토어프론트 결제 — 브라우저 전용(`@sayren/storefront-sdk/payments`).
 *
 * ```ts
 * const payments = createPayments({ client: sdk, returnUrl: `${location.origin}/checkout/return` });
 * // 금액 미리보기 — 고른 쿠폰·적립금 금액만 보내고 결제 금액·결제 필요 여부는 서버가 정한다
 * const pricing = await sdk.checkout.pricing(checkoutId, { coupons: [{ code }], pointAmount });
 * const result = await payments.start(checkoutId, {
 *   option: pricing.paymentRequired ? option : undefined, // 결제가 필요 없으면(적립금 전액) 결제수단을 보내지 않는다
 *   shippingAddress,
 *   coupons: [{ code }],
 *   pointAmount,
 * }); // PG 결제창으로 이동. 결제가 필요 없으면 창 없이 바로 COMPLETED
 * if (result.status === "COMPLETED") location.assign(`/orders/${result.orderId}`);
 *
 * // 복귀 화면(`returnUrl`) — PG 결과로 승인·실패 보고를 끝내고 결과를 돌려준다
 * const outcome = await payments.result();
 * ```
 *
 * **스토어프론트는 정보만 넘긴다.** 상품·옵션·수량, 쿠폰, 사용할 적립금 금액을 보내고 결제 금액과 결제가 필요한지는 서버와 SDK가 판단한다.
 * 금액 미리보기(`checkout.pricing`)의 `paymentRequired`가 false면(적립금이 결제 금액 전체를 덮음) 결제수단 영역을 숨기고 `option` 없이
 * `start`를 부른다. 결제 시작 응답이 `status: "completed"`면 SDK는 결제창을 열지 않고 바로 `COMPLETED`를 돌려준다.
 *
 * 결제창은 SDK가 PG 스크립트(토스페이먼츠·포트원·네이버페이)를 그때 불러 직접 연다. 카카오페이는 서버가 결제 준비를 마친 결제창 주소로 이동한다.
 * PG는 결제를 마치면 `returnUrl`로 돌아오고, 복귀 화면에서 {@link Payments.result}가 승인(또는 실패 보고)을 한 뒤 결제 상태 조회로 결과를 정한다.
 * PG 스크립트를 쓰므로 스토어프론트가 CSP를 쓴다면 PG 도메인을 허용해야 한다(`script-src`·`frame-src`).
 *
 * 결과도 구매자에게 보여 줄 안내 문구도 결제 상태 조회의 `result`·`lastFailure`가 원천이다.
 */

type StorefrontClient = Pick<ReturnType<typeof createStorefrontClient>, "checkout" | "payments">;

/**
 * 결제창을 여는 방식. 결제창은 PG가 띄우므로(PC는 PG가 띄운 창, 모바일은 이동) 이 값은 더 쓰이지 않는다
 * @deprecated 결제 서비스 팝업이 없어졌다. 받기만 하고 무시한다
 */
export type PaymentMode = "auto" | "popup" | "redirect";

/** PC·모바일 판정에 쓰는 기기 정보 */
export interface PaymentDevice {
  userAgent: string;
  /** `matchMedia("(pointer: coarse)")` */
  coarsePointer: boolean;
  viewportWidth: number;
}

/** 결제 결과 */
export type PaymentResult =
  | {
      status: "COMPLETED";
      paymentId: string;
      /** 만들어진 주문 번호 — 주문 완료 화면으로 보낸다 */
      orderId: string;
      /** 숫자 주문번호(14자리) — 구매자에게 보이는 번호다. `formatOrderNo`로 표시한다. 번호를 싣지 않는 서버면 null */
      orderNo: string | null;
    }
  | {
      /** 구매자가 결제창을 닫았다. 같은 결제를 다른 옵션으로 `retry`할 수 있다 */
      status: "CANCELED";
      paymentId: string;
      code: string;
      message: string;
    }
  | {
      /** 카드 거절·결제 오류 등. 같은 결제를 다른 옵션으로 `retry`할 수 있다 */
      status: "FAILED";
      paymentId: string;
      code: string;
      message: string;
      /**
       * 상점의 PG 설정 문제처럼 구매자가 고칠 수 없는 실패다(`lastFailure.optionUnavailable`). 같은 옵션으로 다시 시도해도
       * 실패하므로 그 옵션을 고르지 못하게 하고 다른 결제수단으로 `retry`하게 한다. `message`가 그 안내다
       */
      optionUnavailable?: boolean;
    }
  | {
      /** 결과 확인 중 — `getStatus(paymentId)`로 확정될 때까지 조회한다 */
      status: "PROCESSING";
      paymentId: string;
    }
  | {
      /** 복귀 주소에 결제 정보가 없다(직접 연 주소 등) */
      status: "INVALID";
      message: string;
    };

/** @deprecated 결제 서비스 팝업이 없어졌다. 타입만 남긴다 */
export interface PaymentPopup {
  readonly closed: boolean;
  readonly ref: unknown;
  navigate(url: string): void;
  close(): void;
}

/** @deprecated 결제 서비스 팝업 메시지가 없어졌다. 타입만 남긴다 */
export interface PaymentPostMessage {
  data: unknown;
  origin: string;
  source: unknown;
}

/** 브라우저 의존부 — 테스트는 가짜를 넣는다 */
export interface PaymentsEnv {
  /** 현재 창을 이동시킨다(PG 결제창·결제 서비스) */
  navigate(url: string): void;
  /** 복귀 화면의 현재 주소 — `result()`의 기본값 */
  currentUrl(): string;
  device(): PaymentDevice;
  /** PG 스크립트를 한 번만 주입하고 전역 객체를 돌려준다. 생략하면 브라우저 구현이다 */
  loadScript?(src: string, global: string): Promise<unknown>;
  /** 주소 표시줄만 바꾼다(기록을 남기지 않는다). 복귀 주소의 승인 키·토큰을 지울 때 쓴다. 생략하면 브라우저 구현이다 */
  replaceUrl?(url: string): void;
  /** @deprecated 쓰지 않는다 */
  openPopup?(): PaymentPopup | null;
  /** @deprecated 쓰지 않는다 */
  subscribe?(listener: (event: PaymentPostMessage) => void): () => void;
  /** @deprecated 쓰지 않는다 */
  now?(): number;
  /** @deprecated 쓰지 않는다 */
  setInterval?(handler: () => void, ms: number): unknown;
  /** @deprecated 쓰지 않는다 */
  clearInterval?(handle: unknown): void;
}

/** 좁은 터치 화면은 모바일 결제창이다 */
const DESKTOP_MIN_WIDTH = 820;
const MOBILE_UA = /Android|iPhone|iPad|iPod|IEMobile|Opera Mini|Mobile/i;

/**
 * PC 결제창을 쓸지 모바일 결제창을 쓸지 — `auto` 판정 한 곳(순수 함수). PC면 `popup`, 모바일이면 `redirect`다
 * (이름은 옛 결제 서비스 팝업 판정에서 왔다. 지금은 카카오페이 결제창 주소를 고르는 데 쓴다).
 */
export function resolvePaymentMode(
  mode: PaymentMode | undefined,
  device: PaymentDevice,
): "popup" | "redirect" {
  if (mode === "popup" || mode === "redirect") return mode;
  if (MOBILE_UA.test(device.userAgent)) return "redirect";
  if (
    device.coarsePointer &&
    device.viewportWidth > 0 &&
    device.viewportWidth < DESKTOP_MIN_WIDTH
  ) {
    return "redirect";
  }
  return "popup";
}

/**
 * 결제 상태를 화면 결과로 옮긴다 — 결과의 원천은 언제나 `GET /payments/{id}`다.
 * 모르는 `result` 값은 확인 중으로 다룬다.
 */
export function paymentResultOf(
  status: PaymentStatus,
  options: { popupClosed?: boolean } = {},
): PaymentResult {
  const { paymentId, result, lastFailure } = status;
  if (result === "COMPLETED") {
    return status.orderId
      ? { status: "COMPLETED", paymentId, orderId: status.orderId, orderNo: status.orderNo }
      : { status: "PROCESSING", paymentId };
  }
  if (result === "CANCELED") {
    return {
      status: "CANCELED",
      paymentId,
      code: lastFailure?.code ?? "USER_CANCELED",
      message: lastFailure?.message ?? "결제를 취소했습니다",
    };
  }
  if (result === "FAILED" || result === "EXPIRED") {
    return {
      status: "FAILED",
      paymentId,
      code: lastFailure?.code ?? result,
      message:
        lastFailure?.message ??
        (result === "EXPIRED" ? "결제 요청이 만료됐습니다" : "결제에 실패했습니다"),
      ...(lastFailure?.optionUnavailable ? { optionUnavailable: true } : {}),
    };
  }
  if (result === "PENDING") {
    return options.popupClosed
      ? { status: "CANCELED", paymentId, code: "POPUP_CLOSED", message: "결제창을 닫았습니다" }
      : { status: "PROCESSING", paymentId };
  }
  return { status: "PROCESSING", paymentId };
}

/** 같은 스크립트를 두 번 넣지 않는다 — 주소별 로딩 Promise */
const scriptLoads = new Map<string, Promise<unknown>>();

function browserLoadScript(src: string, global: string): Promise<unknown> {
  const loaded = (window as unknown as Record<string, unknown>)[global];
  if (loaded) return Promise.resolve(loaded);
  const pending = scriptLoads.get(src);
  if (pending) return pending;
  const load = new Promise<unknown>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => {
      const value = (window as unknown as Record<string, unknown>)[global];
      if (value) resolve(value);
      else reject(new Error(`${global}을 찾지 못했습니다`));
    };
    script.onerror = () => reject(new Error(`${src}를 불러오지 못했습니다`));
    document.head.appendChild(script);
  });
  // 실패하면 다음 결제 때 다시 시도한다
  load.catch(() => scriptLoads.delete(src));
  scriptLoads.set(src, load);
  return load;
}

function browserEnv(): PaymentsEnv {
  return {
    navigate: (url) => window.location.assign(url),
    currentUrl: () => window.location.href,
    device: () => ({
      userAgent: typeof navigator === "undefined" ? "" : navigator.userAgent,
      coarsePointer:
        typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches,
      viewportWidth: window.innerWidth,
    }),
    loadScript: browserLoadScript,
    replaceUrl: (url) => window.history.replaceState(window.history.state, "", url),
  };
}

export interface PaymentsOptions {
  client: StorefrontClient;
  /** 결제를 마치면 돌아올 주소(상점 결제 도메인 안). `start`·`retry`에서 바꿀 수 있다 */
  returnUrl?: string;
  env?: PaymentsEnv;
}

export interface StartOptions {
  /**
   * 결제 옵션. 스토어프론트는 고른 상품·쿠폰·적립금 금액만 넘기고 **결제가 필요한지는 서버·SDK가 판단한다**. 금액 미리보기
   * (`checkout.pricing`)의 `paymentRequired`가 false(적립금이 전액을 덮음)면 결제수단을 고르지 않고 생략한다 — 서버가 결제창 없이 주문을
   * 만들고 `start`는 창을 열지 않고 `COMPLETED`를 돌려준다. 결제가 필요한데 생략하면 서버가 400 `VALIDATION_FAILED`로 거절한다
   */
  option?: PaymentOption;
  /** 배송지 — 주문서의 `requiresShipping`이 false(배송이 필요 없는 주문)면 생략한다 */
  shippingAddress?: ShippingAddressInput;
  guest?: GuestInfo;
  /** 주문 조회 비밀번호 — 주문서의 `orderPasswordRequired`가 true(셀러가 만든 비회원 주문의 결제 요청)일 때 보낸다 */
  orderPassword?: string;
  /** 현금영수증 신청 — 계좌이체·가상계좌 옵션에서만 보낸다 */
  cashReceipt?: CashReceiptRequest;
  /** 적용할 쿠폰 — 결제 시작이 예약하고 할인한 금액으로 결제한다 */
  coupons?: StartPaymentRequest["coupons"];
  /** 쓸 적립금(회원만) — 결제 금액 전체를 덮으면 결제창 없이 바로 완료된다 */
  pointAmount?: number;
  returnUrl?: string;
  /** @deprecated 받기만 하고 무시한다 */
  mode?: PaymentMode;
  /** @deprecated 받기만 하고 무시한다 */
  window?: PreparedPaymentWindow;
}

export interface RetryOptions {
  option: PaymentOption;
  /** 생략하면 결제 시작 때의 복귀 주소를 쓴다 */
  returnUrl?: string;
  /** 현금영수증 신청을 바꾼다. 생략하면 결제 시작 때의 신청을 그대로 둔다 */
  cashReceipt?: CashReceiptRequest;
  /** @deprecated 받기만 하고 무시한다 */
  mode?: PaymentMode;
  /** @deprecated 받기만 하고 무시한다 */
  window?: PreparedPaymentWindow;
}

/** {@link Payments.prepareWindow}가 돌려준 핸들임을 나타내는 표식 */
export const PREPARED_WINDOW: unique symbol = Symbol("sayren.payments.preparedWindow");

/**
 * 클릭 시점에 미리 연 결제창 핸들.
 * @deprecated 결제창은 PG가 띄운다. {@link Payments.prepareWindow}는 창을 열지 않고 이 핸들만 돌려준다
 */
export interface PreparedPaymentWindow {
  readonly mode: "popup" | "redirect";
  close(): void;
  readonly [PREPARED_WINDOW]: object;
}

export interface Payments {
  /**
   * 결제 시작 — 결제 세션을 만들고 PG 결제창을 연다. 결제창이 뜨면 페이지가 PG로 떠나거나 PG 창에서 결제하므로
   * **끝나지 않는 Promise**를 돌려준다(결과는 복귀 화면의 {@link Payments.result}가 읽는다). 결제창을 열지 못했거나
   * PC 결제창을 닫았으면 실패를 보고하고 결과(`FAILED`·`CANCELED`)를 돌려준다. 결제가 필요 없으면 바로 `COMPLETED`다.
   * 결제 시작 API가 실패하면 `ApiError`를 그대로 던진다.
   */
  start(checkoutId: string, options: StartOptions): Promise<PaymentResult>;
  /** 같은 결제를 다른 결제 옵션으로 다시 시도한다. 동작은 `start`와 같다 */
  retry(paymentId: string, options: RetryOptions): Promise<PaymentResult>;
  /**
   * 이미 받은 결제 시작 값으로 결제창만 연다 — 결제 시작을 서버 함수로 하는 SSR 앱용(구매자 토큰을 서버에 둔다).
   * 결제 시작 값이 `status: "completed"`면 창을 열지 않고 바로 `COMPLETED`를 돌려준다.
   */
  open(
    start: PaymentStart,
    options?: { mode?: PaymentMode; window?: PreparedPaymentWindow },
  ): Promise<PaymentResult>;
  /** @deprecated 창을 열지 않는다. 옛 코드가 깨지지 않게 핸들만 돌려준다 */
  prepareWindow(options?: { mode?: PaymentMode }): PreparedPaymentWindow;
  /**
   * 복귀 화면 — PG가 붙여 준 결과로 결제 승인(또는 실패 보고)을 끝내고 결제 상태 조회로 결과를 만든다.
   * 주소를 넘기지 않으면 현재 주소를 읽고, 읽은 뒤 주소 표시줄에서 승인 키·토큰을 지운다(`sayrenPaymentId`는 남는다).
   * 같은 복귀를 두 번 불러도 승인은 한 번이다(서버 멱등). 결과가 `PROCESSING`이면 `getStatus`로 확정될 때까지 조회한다.
   */
  result(url?: string): Promise<PaymentResult>;
  /** 결제 상태 조회 — 결과가 `PROCESSING`이면 확정될 때까지 조회한다 */
  getStatus(paymentId: string): Promise<PaymentStatus>;
}

/** 서버가 PG에서 매입을 확인했다는 응답이면 그 거래 id·금액 — 그 값으로 승인한다(브라우저가 가진 값은 쓰지 않는다) */
function capturedOf(error: unknown): { pgToken: string; amount?: number } | null {
  if (!(error instanceof ApiError) || error.code !== "ATTEMPT_CAPTURED") return null;
  const details = (error.details ?? {}) as Record<string, unknown>;
  if (typeof details.pgTransactionId !== "string") return null;
  return {
    pgToken: details.pgTransactionId,
    ...(typeof details.amount === "number" ? { amount: details.amount } : {}),
  };
}

export function createPayments(options: PaymentsOptions): Payments {
  const { client } = options;
  const env = options.env ?? browserEnv();
  const defaults = options.env ? browserEnvSafe() : null;
  /** 같은 복귀의 승인·보고는 한 번만 보낸다(React 개발 모드의 이중 effect 등) */
  const settled = new Map<string, Promise<void>>();
  const brand: object = {};

  /** 브라우저가 아닌 곳(SSR·테스트)에서 env를 넘겼을 때 빠진 메서드의 기본값 */
  function browserEnvSafe(): Pick<PaymentsEnv, "loadScript" | "replaceUrl"> | null {
    return typeof window === "undefined" ? null : browserEnv();
  }

  const launchEnv: LaunchEnv = {
    loadScript: (src, global) => {
      const load = env.loadScript ?? defaults?.loadScript;
      return load
        ? load(src, global)
        : Promise.reject(new Error("스크립트를 불러올 수 없는 환경입니다"));
    },
    navigate: (url) => env.navigate(url),
    desktop: () => resolvePaymentMode("auto", env.device()) === "popup",
  };

  async function statusResult(paymentId: string): Promise<PaymentResult> {
    try {
      return paymentResultOf(await client.payments.getStatus(paymentId));
    } catch {
      return { status: "PROCESSING", paymentId };
    }
  }

  async function confirm(
    paymentId: string,
    body: { attemptId: string; callbackToken: string; pgToken: string; amount?: number },
    retryCaptured = true,
  ): Promise<void> {
    try {
      await client.payments.confirm(paymentId, body);
    } catch (error) {
      const captured = retryCaptured ? capturedOf(error) : null;
      // 거절·결과 불명·지난 시도 등은 결제 상태가 알려 준다 — 여기서는 할 일이 없다
      if (captured) await confirm(paymentId, { ...body, ...captured }, false);
    }
  }

  async function reportFailure(
    paymentId: string,
    body: {
      attemptId: string;
      callbackToken: string;
      category: "PREPARE_FAILURE" | "DECLINED" | "USER_CANCELED";
      code: string;
      message: string;
    },
  ): Promise<void> {
    try {
      await client.payments.reportFailure(paymentId, {
        ...body,
        code: body.code.slice(0, 100),
        message: body.message.slice(0, 500),
      });
    } catch (error) {
      // 실패 보고를 받고 보니 이미 매입된 시도였다 — 서버가 확인한 거래 id로 승인한다
      const captured = capturedOf(error);
      if (captured) {
        await confirm(
          paymentId,
          { attemptId: body.attemptId, callbackToken: body.callbackToken, ...captured },
          false,
        );
      }
    }
  }

  function settle(decision: Exclude<ReturnDecision, { kind: "status" }>): Promise<void> {
    const key = `${decision.paymentId}:${decision.attemptId}:${decision.kind}`;
    const existing = settled.get(key);
    if (existing) return existing;
    const { paymentId, attemptId, callbackToken } = decision;
    const run =
      decision.kind === "confirm"
        ? confirm(paymentId, {
            attemptId,
            callbackToken,
            pgToken: decision.pgToken,
            ...(decision.amount !== undefined ? { amount: decision.amount } : {}),
          })
        : reportFailure(paymentId, {
            attemptId,
            callbackToken,
            category: decision.category,
            code: decision.code,
            message: decision.message,
          });
    settled.set(key, run);
    return run;
  }

  /** 결제창을 열지 않는 결제 시작 응답의 결과 */
  async function settleWithoutWindow(start: PaymentStart): Promise<PaymentResult> {
    if (start.status === "completed" && start.orderId) {
      return {
        status: "COMPLETED",
        paymentId: start.paymentId,
        orderId: start.orderId,
        orderNo: start.orderNo,
      };
    }
    return statusResult(start.paymentId);
  }

  async function openLaunch(start: PaymentStart): Promise<PaymentResult> {
    const launch = start.launch;
    if (!launch) return settleWithoutWindow(start);
    let failure: LaunchFailure | null;
    try {
      failure = await launchPayment(launch, launchEnv);
    } catch (error) {
      failure = {
        category: "PREPARE_FAILURE",
        code: "LAUNCH_FAILED",
        message: error instanceof Error ? error.message : "결제창을 열지 못했습니다",
      };
    }
    if (!failure) {
      // 페이지가 PG로 떠난다 — 결과는 복귀 화면의 result()가 읽는다
      return new Promise<PaymentResult>(() => {});
    }
    await reportFailure(start.paymentId, {
      attemptId: launch.attemptId,
      callbackToken: launch.callbackToken,
      ...failure,
    });
    return statusResult(start.paymentId);
  }

  function open(start: PaymentStart): Promise<PaymentResult> {
    if (start.status !== "pending") return settleWithoutWindow(start);
    if (start.launch && launchable(start.launch)) return openLaunch(start);
    // 이 SDK가 모르는 결제창이거나 `launch`를 주지 않는 이전 서버 — 결제 서비스로 이동한다
    if (!start.payUrl) return settleWithoutWindow(start);
    env.navigate(start.payUrl);
    return new Promise<PaymentResult>(() => {});
  }

  return {
    prepareWindow: () => ({ mode: "redirect", close: () => {}, [PREPARED_WINDOW]: brand }),
    open: (start) => open(start),

    async start(checkoutId, startOptions) {
      const returnUrl = startOptions.returnUrl ?? options.returnUrl;
      if (!returnUrl) {
        throw new Error("returnUrl이 필요합니다 — createPayments 또는 start에 넘겨 주십시오");
      }
      const start = await client.checkout.startPayment(checkoutId, {
        option: startOptions.option,
        shippingAddress: startOptions.shippingAddress,
        guest: startOptions.guest,
        ...(startOptions.orderPassword ? { orderPassword: startOptions.orderPassword } : {}),
        ...(startOptions.cashReceipt ? { cashReceipt: startOptions.cashReceipt } : {}),
        ...(startOptions.coupons ? { coupons: startOptions.coupons } : {}),
        ...(startOptions.pointAmount ? { pointAmount: startOptions.pointAmount } : {}),
        returnUrl,
      });
      return open(start);
    },

    async retry(paymentId, retryOptions) {
      const returnUrl = retryOptions.returnUrl ?? options.returnUrl;
      const start = await client.payments.retry(paymentId, {
        option: retryOptions.option,
        returnUrl,
        ...(retryOptions.cashReceipt ? { cashReceipt: retryOptions.cashReceipt } : {}),
      });
      return open(start);
    },

    getStatus: (paymentId) => client.payments.getStatus(paymentId),

    async result(url) {
      const current = url ?? env.currentUrl();
      let decision: ReturnDecision;
      try {
        decision = readPaymentReturn(new URL(current).searchParams);
      } catch {
        return { status: "INVALID", message: "결제 정보가 없는 주소입니다" };
      }
      const paymentId = decision.paymentId;
      if (!paymentId) return { status: "INVALID", message: "결제 정보가 없는 주소입니다" };
      if (decision.kind !== "status") {
        // 승인 키·토큰이 주소에 남지 않게 먼저 지운다(분석 스크립트·공유 링크) — 현재 주소를 읽었을 때만
        if (url === undefined) {
          try {
            (env.replaceUrl ?? defaults?.replaceUrl)?.(scrubReturnUrl(current));
          } catch {
            // 주소를 바꾸지 못해도 결제 결과는 같다
          }
        }
        await settle(decision);
      }
      return statusResult(paymentId);
    },
  };
}
