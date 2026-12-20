import type { PaymentFailureCategory, PaymentLaunch } from "../schemas/checkout";

/**
 * PG 결제창 호출 — 결제 시작 응답의 `launch`를 PG 스크립트에 그대로 넘긴다(브라우저 전용).
 *
 * PG 스크립트는 npm 의존성이 아니라 **PG CDN 주소를 그때 주입**한다. 셀러 번들에는 이 파일의 호출 코드만 들어가고,
 * 구매자가 결제 버튼을 누른 뒤 고른 PG의 스크립트 하나만 받는다. 서버가 PG 규격에 맞춘 값을 그대로 전달한다.
 *
 * 결제창이 뜨면 페이지는 PG로 떠나고(또는 PG가 띄운 창 안에서 결제한다) 결과는 복귀 주소(`returnUrl`)의 쿼리로 온다.
 * 결제창을 열지 못했으면 실패 분류를 돌려주고 호출부가 실패 보고를 한다.
 */

/** PG 스크립트 주소와 전역 이름 — 공식 문서가 지정한 주소만 쓴다(내려받아 두면 PG 수정이 반영되지 않는다) */
export const PG_SCRIPTS = {
  /** https://docs.tosspayments.com/sdk/v2/js */
  tosspayments: { src: "https://js.tosspayments.com/v2/standard", global: "TossPayments" },
  /** https://developers.portone.io/sdk/ko/v2-sdk/readme */
  portone: { src: "https://cdn.portone.io/v2/browser-sdk.js", global: "PortOne" },
  /** https://docs.pay.naver.com/docs/onetime-payment/payment/payment-auth-window */
  naverpay: { src: "https://nsp.pay.naver.com/sdk/js/naverpay.min.js", global: "Naver" },
} as const;

/** 결제창을 열지 못했다 — 실패 보고의 분류 */
export interface LaunchFailure {
  category: Exclude<PaymentFailureCategory, "DECLINED">;
  code: string;
  message: string;
}

/** 브라우저 의존부 — 테스트는 가짜를 넣는다 */
export interface LaunchEnv {
  /** 스크립트를 한 번만 주입하고 전역 객체를 돌려준다 */
  loadScript(src: string, global: string): Promise<unknown>;
  /** 현재 창을 이동시킨다 */
  navigate(url: string): void;
  /** PC 결제창을 쓸 기기인가 — 카카오페이 결제창 주소(PC·모바일)를 고른다 */
  desktop(): boolean;
}

interface TossPaymentsGlobal {
  (
    clientKey: string,
  ): {
    payment(options: { customerKey: string }): {
      requestPayment(request: Record<string, unknown>): Promise<unknown>;
    };
  };
  ANONYMOUS: string;
}

interface PortOneGlobal {
  requestPayment(
    request: Record<string, unknown>,
  ): Promise<{ code?: string; message?: string } | undefined>;
}

interface NaverGlobal {
  Pay: {
    create(options: Record<string, unknown>): { open(request: Record<string, unknown>): void };
  };
}

/** 토스페이먼츠에서 "구매자가 결제창을 닫음"을 뜻하는 코드 — 예외로 던져 온다 */
const TOSS_CANCEL_CODES: ReadonlySet<string> = new Set(["USER_CANCEL", "PAY_PROCESS_CANCELED"]);
/** 포트원 V2의 구매자 취소 — code·pgCode 양쪽에서 찾는다. 판정이 안 되면 거절로 본다 */
export const PORTONE_CANCEL_CODES: ReadonlySet<string> = new Set([
  "PAY_PROCESS_CANCELED",
  "USER_CANCEL",
  "CANCELED_BY_USER",
  "FAILURE_TYPE_USER_CANCEL",
]);
/** 네이버페이 결제창의 구매자 취소 `resultCode` */
const NAVERPAY_CANCEL_CODES: ReadonlySet<string> = new Set(["UserCancel"]);

