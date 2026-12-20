import * as z from "zod";
import { type PageParams, pageSchema } from "./common";

export const publicReviewSchema = z.object({
  reviewId: z.string(),
  rating: z.number().int().min(1).max(5),
  content: z.string(),
  images: z.array(z.url()),
  optionName: z.string().nullable(),
  variantId: z
    .string()
    .nullable()
    .optional()
    .describe(
      "리뷰를 쓴 주문상품의 옵션(조합) id. 상품 상세 `variants[].variantId`와 같은 값이고 리뷰 목록의 `variantId` 필터 키다. " +
        "옵션 없는 상품도 기본 조합 id가 있다. 주문상품을 찾지 못한 리뷰는 null이다. 서버는 항상 싣는다",
    ),
  writerMaskedName: z.string(),
  sellerReply: z
    .object({
      content: z.string(),
      repliedAt: z.string(),
    })
    .nullable(),
  createdAt: z.string(),
});

export type PublicReview = z.infer<typeof publicReviewSchema>;

export const reviewSummarySchema = z.object({
  averageRating: z.number(),
  totalCount: z.number().int(),
  distribution: z.record(z.string(), z.number().int()),
});

export type ReviewSummary = z.infer<typeof reviewSummarySchema>;

/**
 * 내가 쓴 리뷰 — `GET /me/reviews`. 수정·삭제(`PUT`·`DELETE /me/reviews/{reviewId}`)에 쓰는 `reviewId`와 상품 링크를 싣는다.
 * 상품 정보는 주문 시점 값이고, 주문상품을 찾지 못하면 지금 상품의 값이다. 둘 다 없으면 null이다.
 */
export const myReviewSchema = z.object({
  reviewId: z.string(),
  productId: z.string(),
  productName: z.string().nullable().describe("주문 시점 상품명. 찾지 못하면 null"),
  thumbnailUrl: z.url().nullable().describe("주문 시점 대표 이미지. 없으면 null"),
  optionName: z.string().nullable(),
  rating: z.number().int().min(1).max(5),
  content: z.string(),
  images: z.array(z.url()),
  sellerReply: z
    .object({
      content: z.string(),
      repliedAt: z.string(),
    })
    .nullable(),
  blinded: z
    .boolean()
    .describe("판매자가 가린 리뷰. true면 상품 리뷰 목록에 보이지 않는다(작성자에게만 보인다)"),
  editable: z
    .boolean()
    .describe(
      "지금 수정할 수 있는가. 작성 후 30일까지다. 지나면 `PUT /me/reviews/{reviewId}`가 409 `PERIOD_EXPIRED`다",
    ),
  editableUntil: z.string().describe("수정 기한(ISO 8601)"),
  createdAt: z.string(),
});

export type MyReview = z.infer<typeof myReviewSchema>;

export const writableReviewSchema = z.object({
  orderItemId: z.string(),
  productId: z.string(),
  productName: z.string(),
  optionName: z.string().nullable(),
  thumbnailUrl: z.url().nullable().describe("주문 시점의 대표 이미지. 없었으면 null"),
  writableUntil: z.string(),
});

export type WritableReview = z.infer<typeof writableReviewSchema>;

export const createReviewRequestSchema = z.object({
  rating: z.number().int().min(1).max(5),
  content: z.string().min(10, "리뷰는 10자 이상 작성해주십시오").max(2000),
  images: z.array(z.url()).max(5).optional(),
});

export type CreateReviewRequest = z.infer<typeof createReviewRequestSchema>;

export const createReviewResultSchema = z.object({
  reviewId: z.string(),
  rewardPoint: z.number().int(),
});

export type CreateReviewResult = z.infer<typeof createReviewResultSchema>;

export const updateReviewRequestSchema = z
  .object({
    rating: z.number().int().min(1).max(5).optional(),
    content: z.string().min(10).max(2000).optional(),
    images: z.array(z.url()).max(5).optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: "최소 1개 필드가 필요합니다",
  });

export type UpdateReviewRequest = z.infer<typeof updateReviewRequestSchema>;

