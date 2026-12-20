import * as z from "zod";
import { type PageParams, pageSchema } from "./common";
import { productCardFulfillmentSchema, productFulfillmentViewSchema } from "./fulfillment";
import { addonGroupViewSchema, customInputViewSchema } from "./product-options";

export interface CategoryNode {
  categoryId: string;
  name: string;
  depth: number;
  children: CategoryNode[];
}

export const categoryNodeSchema: z.ZodType<CategoryNode> = z.lazy(() =>
  z.object({
    categoryId: z.string(),
    name: z.string(),
    depth: z.number().int().min(1).max(4),
    children: z.array(categoryNodeSchema),
  }),
);

export const productCardSchema = z.object({
  productId: z.string(),
  currency: z
    .string()
    .optional()
    .default("KRW")
    .describe(
      "가격 필드의 통화. 금액은 이 통화의 최소 단위다. 요청 국가의 통화로 팔지 않는 상품은 기본 통화(KRW) 값이다. 옛 서버 응답은 KRW로 읽는다",
    ),
  availableInMarket: z
    .boolean()
    .optional()
    .default(true)
    .describe("요청 국가·통화로 파는 상품인가. false면 기본 통화 가격으로 보이고 담을 수 없다"),
  productNo: z
    .number()
    .int()
    .nullable()
    .optional()
    .default(null)
    .describe(
      "상품번호 — 상점별 1부터 증가하는 숫자, 상점 안에서 유일, 생성 후 바뀌지 않습니다. 상품 주소에 쓰십시오(`GET /products/{productNo}`). 번호 체계 이전 응답은 null",
    ),
  name: z.string(),
  thumbnailUrl: z.url().nullable().describe("대표 이미지 주소. 등록된 이미지가 없으면 null"),
  salePrice: z
    .number()
    .int()
    .describe(
      "판매가. 원(KRW) 단위 정수. 즉시할인이 없으면 구매자가 내는 한 개 가격(옵션 추가금 제외)이고, 즉시할인의 기준 가격이다",
    ),
  discountedPrice: z
    .number()
    .int()
    .nullable()
    .describe(
      "즉시할인 적용가. 원 단위. 판매가에 즉시할인을 적용한 값이고, 있으면 이 값이 구매자가 내는 한 개 가격이다. 할인이 없으면 null",
    ),
  discountRate: z
    .number()
    .int()
    .nullable()
    .describe(
      "즉시할인율(%). 판매가 대비 `discountedPrice`의 할인율이다(정가 기준이 아니다). 할인이 없으면 null",
    ),
  originalPrice: z
    .number()
    .int()
    .nullable()
    .optional()
    .default(null)
    .describe(
      "정가(할인 전 표시 가격). 원 단위. 셀러가 상품에 적은 비교용 가격이고 결제 금액 계산에 쓰지 않는다. " +
        "구매자가 내는 가격은 `discountedPrice ?? salePrice`다. 정가가 그 가격보다 클 때 「정가 취소선 + 할인율 + 판매가」로 보이면 되고, " +
        "이때 할인율은 `round((1 - (discountedPrice ?? salePrice) / originalPrice) × 100)`이다. 판매가와 크기를 검증하지 않으므로 " +
        "작거나 같으면 표시하지 않는다. 정하지 않았으면 null. 서버는 항상 싣는다",
    ),
  freeShipping: z
    .boolean()
    .describe("무료배송 배지. 배송 상품이고 배송비가 무료일 때만 true다(배송이 없는 상품은 false)"),
  fulfillment: productCardFulfillmentSchema,
  averageRating: z.number(),
  reviewCount: z.number().int(),
  soldOut: z.boolean(),
});

export type ProductCard = z.infer<typeof productCardSchema>;

/**
 * 상품정보제공 고시 표 — 서버가 칸을 모두 채워 내린다. 셀러가 비운 칸은 출처(법정 문구·옵션 값·고객센터 전화)로, 그래도 없으면
 * 품목군의 대체 문구(「상품상세 참조」)로 채운다. 스토어프론트는 `fields`를 순서대로 표로 그리면 된다
 */
