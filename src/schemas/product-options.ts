import * as z from "zod";
import { stayRequestSchema, stayViewSchema } from "./stay";

/**
 * 추가 선택·직접 입력 — 상품 상세의 옵션 표시, 장바구니 담기·바로 구매 요청, 줄 스냅샷의 공통 모양.
 *
 * 추가 선택은 재고가 없는 옵션이다. 구매자가 조합(옵션이 없으면 상품)을 고른 뒤 옵션명마다 값 하나를 더 고르고, 값의 추가금이
 * 단가에 더해진다. 직접 입력은 구매자가 글자를 적는 항목(각인 문구 등)이다. 추가 선택 값이나 직접 입력값이 다르면 장바구니에서 다른 줄이다.
 */

export const addonGroupViewSchema = z.object({
  groupId: z.string(),
  name: z.string(),
  required: z.boolean().describe("꼭 골라야 하는가. false면 고르지 않아도 된다(「선택 안 함」)"),
  values: z
    .array(
      z.object({
        valueId: z.string(),
        name: z.string(),
        additionalPrice: z.number().int().describe("이 값을 고르면 단가에 더하는 금액(원, 0 이상)"),
      }),
    )
    .describe("고를 수 있는 값(셀러가 끈 값은 빠진다)"),
});

export type AddonGroupView = z.infer<typeof addonGroupViewSchema>;

export const customInputViewSchema = z.object({
  inputId: z.string(),
  label: z.string().describe("항목명"),
  placeholder: z.string().nullable().describe("입력 안내. 없으면 null"),
  maxLength: z.number().int().describe("최대 글자 수"),
  required: z.boolean(),
  key: z.string().nullable().optional().describe("고정 키. 없으면 null"),
  type: z
    .string()
    .optional()
    .describe(
      "입력 타입. 현재 값은 `text`·`number`(정수)·`select`·`date`(`YYYY-MM-DD`, 한국 날짜)·`datetime`(오프셋 있는 ISO 8601)·`image`(업로드 주소 목록, `maxLength`가 최대 장수)이고 값이 추가될 수 있어 문자열로 받는다. 없으면 `text`",
    ),
  options: z
    .array(z.string())
    .nullable()
    .optional()
    .describe("`select`의 선택지. 그 밖의 타입은 null"),
});

export type CustomInputView = z.infer<typeof customInputViewSchema>;

/**
 * 직접 입력값을 타입대로 검사하고 저장할 모양으로 바꾼다(정규화 뒤 값). 서버 판정(400 `CUSTOM_INPUT_INVALID`)과 스토어프론트
 * 입력 검사가 이 함수 하나를 쓴다. 모르는 타입은 `text`로 본다. 맞지 않으면 null
 */