/** 리뷰 정렬 — `helpful`(랭킹순)은 사진 있는 리뷰 → 평점 높은 순 → 최신 순이다(도움돼요 수 데이터는 없다) */
export const productReviewSortSchema = z.enum(["latest", "ratingDesc", "ratingAsc", "helpful"]);

export type ProductReviewSort = z.infer<typeof productReviewSortSchema>;

/** `GET /products/{productId}/reviews` 쿼리 — 문서용이다. 쿼리 문자열이라 값은 문자열로 받는다 */
export const productReviewQuerySchema = z.object({
  rating: z.string().optional().describe("이 평점(1~5)의 리뷰만"),
  hasImage: z.string().optional().describe("`true`면 사진이 있는 리뷰만"),
  variantId: z
    .string()
    .optional()
    .describe(
      "이 옵션(조합)으로 산 리뷰만. 상품 상세 `variants[].variantId`이고 리뷰 응답의 `variantId`와 같은 값이다. " +
        "다른 필터와 함께 쓰면 모두 만족하는 리뷰만 온다",
    ),
  sort: z
    .string()
    .optional()
    .describe(
      "정렬. `latest`(기본, 최신 순)·`ratingDesc`(평점 높은 순)·`ratingAsc`(평점 낮은 순)·" +
        "`helpful`(랭킹순 — 사진 있는 리뷰 먼저, 그다음 평점 높은 순, 같으면 최신 순. 도움돼요 수는 반영하지 않는다)",
    ),
  page: z.string().optional().describe("페이지 번호 (1부터)"),
  size: z.string().optional().describe("페이지 크기"),
});

/** 리뷰 목록 조회 파라미터 — `catalog.listProductReviews` */
export interface ProductReviewParams extends PageParams {
  rating?: number;
  hasImage?: boolean;
  /** 이 옵션(조합)으로 산 리뷰만 — 상품 상세 `variants[].variantId` */
  variantId?: string;
  sort?: ProductReviewSort;
}

/**
 * 리뷰 사진 업로드 자리 발급 — `POST /me/uploads`(구매자 로그인). 파일 바이트는 api를 거치지 않는다.
 * 응답 `uploadUrl`에 파일을 그대로 PUT하면 `url`이 공개 주소가 되고, 그 주소를 리뷰 작성·수정의 `images`에 넣는다.
 * 형식·크기 제한은 관리 API 상품 이미지(`product-image`)와 같은 정지 이미지 규칙이다(값은 API 문서). 서버가 객체 키를 정하므로 파일명은 확장자만 쓰인다.
 */
export const reviewImageUploadRequestSchema = z.object({
  filename: z
    .string()
    .min(1)
    .max(255)
    .describe("파일명. 확장자로 형식을 판정하고 이름은 저장하지 않는다"),
  purpose: z
    .enum(["review-image"])
    .default("review-image")
    .describe("업로드 용도. 지금은 `review-image`(리뷰 사진)뿐이다"),
  size: z
    .number()
    .int()
    .positive()
    .optional()
    .describe("파일 바이트 크기. 주면 크기 상한을 발급 전에 검사한다"),
});

export type ReviewImageUploadRequest = z.input<typeof reviewImageUploadRequestSchema>;

/** 업로드 자리 — `uploadUrl`은 1시간 유효하다 */
export const uploadTicketSchema = z.object({
  url: z.url().describe("업로드가 끝나면 공개될 주소. 리뷰의 `images`에 넣는다"),
  uploadUrl: z.url().describe("파일 바이트를 그대로 PUT할 주소. 1시간 유효"),
});

export type UploadTicket = z.infer<typeof uploadTicketSchema>;

/** `GET /products/{productId}/reviews` 응답 — 리뷰 페이지와 평점 분포 */
export const reviewPageSchema = pageSchema(publicReviewSchema).extend({
  summary: reviewSummarySchema.optional(),
});

export type ReviewPage = z.infer<typeof reviewPageSchema>;

/** `PUT /me/reviews/{reviewId}` 응답 */
export const updateReviewResultSchema = z.object({
  reviewId: z.string(),
  updatedAt: z.string(),
});

export type UpdateReviewResult = z.infer<typeof updateReviewResultSchema>;