export const productNoticeViewSchema = z.object({
  schemaId: z.string().describe("품목군 코드(예: `WEAR`)"),
  name: z.string().describe("품목군 이름(예: 「의류」)"),
  fields: z.array(z.object({ key: z.string(), label: z.string(), value: z.string() })),
});

export type ProductNoticeView = z.infer<typeof productNoticeViewSchema>;

/** 인증 정보 — 라벨은 서버가 코드 표로 채운다 */
export const productCertificationsViewSchema = z.object({
  items: z.array(
    z.object({
      kind: z.string(),
      kindLabel: z.string(),
      agency: z.string().nullable(),
      number: z.string(),
    }),
  ),
  exemptions: z
    .array(
      z.object({
        subject: z.string(),
        subjectLabel: z.string(),
        exemption: z.string(),
        exemptionLabel: z.string(),
      }),
    )
    .describe("면제 대상(예: KC 인증 · 구매대행)"),
});

export type ProductCertificationsView = z.infer<typeof productCertificationsViewSchema>;

/** 안내 섹션 — 여러 상품이 같이 쓰는 글. `body`는 정화한 HTML이다 */
export const infoSectionViewSchema = z.object({
  infoSectionId: z.string(),
  title: z.string(),
  body: z.string(),
});

export type InfoSectionView = z.infer<typeof infoSectionViewSchema>;

export const productDetailSchema = productCardSchema.extend({
  description: z.string(),
  images: z.array(z.url()),
  /** 옵션 축(그룹). 배열 순서가 곧 표시 순서다 */
  optionGroups: z.array(
    z.object({
      groupId: z.string(),
      name: z.string(),
      values: z.array(z.object({ valueId: z.string(), name: z.string() })),
    }),
  ),
  /** 판매 단위(SKU). variantId는 카트·주문의 optionId와 같은 값 공간이다 */
  variants: z.array(
    z.object({
      variantId: z.string(),
      variantNo: z
        .string()
        .nullable()
        .optional()
        .default(null)
        .describe(
          "조합 번호 — `{productNo}-{조합 순번 2자리}`(예: `10482-03`). 시스템이 매기는 SKU이고 상점 안에서 유일합니다. 생성 후 바뀌지 않으며, 지운 조합의 번호는 다시 쓰지 않습니다. 셀러가 입력하는 `sku`와 별개입니다",
        ),
      /** optionGroups 순서와 1:1 대응. 옵션 없는 상품은 [] */
      valueIds: z.array(z.string()),
      /** 값 이름을 " / "로 이은 표시명. 옵션 없으면 "" */
      name: z.string(),
      additionalPrice: z.number().int(),
      soldOut: z.boolean(),
      attributes: z
        .record(z.string(), z.string())
        .optional()
        .describe("조합 속성(예: 회차 일시 `showAt`). 없으면 생략"),
    }),
  ),
  addonGroups: z
    .array(addonGroupViewSchema)
    .optional()
    .default([])
    .describe(
      "추가 선택 옵션명. 배열 순서가 표시 순서다. 담기·바로 구매의 `addons`로 `{groupId, valueId}`를 보낸다. 없으면 빈 배열. 서버는 항상 싣는다",
    ),
  inventoryMode: z
    .string()
    .optional()
    .describe(
      "재고 방식. `DATED`면 날짜별 재고 상품이다 — 달력(`GET /products/{id}/calendar`)으로 날짜를 고르고 담기·바로 구매에 `stay`를 보낸다. 없으면 일반 상품",
    ),
  customInputs: z
    .array(customInputViewSchema)
    .optional()
    .default([])
    .describe(
      "직접 입력 항목. 배열 순서가 표시 순서다. 담기·바로 구매의 `customInputs`로 값을 보낸다. 없으면 빈 배열. 서버는 항상 싣는다",
    ),
  fulfillment: productFulfillmentViewSchema,
  returnPeriodDays: z.number().int().describe("반품·교환을 받는 기간(수령·제공일부터 일수)"),
  purchasePoint: z
    .number()
    .int()
    .nullable()
    .optional()
    .default(null)
    .describe(
      "구매 적립 예정액(원). 상품 1개를 지금 가격(`discountedPrice ?? salePrice`, 옵션 추가금·쿠폰·배송비 제외)으로 샀을 때 " +
        "구매확정 뒤 받는 적립금이다. 상점 구매 적립률과 상품별 적립률로 서버가 계산한다. 구매 적립이 꺼져 있거나 적립 안 함 상품, " +
        "계산값이 0원이면 null이다. 적립은 회원 주문만 받는다. 화면은 값이 있을 때 「구매 시 n원 적립」으로 그대로 보이면 된다",
    ),
  categoryPath: z.array(z.object({ categoryId: z.string(), name: z.string() })),
  notice: productNoticeViewSchema
    .nullable()
    .optional()
    .default(null)
    .describe("상품정보제공 고시. 셀러가 품목군을 고르지 않았으면 null. 서버는 항상 싣는다"),
  certifications: productCertificationsViewSchema
    .nullable()
    .optional()
    .default(null)
    .describe("인증 정보. 인증서·면제가 하나도 없으면 null. 서버는 항상 싣는다"),
  infoSections: z
    .array(infoSectionViewSchema)
    .optional()
    .default([])
    .describe("연결한 안내 섹션. 배열 순서가 표시 순서다. 서버는 항상 싣는다"),
});

