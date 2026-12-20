import * as z from "zod";

/**
 * 상품 문의 유형 — 관리 API 상품 문의의 `category`와 같은 값이다.
 * `PRODUCT` 상품(사이즈·소재 등), `DELIVERY` 배송, `RETURN` 반품, `EXCHANGE` 교환, `ETC` 기타
 */
export const productInquiryCategorySchema = z.enum([
  "PRODUCT",
  "DELIVERY",
  "RETURN",
  "EXCHANGE",
  "ETC",
]);

export type ProductInquiryCategory = z.infer<typeof productInquiryCategorySchema>;

export const publicInquirySchema = z.object({
  inquiryId: z.string(),
  content: z.string().nullable(),
  secret: z.boolean(),
  mine: z.boolean(),
  writerMaskedName: z.string(),
  answer: z
    .object({
      content: z.string().nullable(),
      answeredAt: z.string(),
    })
    .nullable(),
  createdAt: z.string(),
  // ── 어느 상품의 문의인지(「내 상품 문의」에서 상품으로 돌아가기)와 문의 유형. 옛 서버 응답에 없으면 기본값으로 읽는다 ──
  productId: z
    .string()
    .nullable()
    .optional()
    .default(null)
    .describe("문의한 상품 id. 서버는 항상 싣는다(옛 서버 응답이면 null)"),
  productName: z
    .string()
    .nullable()
    .optional()
    .default(null)
    .describe("문의한 상품의 지금 이름. 상품이 지워졌으면 null. 서버는 항상 싣는다"),
  thumbnailUrl: z
    .url()
    .nullable()
    .optional()
    .default(null)
    .describe(
      "문의한 상품의 대표 이미지 주소. 이미지가 없거나 상품이 지워졌으면 null. 서버는 항상 싣는다",
    ),
  category: productInquiryCategorySchema
    .optional()
    .default("PRODUCT")
    .describe(
      "문의 유형. `PRODUCT`(상품)·`DELIVERY`(배송)·`RETURN`(반품)·`EXCHANGE`(교환)·`ETC`(기타). 서버는 항상 싣는다",
    ),
});

export type PublicInquiry = z.infer<typeof publicInquirySchema>;

export const createInquiryRequestSchema = z.object({
  content: z.string().min(1).max(1000),
  secret: z.boolean().default(false),
  category: productInquiryCategorySchema
    .optional()
    .describe(
      "문의 유형. `PRODUCT`(상품)·`DELIVERY`(배송)·`RETURN`(반품)·`EXCHANGE`(교환)·`ETC`(기타). 생략하면 `PRODUCT`다",
    ),
});

export type CreateInquiryRequest = z.infer<typeof createInquiryRequestSchema>;

/** `POST /products/{productId}/inquiries` 응답 */
export const createInquiryResultSchema = z.object({
  inquiryId: z.string(),
  createdAt: z.string(),
});

export type CreateInquiryResult = z.infer<typeof createInquiryResultSchema>;
