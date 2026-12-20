import * as z from "zod";

/**
 * 숙박 기간·날짜별 달력 — 날짜별 재고 상품(상품 상세 `inventoryMode: "DATED"`)은 담기·바로 구매에 기간을 함께 보내고,
 * 가격은 박마다 달력의 가격을 더한 값이다. 날짜는 한국 날짜 `YYYY-MM-DD`다.
 */
export const stayRequestSchema = z
  .object({
    checkIn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    checkOut: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })
  .describe(
    "숙박 기간(날짜별 재고 상품만). 체크인 날부터 체크아웃 전날까지 박마다 재고·가격을 본다. 최대 30박. 날짜별 재고 상품에 빠지면 400 `STAY_REQUIRED`, 다른 상품에 주면 400 `STAY_NOT_APPLICABLE`, 재고가 없는 날이 있으면 409 `DATES_UNAVAILABLE`",
  );
export type StayRequest = z.infer<typeof stayRequestSchema>;

export const stayViewSchema = z.object({
  checkIn: z.string(),
  checkOut: z.string(),
  nights: z
    .array(z.object({ date: z.string(), price: z.number().int() }))
    .describe("박마다 날짜·가격(객실 1개 기준). 합이 줄 단가다"),
});
export type StayView = z.infer<typeof stayViewSchema>;

/** 구매자 달력 한 칸 — 재고 수는 보이지 않고 예약 가능 여부만 */
export const calendarDayViewSchema = z.object({
  date: z.string(),
  available: z.boolean(),
  price: z.number().int().describe("그날 가격(원)"),
});
export type CalendarDayView = z.infer<typeof calendarDayViewSchema>;