export type ProductDetail = z.infer<typeof productDetailSchema>;

/**
 * 상품 가격 표시 — 카드·상세가 같은 규칙으로 가격을 보이게 한다. 금액은 `currency`의 최소 단위다. 통화 표기는 화면이 정한다
 * (`minorToMajor` + `Intl.NumberFormat`)
 */
export interface PriceView {
  /** 구매자가 내는 한 개 가격(`discountedPrice ?? salePrice`, 옵션 추가금 제외) */
  price: number;
  /** 취소선 가격. 정가가 낼 가격보다 크면 정가, 아니면 즉시할인 전 판매가. 둘 다 아니면 null(취소선·할인율 없음) */
  compareAt: number | null;
  /** `compareAt` 기준 할인율(%). `compareAt`이 null이면 null */
  discountRate: number | null;
  currency: string;
}

export function priceViewOf(
  product: Pick<ProductCard, "salePrice" | "discountedPrice" | "originalPrice" | "currency">,
): PriceView {
  const price = product.discountedPrice ?? product.salePrice;
  const compareAt =
    product.originalPrice !== null && product.originalPrice > price
      ? product.originalPrice
      : product.discountedPrice !== null && product.salePrice > price
        ? product.salePrice
        : null;
  return {
    price,
    compareAt,
    discountRate: compareAt === null ? null : Math.round((1 - price / compareAt) * 100),
    currency: product.currency,
  };
}

export type ProductVariant = ProductDetail["variants"][number];

/**
 * 고른 옵션 값으로 판매 단위(조합)를 찾는다. `chosen`은 `optionGroups` 순서의 valueId(고르지 않은 축은 null)다.
 * 옵션 없는 상품은 조합 하나(`variants[0]`)다. 고르지 않은 축이 있거나 없는 조합이면 null이다. 찾은 `variantId`가 담기 요청의 `optionId`다
 */
export function findVariant(
  product: Pick<ProductDetail, "optionGroups" | "variants">,
  chosen: readonly (string | null)[],
): ProductVariant | null {
  if (product.optionGroups.length === 0) return product.variants[0] ?? null;
  if (chosen.length !== product.optionGroups.length || chosen.some((id) => id === null))
    return null;
  return (
    product.variants.find(
      (v) => v.valueIds.length === chosen.length && v.valueIds.every((id, i) => id === chosen[i]),
    ) ?? null
  );
}

