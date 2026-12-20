import * as z from "zod";

/**
 * 통화표와 금액 변환. 숫자만 다룬다 — 사람이 읽는 문자열(「1,000원」·「$10.99」)은 각 앱의 `formatMoney`가 만든다.
 *
 * 모든 금액은 통화의 **최소 단위 정수**다(KRW 1원, USD 1센트, JPY 1엔). 주 단위(10.99달러)는 표시·입력·PG 요청 형식에만 쓴다.
 * 이 파일은 store-sdk `schemas/currency.ts`의 사본이다(storefront-sdk는 store-sdk에 의존하지 않는다). api 유닛 테스트가 두 표가 같은지 고정한다.
 * 원본을 고치고 이 파일을 같이 고친다.
 */

export interface CurrencySpec {
  /** ISO 4217 코드 */
  code: string;
  /** 소수 자릿수(ISO 4217) — 주 단위 1 = 최소 단위 10^digits */
  digits: number;
  /** 판매가 단위(최소 단위). 판매가는 이 값의 배수이고 최소값도 이 값이다. 추가금에는 적용하지 않는다 */
  saleUnit: number;
  /** 통화표 최소 결제액(최소 단위). 실제 하한은 PG 하한과의 큰 값이다(`minPaymentOf`) */
  minPayment: number;
  /** 주문 최대 금액(최소 단위). int4와 PG 상한 중 작은 쪽 */
  maxOrderAmount: number;
}

const INT4_MAX = 2_147_483_647;
/** Stripe 카드 외 결제 상한이 8자리(999,999.99)라 2자리 통화는 이 값이 int4보다 먼저 걸린다 */
const PG_8_DIGIT_MAX = 99_999_999;

/**
 * 1차 판매 통화 16종(설계 Q6). 판매가 단위는 KRW 10원(현행 규칙), JPY 1엔, 2자리 통화 1센트, TWD 100(= 1달러, PayPal이 TWD를 정수로만 받는다).
 * 최소 결제액은 KRW가 현행 100원이고, 그 밖은 Stripe 최소 청구액(https://docs.stripe.com/currencies#minimum-and-maximum-charge-amounts)을 따른다.
 * Stripe 표에 없는 CNY·TWD·PHP는 USD 0.50 근처의 근사값이다(PG 하한은 어댑터 선언이 따로 더한다).
 */
export const CURRENCIES = {
  KRW: { code: "KRW", digits: 0, saleUnit: 10, minPayment: 100, maxOrderAmount: INT4_MAX },
  USD: { code: "USD", digits: 2, saleUnit: 1, minPayment: 50, maxOrderAmount: PG_8_DIGIT_MAX },
  EUR: { code: "EUR", digits: 2, saleUnit: 1, minPayment: 50, maxOrderAmount: PG_8_DIGIT_MAX },
  JPY: { code: "JPY", digits: 0, saleUnit: 1, minPayment: 50, maxOrderAmount: PG_8_DIGIT_MAX },
  GBP: { code: "GBP", digits: 2, saleUnit: 1, minPayment: 30, maxOrderAmount: PG_8_DIGIT_MAX },
  CNY: { code: "CNY", digits: 2, saleUnit: 1, minPayment: 400, maxOrderAmount: PG_8_DIGIT_MAX },
  HKD: { code: "HKD", digits: 2, saleUnit: 1, minPayment: 400, maxOrderAmount: PG_8_DIGIT_MAX },
  TWD: { code: "TWD", digits: 2, saleUnit: 100, minPayment: 2_000, maxOrderAmount: PG_8_DIGIT_MAX },
  SGD: { code: "SGD", digits: 2, saleUnit: 1, minPayment: 50, maxOrderAmount: PG_8_DIGIT_MAX },
  AUD: { code: "AUD", digits: 2, saleUnit: 1, minPayment: 50, maxOrderAmount: PG_8_DIGIT_MAX },
  CAD: { code: "CAD", digits: 2, saleUnit: 1, minPayment: 50, maxOrderAmount: PG_8_DIGIT_MAX },
  THB: { code: "THB", digits: 2, saleUnit: 1, minPayment: 1_000, maxOrderAmount: PG_8_DIGIT_MAX },
  MYR: { code: "MYR", digits: 2, saleUnit: 1, minPayment: 200, maxOrderAmount: PG_8_DIGIT_MAX },
  PHP: { code: "PHP", digits: 2, saleUnit: 1, minPayment: 3_000, maxOrderAmount: PG_8_DIGIT_MAX },
  NZD: { code: "NZD", digits: 2, saleUnit: 1, minPayment: 50, maxOrderAmount: PG_8_DIGIT_MAX },
  CHF: { code: "CHF", digits: 2, saleUnit: 1, minPayment: 50, maxOrderAmount: PG_8_DIGIT_MAX },
} as const satisfies Record<string, CurrencySpec>;

export type CurrencyCode = keyof typeof CURRENCIES;

export const CURRENCY_CODES = Object.keys(CURRENCIES) as [CurrencyCode, ...CurrencyCode[]];

/** 기본 통화 — 1차는 KRW 고정(설계 Q9). 기본 권역의 통화이고 지금의 금액 컬럼이 이 통화 값이다 */
export const BASE_CURRENCY = "KRW" satisfies CurrencyCode;

export const currencyCodeSchema = z
  .enum(CURRENCY_CODES)
  .describe("통화(ISO 4217). 금액 필드는 이 통화의 최소 단위 정수다");

export function isCurrencyCode(value: string): value is CurrencyCode {
  return Object.hasOwn(CURRENCIES, value);
}

