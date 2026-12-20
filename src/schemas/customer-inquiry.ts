import * as z from "zod";

export const customerInquiryCategorySchema = z.enum([
  "DELIVERY",
  "RETURN",
  "EXCHANGE",
  "PAYMENT",
  "ETC",
]);

export type CustomerInquiryCategory = z.infer<typeof customerInquiryCategorySchema>;

/** 구매자 본인 뷰 — 마스킹 없이 본인 데이터, 셀러 답변(수정횟수 제외) */
export const customerInquirySchema = z.object({
  inquiryId: z.string(),
  category: customerInquiryCategorySchema,
  title: z.string(),
  content: z.string(),
  orderItemId: z.string().nullable(),
  answered: z.boolean(),
  answer: z
    .object({
      content: z.string(),
      answeredAt: z.string(),
    })
    .nullable(),
  createdAt: z.string(),
});

export type CustomerInquiry = z.infer<typeof customerInquirySchema>;

export const createCustomerInquiryRequestSchema = z.object({
  category: customerInquiryCategorySchema,
  title: z.string().min(1).max(100),
  content: z.string().min(1).max(2000),
  orderItemId: z.string().optional(),
});

export type CreateCustomerInquiryRequest = z.infer<typeof createCustomerInquiryRequestSchema>;