/** 옵션 값 하나의 상태. `SOLD_OUT`은 이어지는 조합이 모두 품절, `UNAVAILABLE`은 다른 축의 선택과 이어지는 조합이 없다 */
export type OptionValueState = "AVAILABLE" | "SOLD_OUT" | "UNAVAILABLE";

export interface OptionChoices {
  groups: {
    groupId: string;
    name: string;
    values: {
      valueId: string;
      name: string;
      selected: boolean;
      state: OptionValueState;
      /** 이 값을 고르면 조합이 하나로 정해질 때 그 조합의 추가금. 다른 축을 아직 고르지 않았으면 null */
      additionalPrice: number | null;
    }[];
  }[];
  /** 지금 선택으로 정해진 조합. 다 고르지 않았으면 null */
  variant: ProductVariant | null;
}

/**
 * 조합 옵션 선택 화면의 값 상태 — 각 값을 고를 수 있는지(품절·없는 조합), 고르면 붙는 추가금, 지금 정해진 조합을 한 번에 낸다.
 * 다른 축의 선택과 이어지는 조합만 본다. 모양(드롭다운·버튼)과 문구는 화면이 정한다
 */
export function optionChoicesOf(
  product: Pick<ProductDetail, "optionGroups" | "variants">,
  chosen: readonly (string | null)[],
): OptionChoices {
  const at = (i: number) => chosen[i] ?? null;
  const groups = product.optionGroups.map((group, g) => {
    const othersChosen = product.optionGroups.every((_, h) => h === g || at(h) !== null);
    return {
      groupId: group.groupId,
      name: group.name,
      values: group.values.map((value) => {
        const reachable = product.variants.filter(
          (v) =>
            v.valueIds[g] === value.valueId &&
            v.valueIds.every((id, h) => h === g || at(h) === null || id === at(h)),
        );
        const state: OptionValueState =
          reachable.length === 0
            ? "UNAVAILABLE"
            : reachable.every((v) => v.soldOut)
              ? "SOLD_OUT"
              : "AVAILABLE";
        return {
          valueId: value.valueId,
          name: value.name,
          selected: at(g) === value.valueId,
          state,
          additionalPrice:
            othersChosen && reachable.length === 1 ? (reachable[0]?.additionalPrice ?? null) : null,
        };
      }),
    };
  });
  return { groups, variant: findVariant(product, chosen) };
}

export const productSortSchema = z.enum([
  "recommend",
  "latest",
  "priceAsc",
  "priceDesc",
  "reviewCount",
  "ratingDesc",
]);

export type ProductSort = z.infer<typeof productSortSchema>;

export interface ProductSearchParams extends PageParams {
  keyword?: string;
  categoryId?: string;
  minPrice?: number;
  maxPrice?: number;
  freeShipping?: boolean;
  sort?: ProductSort;
}

export const productFacetsSchema = z.object({
  categories: z
    .array(z.object({ categoryId: z.string(), name: z.string(), count: z.number().int() }))
    .optional(),
  priceRange: z.object({ min: z.number().int(), max: z.number().int() }).optional(),
});

export type ProductFacets = z.infer<typeof productFacetsSchema>;

/** `GET /products` 응답 — 상품 카드 페이지와 검색 패싯 */
export const productPageSchema = pageSchema(productCardSchema).extend({
  facets: productFacetsSchema.optional(),
});

export type ProductPage = z.infer<typeof productPageSchema>;

/**
 * 사이트맵용 상품 한 줄 — `GET /sitemap/products`. 상품 검색과 같은 판매 중 상품이다.
 * 주소 조립과 XML 변환은 스토어프론트가 한다(상품 상세 경로는 `productId`를 받는다).
 */
