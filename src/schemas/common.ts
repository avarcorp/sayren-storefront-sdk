import * as z from "zod";

export const pageInfoSchema = z.object({
  page: z.number().int(),
  size: z.number().int(),
  totalElements: z.number().int(),
  totalPages: z.number().int(),
});

export type PageInfo = z.infer<typeof pageInfoSchema>;

export function pageSchema<T extends z.ZodType>(item: T) {
  return pageInfoSchema.extend({ contents: z.array(item) });
}

export interface PageParams {
  page?: number;
  size?: number;
}

export const orderItemStatusSchema = z.enum([
  "PAYMENT_WAITING",
  "PAID",
  "CONFIRMED",
  "DISPATCHED",
  "DELIVERING",
  "DELIVERED",
  "PURCHASE_DECIDED",
  "CANCELED",
]);

export type OrderItemStatus = z.infer<typeof orderItemStatusSchema>;

export const claimStatusSchema = z.enum([
  "REQUESTED",
  "HELD",
  "COLLECTING",
  "COLLECTED",
  "REDELIVERING",
  "APPROVED",
  "REJECTED",
  "COMPLETED",
  "WITHDRAWN",
]);

export type ClaimStatus = z.infer<typeof claimStatusSchema>;
