import * as z from "zod";
import { lineFulfillmentSchema } from "./fulfillment";
import { lineSelectionRequestShape, lineSelectionResponseShape } from "./product-options";

export const cartItemSchema = z.object({
  cartItemId: z.string(),
  productId: z.string(),
  productNo: z
    .number()
    .int()
    .nullable()
    .optional()
    .default(null)
    .describe(
      "상품번호 — 상품 주소(`/products/{productNo}`)에 씁니다. 장바구니 요청에는 계속 `productId`를 보냅니다. 옛 응답은 null",
    ),
  productName: z.string(),
  thumbnailUrl: z.url().nullable().describe("담은 상품의 대표 이미지. 없으면 null"),
  optionId: z.string().nullable(),
  optionName: z.string().nullable(),
  ...lineSelectionResponseShape,
  quantity: z.number().int(),
  unitPrice: z.number().int(),
  totalPrice: z.number().int(),
  fulfillment: lineFulfillmentSchema,
  purchasable: z.boolean(),
  unpurchasableReason: z.enum(["SOLD_OUT", "SUSPENDED", "CLOSED"]).nullable(),
  currency: z
    .string()
    .optional()
    .default("KRW")
    .describe(
      "이 줄 금액(`unitPrice`·`totalPrice`)의 통화. 금액은 이 통화의 최소 단위다. 옛 서버 응답은 KRW로 읽는다",
    ),
  availableInMarket: z
    .boolean()
    .optional()
    .default(true)
    .describe(
      "요청 국가·통화로 파는 상품인가. false면 기본 통화 가격으로 보이고 살 수 없다(`purchasable` false, 사유는 `SOLD_OUT`)",
    ),
});

export type CartItem = z.infer<typeof cartItemSchema>;

export const cartSchema = z.object({
  items: z.array(cartItemSchema),
  summary: z.object({
    currency: z
      .string()
      .optional()
      .default("KRW")
      .describe("요약 금액의 통화. 요청 국가의 판매 통화다. 옛 서버 응답은 KRW로 읽는다"),
    productAmount: z.number().int(),
    deliveryFee: z.number().int(),
    totalAmount: z.number().int(),
    requiresShipping: z
      .boolean()
      .describe(
        "구매 가능한 항목 중 택배 배송이 필요한 상품이 있는가. false면 배송비가 0이고 주문서가 배송지를 받지 않는다",
      ),
  }),
});

export type Cart = z.infer<typeof cartSchema>;

export const addCartItemRequestSchema = z.object({
  productId: z.string(),
  optionId: z.string().optional(),
  quantity: z.number().int().min(1).max(999),
  ...lineSelectionRequestShape,
});

export type AddCartItemRequest = z.infer<typeof addCartItemRequestSchema>;

export const updateCartItemRequestSchema = z
  .object({
    quantity: z.number().int().min(1).max(999).optional(),
    optionId: z.string().optional(),
    addons: lineSelectionRequestShape.addons.describe(
      "추가 선택을 통째로 바꾼다. 생략하면 그대로 둔다",
    ),
    customInputs: lineSelectionRequestShape.customInputs.describe(
      "직접 입력값을 통째로 바꾼다. 생략하면 그대로 둔다",
    ),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: "최소 1개 필드가 필요합니다",
  });

export type UpdateCartItemRequest = z.infer<typeof updateCartItemRequestSchema>;