export const sitemapProductSchema = z.object({
  productId: z.string().describe("상품 id(`prod_…`)"),
  name: z.string().describe("상품명. 요청 언어의 번역이 있으면 그 이름"),
  updatedAt: z
    .string()
    .describe("상품을 마지막으로 고친 시각(ISO 8601). 사이트맵 `<lastmod>`에 쓴다"),
});

export type SitemapProduct = z.infer<typeof sitemapProductSchema>;

/** `GET /sitemap/products` 응답 — 상품 id 순 페이지 */
export const sitemapProductPageSchema = pageSchema(sitemapProductSchema);

export type SitemapProductPage = z.infer<typeof sitemapProductPageSchema>;

/**
 * 컬렉션 — 셀러가 묶은 상품 목록(기획전·이벤트·신상품 등). 노출 중인 것(노출 켜짐 + 기간 안)만 보인다.
 * 주소 값은 `slug`이고 상품 목록은 `GET /collections/{slug}/products`다.
 */
export const storefrontCollectionSchema = z.object({
  collectionId: z.string(),
  slug: z.string(),
  title: z.string(),
  description: z.string(),
  imageUrl: z.string().nullable().describe("대표 이미지 주소. 없으면 null"),
  startsAt: z.string().nullable().describe("노출 시작 시각. 없으면 null"),
  endsAt: z.string().nullable().describe("노출 종료 시각. 없으면 null(끝나지 않는다)"),
});

export type StorefrontCollection = z.infer<typeof storefrontCollectionSchema>;

/** 컬렉션 상품 정렬 — 상품 검색 정렬 + `manual`(셀러가 정한 순서) */
export const collectionProductSortSchema = z.enum(["manual", ...productSortSchema.options]);

export type CollectionProductSortParam = z.infer<typeof collectionProductSortSchema>;

/** `GET /collections/{slug}` — 목록 항목 + 기본 정렬·검색 메타 */
export const storefrontCollectionDetailSchema = storefrontCollectionSchema.extend({
  productSort: z
    .string()
    .describe(
      "상품 목록 기본 정렬(`sort`를 생략하면 이 정렬이다). 현재 값은 `CollectionProductSortParam`이고 값이 늘 수 있어 문자열이다",
    ),
  metaTitle: z.string().nullable(),
  metaDescription: z.string().nullable(),
  salesComputedAt: z
    .string()
    .nullable()
    .default(null)
    .describe(
      "판매량 기준 시각. 판매량 상위·판매량순 컬렉션은 이 시각까지의 실결제 주문을 센다(최대 10분 늦다). 판매량을 쓰지 않거나 집계 전이면 null",
    ),
});

export type StorefrontCollectionDetail = z.infer<typeof storefrontCollectionDetailSchema>;

export interface CollectionProductParams extends PageParams {
  sort?: CollectionProductSortParam;
  minPrice?: number;
  maxPrice?: number;
}

/** `GET /collections/{slug}/products` 쿼리 — OpenAPI 문서용 형태(값은 쿼리 문자열) */
export const collectionProductQuerySchema = z.object({
  sort: collectionProductSortSchema.optional().describe("정렬. 생략하면 컬렉션의 기본 정렬"),
  minPrice: z.string().optional().describe("최소 판매가(즉시할인 반영)"),
  maxPrice: z.string().optional().describe("최대 판매가(즉시할인 반영)"),
  page: z.string().optional().describe("페이지 번호 (1부터, 기본 1)"),
  size: z.string().optional().describe("페이지 크기 (기본 20, 최대 60)"),
});

/** 컬렉션 상품 페이지 — 상품 검색과 같은 카드다(판매 중 상품만) */
export const collectionProductPageSchema = pageSchema(productCardSchema);

export type CollectionProductPage = z.infer<typeof collectionProductPageSchema>;

/** `GET /collections` 쿼리 */
export const storefrontCollectionListQuerySchema = z.object({
  page: z.string().optional().describe("페이지 번호 (1부터, 기본 1)"),
  size: z.string().optional().describe("페이지 크기 (기본 20, 최대 100)"),
});
