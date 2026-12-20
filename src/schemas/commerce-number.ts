import * as z from "zod";

/**
 * 국내 쇼핑몰 번호 체계 — 공개 ID(`ord_…` 등)와 따로 싣는 숫자 번호의 표기·필드.
 * 번호는 서버가 만들고 생성 후 바뀌지 않는다. 새 필드라 옛 서버 응답에는 없다 — 파싱은 null로 채운다.
 */

/**
 * 번호 표기 — 숫자를 앞에서부터 4자리씩 하이픈으로 나눈다. 주문번호 `26100284731592` → `2610-0284-7315-92`,
 * 상품주문번호 `2610028473159201` → `2610-0284-7315-9201`. 숫자만으로 된 값이 아니면(클레임번호 `C…`) 그대로, 없으면 빈 문자열이다.
 * 화면 표기 전용이다 — API에 보낼 때는 원래 값을 쓴다(주문번호 조회는 하이픈도 받는다)
 */
export function formatOrderNo(no: string | null | undefined): string {
  if (!no) return "";
  if (!/^\d+$/.test(no)) return no;
  return no.match(/.{1,4}/g)?.join("-") ?? no;
}

/** 표기 하이픈·공백을 지운 숫자 번호. 숫자가 아닌 글자가 남거나 비면 null */
export function parseOrderNo(value: string): string | null {
  const digits = value.replace(/[\s-]/g, "");
  return /^\d+$/.test(digits) ? digits : null;
}

/** 응답 번호 필드 — 서버는 항상 싣고, 번호 체계 이전 행(백필 전)·옛 서버 응답은 null이다 */
export function commerceNumberField(description: string) {
  return z.string().nullable().optional().default(null).describe(description);
}