function errorCode(error: unknown, fallback: string): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && code ? code : fallback;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

/** 이 SDK가 띄울 수 있는 결제창인가 — 모르는 `type`이면 호출부가 결제 서비스(`payUrl`)로 연다 */
export function launchable(launch: PaymentLaunch): boolean {
  return ["tosspayments", "portone", "kakaopay", "naverpay", "paypal", "mock"].includes(
    launch.type,
  );
}

const scriptFailure = (pg: string): LaunchFailure => ({
  category: "PREPARE_FAILURE",
  code: "PG_SCRIPT_UNAVAILABLE",
  message: `${pg} 결제 스크립트를 불러오지 못했습니다`,
});

/**
 * 결제창을 연다. 열었으면 null(페이지가 PG로 떠나거나 PG 창에서 결제한다), 열지 못했으면 실패 분류를 돌려준다.
 * 결제창이 뜬 뒤의 거절·취소는 복귀 주소로 오므로 여기서 다루지 않는다. 예외는 토스(PC 결제창을 닫으면 예외로 온다)와
 * 포트원(리다이렉트 전에 `code`로 돌려주는 설정 오류)이다.
 */
export async function launchPayment(
  launch: PaymentLaunch,
  env: LaunchEnv,
): Promise<LaunchFailure | null> {
  const value = launch as Record<string, unknown>;
  switch (launch.type) {
    case "mock": {
      env.navigate(String(value.redirectUrl));
      return null;
    }
    case "kakaopay":
    case "paypal": {
      // 카카오페이·PayPal은 서버가 결제 준비(카카오페이 ready, PayPal 주문 생성)를 마치고 결제창 주소를 준다 — 스크립트 없이 이동한다
      const urls = record(value.redirectUrl);
      const url = env.desktop() ? (urls.pc ?? urls.mobile) : (urls.mobile ?? urls.pc);
      if (typeof url !== "string" || !url) {
        const kakao = value.type === "kakaopay";
        return {
          category: "PREPARE_FAILURE",
          code: kakao ? "KAKAOPAY_URL_MISSING" : "PAYPAL_URL_MISSING",
          message: kakao ? "카카오페이 결제창 주소가 없습니다" : "PayPal 결제창 주소가 없습니다",
        };
      }
      env.navigate(url);
      return null;
    }
    case "tosspayments": {
      let toss: TossPaymentsGlobal;
      try {
        toss = (await env.loadScript(
          PG_SCRIPTS.tosspayments.src,
          PG_SCRIPTS.tosspayments.global,
        )) as TossPaymentsGlobal;
      } catch {
        return scriptFailure("토스페이먼츠");
      }
      try {
        await toss(String(value.clientKey))
          .payment({ customerKey: toss.ANONYMOUS })
          .requestPayment(record(value.request));
        return null;
      } catch (error) {
        const code = errorCode(error, "TOSS_REQUEST_FAILED");
        // PC 결제창을 닫으면 예외로 온다 — 구매자 취소다. 그 밖은 결제창을 열지 못한 것이다
        return TOSS_CANCEL_CODES.has(code)
          ? { category: "USER_CANCELED", code, message: errorMessage(error, "결제를 취소했습니다") }
          : {
              category: "PREPARE_FAILURE",
              code,
              message: errorMessage(error, "결제창을 열지 못했습니다"),
            };
      }
    }
    case "portone": {
      let portone: PortOneGlobal;
      try {
        portone = (await env.loadScript(
          PG_SCRIPTS.portone.src,
          PG_SCRIPTS.portone.global,
        )) as PortOneGlobal;
      } catch {
        return scriptFailure("포트원");
      }
      try {
        // `forceRedirect: true`라 결제 결과는 복귀 주소로 온다. 응답이 오면 리다이렉트 전에 끝난 경우다
        const response = await portone.requestPayment(record(value.request));
        if (response?.code) {
          return PORTONE_CANCEL_CODES.has(response.code)
            ? {
                category: "USER_CANCELED",
                code: response.code,
                message: response.message ?? "결제를 취소했습니다",
              }
            : {
                category: "PREPARE_FAILURE",
                code: response.code,
                message: response.message ?? "결제창을 열지 못했습니다",
              };
        }
        return null;
      } catch (error) {
        return {
          category: "PREPARE_FAILURE",
          code: errorCode(error, "PORTONE_REQUEST_FAILED"),
          message: errorMessage(error, "결제창을 열지 못했습니다"),
        };
      }
    }
    case "naverpay": {
      let naver: NaverGlobal;
      try {
        naver = (await env.loadScript(
          PG_SCRIPTS.naverpay.src,
          PG_SCRIPTS.naverpay.global,
        )) as NaverGlobal;
      } catch {
        return scriptFailure("네이버페이");
      }
      try {
        // 페이지 이동 방식(`openType: page`) — 결과는 복귀 주소의 `resultCode`·`paymentId`로 온다
        naver.Pay.create(record(value.sdk)).open(record(value.request));
        return null;
      } catch (error) {
        return {
          category: "PREPARE_FAILURE",
          code: errorCode(error, "NAVERPAY_OPEN_FAILED"),
          message: errorMessage(error, "결제창을 열지 못했습니다"),
        };
      }
    }
    default:
      return {
        category: "PREPARE_FAILURE",
        code: "UNSUPPORTED_LAUNCH",
        message: "지원하지 않는 결제창입니다",
      };
  }
}