export function parseCustomInputValue(
  type: string | null | undefined,
  options: readonly string[] | null | undefined,
  raw: string,
): string | null {
  const value = normalizeCustomInputValue(raw);
  switch (type) {
    case "number":
      // 플로우 식의 int와 같은 범위 — 정수만 받는다(소수는 셀러가 단위를 바꿔 받는다, 예: g)
      return /^-?\d{1,15}$/.test(value) ? String(Number(value)) : null;
    case "select":
      return options?.includes(value) ? value : null;
    case "date": {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
      const date = new Date(`${value}T00:00:00Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
        ? value
        : null;
    }
    case "image": {
      // 주문 입력 이미지 — 업로드 주소 목록(공백·줄바꿈 구분). 저장은 줄바꿈으로 잇는다. 주소의 출처(이 상점 업로드)는 서버가 본다
      const urls = value.split(/\s+/).filter(Boolean);
      if (urls.length === 0 || !urls.every((url) => /^https:\/\/\S+$/.test(url))) return null;
      return [...new Set(urls)].join("\n");
    }
    case "datetime": {
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(value))
        return null;
      const time = new Date(value);
      return Number.isNaN(time.getTime()) ? null : time.toISOString();
    }
    default:
      return value;
  }
}

/**
 * 직접 입력값 정규화 — NFC로 모으고, 제어 문자(C0·C1·줄바꿈·줄·문단 구분자)는 공백으로, 제로폭·양방향 제어 문자는 지운 뒤
 * 앞뒤 공백을 지운다. 서버가 저장하는 값이 이것이다. 빈 문자열이면 입력하지 않은 것으로 본다.
 * (양방향 제어 문자를 두면 셀러 주문 화면의 각인 문구가 뒤집혀 보이게 할 수 있다.)
 */
export function normalizeCustomInputValue(value: string): string {
  return (
    value
      .normalize("NFC")
      // biome-ignore lint/suspicious/noControlCharactersInRegex: 제어 문자를 지우려는 정규식이다
      .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ")
      .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g, "")
      .trim()
  );
}

/**
 * 직접 입력값의 글자 수 — 정규화한 값의 **코드 포인트 수**다(이모지 하나가 1자). 서버의 최대 글자 수 판정(`CUSTOM_INPUT_TOO_LONG`)과
 * 스토어프론트·상점 플랫폼의 글자 수 표시가 이 함수 하나를 쓴다. `String.length`(UTF-16)로 세면 이모지가 2자로 세어 판정이 갈린다.
 */
export function customInputLength(value: string): number {
  return [...normalizeCustomInputValue(value)].length;
}

/** 담기·바로 구매 요청의 직접 입력값 한 칸. 앞뒤 공백을 지우고, 빈 값은 입력하지 않은 것으로 본다 */
export const customInputEntrySchema = z.object({
  inputId: z.string(),
  value: z.string().max(1000),
});

export type CustomInputEntry = z.infer<typeof customInputEntrySchema>;

/** 고른 추가 선택 한 칸 — 옵션명(`groupId`)과 그 옵션명의 값(`valueId`) */
export const addonSelectionSchema = z.object({
  groupId: z.string(),
  valueId: z.string(),
});

export type AddonSelection = z.infer<typeof addonSelectionSchema>;

/** 요청의 추가 선택·직접 입력 필드 — 담기·장바구니 수정·바로 구매가 같은 이름을 쓴다 */
export const lineSelectionRequestShape = {
  addons: z
    .array(addonSelectionSchema)
    .max(20)
    .optional()
    .describe(
      "고른 추가 선택(옵션명마다 하나, 고르지 않은 옵션명은 빼고 보낸다). 필수 옵션명을 빼면 400 `ADDON_OPTION_REQUIRED`, 없거나 꺼진 값이거나 한 옵션명에서 둘을 고르면 400 `ADDON_OPTION_NOT_FOUND`",
    ),
  customInputs: z
    .array(customInputEntrySchema)
    .max(20)
    .optional()
    .describe(
      "직접 입력값. 필수 항목을 비우면 400 `CUSTOM_INPUT_REQUIRED`, 최대 글자 수를 넘으면 400 `CUSTOM_INPUT_TOO_LONG`, 없는 항목이면 400 `CUSTOM_INPUT_NOT_FOUND`, 항목 타입에 맞지 않으면 400 `CUSTOM_INPUT_INVALID`",
    ),
  stay: stayRequestSchema.optional(),
};

/** 줄의 옵션 선택 스냅샷 한 칸 — 조합 옵션은 옵션명마다 한 칸이고 추가금이 0이다(조합 추가금은 단가에 들어 있다) */
export const optionSelectionViewSchema = z.object({
  kind: z
    .string()
    .describe(
      "옵션명 방식. 현재 값은 `combination`·`addon`이고 값이 추가될 수 있어 문자열로 받는다",
    ),
  groupName: z.string(),
  valueName: z.string(),
  additionalPrice: z.number().int(),
});

export type OptionSelectionView = z.infer<typeof optionSelectionViewSchema>;

export const customInputValueViewSchema = z.object({
  label: z.string().describe("항목명"),
  value: z.string().describe("구매자가 적은 값(타입별 정규화 뒤 값, `datetime`은 UTC ISO 8601)"),
  key: z.string().nullable().optional().describe("항목의 고정 키(주문 시점). 없으면 null"),
  type: z.string().optional().describe("항목의 입력 타입(주문 시점). 없으면 `text`"),
});

export type CustomInputValueView = z.infer<typeof customInputValueViewSchema>;

/** 응답 줄의 표시 필드 — 장바구니·주문서·주문상품이 같은 이름을 쓴다 */
export const lineSelectionResponseShape = {
  optionSelections: z
    .array(optionSelectionViewSchema)
    .optional()
    .default([])
    .describe("옵션 선택(조합 옵션 + 추가 선택). 옵션이 없으면 빈 배열. 서버는 항상 싣는다"),
  customInputs: z
    .array(customInputValueViewSchema)
    .optional()
    .default([])
    .describe("직접 입력값(항목명과 값). 없으면 빈 배열. 서버는 항상 싣는다"),
  stay: stayViewSchema.optional().describe("숙박 기간과 박별 가격(날짜별 재고 상품만)"),
};

/** 주문 입력 이미지 업로드 자리 요청 — 파일명은 확장자만 쓰인다 */
export const orderInputUploadRequestSchema = z.object({
  filename: z.string().min(1).max(200),
  size: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("바이트. 주면 상한을 넘을 때 미리 거절한다"),
});

export type OrderInputUploadRequest = z.infer<typeof orderInputUploadRequestSchema>;