/** 통화표 항목. 모르는 통화면 RangeError — 판매 통화가 아닌 값이 계산까지 오면 원천의 검증 누락이다 */
export function currencySpecOf(code: string): CurrencySpec {
  if (!isCurrencyCode(code)) throw new RangeError(`unsupported currency: ${code}`);
  return CURRENCIES[code];
}

function scaleOf(spec: CurrencySpec): number {
  return 10 ** spec.digits;
}

/** 주 단위 → 최소 단위(반올림). 입력·화면 값 변환용이고 PG 응답 해석은 `fromDecimalString`이다 */
export function toMinor(major: number, currency: string): number {
  return Math.round(major * scaleOf(currencySpecOf(currency)));
}

/** 최소 단위 → 주 단위(표시용 숫자) */
export function minorToMajor(minor: number, currency: string): number {
  return minor / scaleOf(currencySpecOf(currency));
}

/** 최소 단위 → PG 요청 형식 십진 문자열(`1099` USD → `"10.99"`, `1000` KRW → `"1000"`). 정수 연산만 쓴다 */
export function toDecimalString(minor: number, currency: string): string {
  if (!Number.isSafeInteger(minor)) throw new RangeError(`amount must be an integer: ${minor}`);
  const { digits } = currencySpecOf(currency);
  const sign = minor < 0 ? "-" : "";
  const abs = String(Math.abs(minor));
  if (digits === 0) return `${sign}${abs}`;
  const padded = abs.padStart(digits + 1, "0");
  return `${sign}${padded.slice(0, -digits)}.${padded.slice(-digits)}`;
}

/**
 * PG 응답의 십진 문자열 → 최소 단위 정수. 통화 자릿수보다 긴 소수는 끝이 0일 때만 받는다(`"10.990"` → 1099, `"10.999"`는 RangeError).
 * 형식이 틀리면 RangeError다 — 금액을 추정하지 않는다.
 */
export function fromDecimalString(value: string, currency: string): number {
  const { digits } = currencySpecOf(currency);
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match) throw new RangeError(`invalid decimal amount: ${value}`);
  const [, sign, whole, fraction = ""] = match;
  const extra = fraction.slice(digits);
  if (/[^0]/.test(extra))
    throw new RangeError(`too many fraction digits for ${currency}: ${value}`);
  const minor = Number(`${whole}${fraction.slice(0, digits).padEnd(digits, "0")}`);
  if (!Number.isSafeInteger(minor)) throw new RangeError(`amount out of range: ${value}`);
  return sign === "-" && minor !== 0 ? -minor : minor;
}

/** 판매가 단위로 내림 — 할인·정률 쿠폰 계산의 단위 맞춤(KRW 10원 내림은 현행 규칙 그대로) */
export function floorToSaleUnit(amount: number, currency: string): number {
  const { saleUnit } = currencySpecOf(currency);
  return Math.floor(amount / saleUnit) * saleUnit;
}

/**
 * 판매가 규칙(0 또는 판매가 단위의 배수)을 지키는가. 0원 상품(견적 요청 등)은 결제 없이 주문된다(결제 시작이 PG 없이 주문을 만든다)
 */
export function isSaleUnitPrice(amount: number, currency: string): boolean {
  const { saleUnit } = currencySpecOf(currency);
  return Number.isInteger(amount) && amount >= 0 && amount % saleUnit === 0;
}

/** 판매가 규칙 위반 — api가 400 `INVALID_PRICE_UNIT`으로 바꾼다 */
export class InvalidPriceUnitError extends Error {
  readonly code = "INVALID_PRICE_UNIT";
  constructor(
    readonly amount: number,
    readonly currency: string,
    readonly saleUnit: number,
  ) {
    super(`sale price ${amount} ${currency} must be 0 or a multiple of ${saleUnit}`);
    this.name = "InvalidPriceUnitError";
  }
}

/** 판매가 단위 검증의 원천 — zod `superRefine`과 api 상품 쓰기가 같이 부른다 */
export function assertSaleUnit(amount: number, currency: string): void {
  if (!isSaleUnitPrice(amount, currency)) {
    throw new InvalidPriceUnitError(amount, currency, currencySpecOf(currency).saleUnit);
  }
}

/**
 * 최소 결제액 = max(통화표 값, 후보들). 후보는 PG 어댑터 선언의 하한(`descriptor.minAmount(currency)`)이고 null은 「하한 없음」이다.
 * 서버의 최소 결제 검사는 이 값 하나를 쓴다.
 */
export function minPaymentOf(
  currency: string,
  candidates: ReadonlyArray<number | null | undefined> = [],
): number {
  let floor = currencySpecOf(currency).minPayment;
  for (const candidate of candidates) {
    if (candidate !== null && candidate !== undefined && candidate > floor) floor = candidate;
  }
  return floor;
}

/** 통화 규칙 값 — 순수 금액 함수가 상수 대신 입력으로 받는다. 생략하면 KRW 규칙이다(`KRW_MONEY_RULES`) */
export interface MoneyRules {
  currency: string;
  saleUnit: number;
  minPayment: number;
  maxOrderAmount: number;
}

/** 통화의 규칙 값. `minPayment`를 주면(서버가 `minPaymentOf`로 구한 값) 통화표 값 대신 쓴다 */
export function moneyRulesOf(currency: string, options: { minPayment?: number } = {}): MoneyRules {
  const spec = currencySpecOf(currency);
  return {
    currency: spec.code,
    saleUnit: spec.saleUnit,
    minPayment: options.minPayment ?? spec.minPayment,
    maxOrderAmount: spec.maxOrderAmount,
  };
}

/** 기본 통화(KRW) 규칙 — 규칙 값을 넘기지 않는 옛 호출부의 기본값 */
export const KRW_MONEY_RULES: MoneyRules = moneyRulesOf(BASE_CURRENCY);