/**
 * 복귀 주소 해석 결과.
 * - `confirm`: PG가 승인 키를 들고 돌아왔다 → 승인
 * - `failure`: PG가 실패·취소로 돌아왔다 → 실패 보고
 * - `status`: 판정할 것이 없다(토큰 없음·값 부족·옛 결제 서비스 복귀) — **아무것도 보고하지 않고** 상태 조회로 결과를 정한다
 */
export type ReturnDecision =
  | {
      kind: "confirm";
      paymentId: string;
      attemptId: string;
      callbackToken: string;
      pgToken: string;
      amount?: number;
    }
  | {
      kind: "failure";
      paymentId: string;
      attemptId: string;
      callbackToken: string;
      category: PaymentFailureCategory;
      code: string;
      message: string;
    }
  | { kind: "status"; paymentId: string | null };

/**
 * PG 복귀 쿼리 → 할 일. 순수 함수다.
 *
 * sayren 쿼리(`sayrenPaymentId`·`sayrenAttemptId`·`sayrenPg`·`sayrenResult`·`sayrenToken`)는 api가 복귀 주소에 붙인 값이고
 * 나머지는 PG가 덧붙인 값이다.
 * - 토스페이먼츠: 성공 `paymentKey·orderId·amount`, 실패 `code·message`(성공·실패 주소가 따로라 `sayrenResult`로 가른다)
 * - 포트원 V2(`forceRedirect`): `paymentId·txId`, 실패 `code·message·pgCode·pgMessage`
 * - 카카오페이: 성공 `pg_token`. 취소·실패 주소는 `sayrenResult`(`cancel`·`fail`)로만 가른다
 * - 네이버페이: `resultCode`(`Success`면 `paymentId`), 실패 `resultMessage`
 * - 목 결제: api가 만든 주소가 위 형식을 흉내 낸다
 *
 * **콜백 토큰(`sayrenToken`)이 없으면 아무것도 보고하지 않는다** — 결제 id·시도 id만 아는 쪽이 주소 하나로 남의 시도를 닫지 못하게 한다.
 * 결제 서비스(`payUrl`)를 거쳐 돌아온 옛 흐름도 토큰이 없어 상태 조회만 한다.
 */
export function readPaymentReturn(params: URLSearchParams): ReturnDecision {
  const get = (key: string) => params.get(key) ?? undefined;
  const paymentId = get("sayrenPaymentId") ?? null;
  const callbackToken = get("sayrenToken");
  const attemptId = get("sayrenAttemptId");
  if (!paymentId || !callbackToken || !attemptId) return { kind: "status", paymentId };
  const base = { paymentId, attemptId, callbackToken };
  const result = get("sayrenResult");
  const failure = (
    category: PaymentFailureCategory,
    code: string,
    message: string,
  ): ReturnDecision => ({
    kind: "failure",
    ...base,
    category,
    code: code.slice(0, 100),
    message: message.slice(0, 500),
  });

  switch (get("sayrenPg")) {
    case "portone": {
      const code = get("code");
      if (code) {
        const pgCode = get("pgCode");
        const canceled =
          PORTONE_CANCEL_CODES.has(code) ||
          (pgCode !== undefined && PORTONE_CANCEL_CODES.has(pgCode));
        return failure(
          canceled ? "USER_CANCELED" : "DECLINED",
          pgCode ?? code,
          get("pgMessage") ?? get("message") ?? "결제에 실패했습니다",
        );
      }
      const txId = get("txId");
      return txId ? { kind: "confirm", ...base, pgToken: txId } : { kind: "status", paymentId };
    }
    case "kakaopay": {
      if (result === "cancel")
        return failure("USER_CANCELED", "USER_CANCEL", "결제를 취소했습니다");
      if (result === "fail") return failure("DECLINED", "KAKAOPAY_FAIL", "결제에 실패했습니다");
      const token = get("pg_token");
      return result === "success" && token
        ? { kind: "confirm", ...base, pgToken: token }
        : { kind: "status", paymentId };
    }
    case "naverpay": {
      const code = get("resultCode");
      if (!code) return { kind: "status", paymentId };
      if (code !== "Success") {
        return failure(
          NAVERPAY_CANCEL_CODES.has(code) ? "USER_CANCELED" : "DECLINED",
          code,
          get("resultMessage") ?? "결제에 실패했습니다",
        );
      }
      const naverPaymentId = get("paymentId");
      return naverPaymentId
        ? { kind: "confirm", ...base, pgToken: naverPaymentId }
        : { kind: "status", paymentId };
    }
    case "tosspayments": {
      // 결과 구분이 없거나(북마크·잘린 주소) 실패인데 코드가 없으면 PG가 보낸 복귀가 아니다
      if (result === "fail") {
        const code = get("code");
        if (!code) return { kind: "status", paymentId };
        return failure(
          TOSS_CANCEL_CODES.has(code) ? "USER_CANCELED" : "DECLINED",
          code,
          get("message") ?? "결제에 실패했습니다",
        );
      }
      const paymentKey = get("paymentKey");
      const amount = Number(get("amount"));
      if (result !== "success" || !paymentKey || !Number.isFinite(amount))
        return { kind: "status", paymentId };
      return { kind: "confirm", ...base, pgToken: paymentKey, amount };
    }
    default:
      return { kind: "status", paymentId };
  }
}

/**
 * 복귀 주소에서 지울 쿼리 — PG 승인 키·콜백 토큰이 주소에 남으면 페이지의 분석 스크립트가 수집할 수 있다.
 * `sayrenPaymentId`는 남긴다(새로 고침하면 상태 조회로 결과를 다시 보여 준다)
 */
export const RETURN_SECRET_PARAMS = [
  "sayrenToken",
  "sayrenAttemptId",
  "sayrenPg",
  "sayrenResult",
  "paymentKey",
  "orderId",
  "amount",
  "paymentId",
  "txId",
  "code",
  "message",
  "pgCode",
  "pgMessage",
  "pg_token",
  "resultCode",
  "resultMessage",
  "reserveId",
] as const;

/** 복귀 주소에서 승인 키·토큰을 지운 주소 */
export function scrubReturnUrl(url: string): string {
  const target = new URL(url);
  for (const key of RETURN_SECRET_PARAMS) target.searchParams.delete(key);
  return target.toString();
}
