import * as z from "zod";
import { orderItemStatusSchema } from "./common";

/**
 * 커머스 플로우 — 구매자가 보는 주문상품의 지금 상태와 할 수 있는 행동. 화면은 이 값만 그리고 상태 이름(`key`)으로
 * 분기하지 않는다. 행동 키·필드 키·꺼진 이유는 열린 문자열이다(모르는 값도 파싱한다). 공개 상태(`coreStatus`)만 닫힌 값이다.
 */

export const flowInputFieldSchema = z.object({
  key: z.string(),
  type: z
    .string()
    .describe(
      "text · textarea · number · select · radio · checkbox · boolean · date · datetime · image (늘어날 수 있다). 값: checkbox는 고른 선택지 배열, boolean은 참거짓(필수면 true), date는 `YYYY-MM-DD`, datetime은 오프셋 있는 ISO 8601, image는 https 주소 배열",
    ),
  required: z.boolean(),
  label: z.string(),
  placeholder: z.string().optional().describe("입력 안내"),
  maxLength: z.number().int().optional(),
  maxFiles: z.number().int().optional(),
  options: z
    .array(
      z.union([
        z.string(),
        z.number(),
        z.object({ value: z.string(), label: z.string() }).describe("값과 보여 줄 이름"),
      ]),
    )
    .optional()
    .describe("고르는 형식의 선택지. 값만 있거나 값·이름 쌍이다(보낼 때는 값)"),
  when: z
    .object({ key: z.string(), in: z.array(z.string()) })
    .optional()
    .describe("다른 칸(`key`)의 값이 `in` 중 하나일 때만 보이고 받는 칸. 없으면 늘 받는다"),
});
export type FlowInputField = z.infer<typeof flowInputFieldSchema>;

export const flowActionSchema = z.object({
  key: z.string(),
  label: z.string().describe("버튼에 쓸 이름"),
  labelKey: z
    .string()
    .optional()
    .describe(
      "이름이 흐름 문구면 그 문구 key(`<노드>.<행동>.label`). 이름은 요청 언어로 번역된 값이다. 플랫폼 기본 이름(취소 요청 등)이면 없다",
    ),
  mode: z.enum(["INSTANT", "REQUEST", "VIEW"]),
  enabled: z.boolean(),
  disabled: z.object({ reason: z.string(), message: z.string().optional() }).optional(),
  availableUntil: z.string().optional().describe("이 시각까지만 할 수 있다(ISO 8601)"),
  subflow: z
    .string()
    .optional()
    .describe(
      "취소·반품·교환 요청처럼 하위 플로우를 시작하는 행동. 지금은 클레임 API(`POST /me/order-items/{id}/claims`)로 실행한다",
    ),
  input: z.array(flowInputFieldSchema).optional().describe("받는 입력 폼"),
  partialQuantity: z.union([z.boolean(), z.literal("UNIT")]).optional(),
});
export type FlowAction = z.infer<typeof flowActionSchema>;

/** 커스텀 필드 값 — 문자열(날짜·일시는 ISO 8601)·숫자·참거짓·null, 수량 단위 필드는 문자열 배열 */
export const flowFieldValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(z.string()),
]);
export type FlowFieldValue = z.infer<typeof flowFieldValueSchema>;

export const flowStateSchema = z.object({
  key: z.string(),
  label: z.string().describe("구매자에게 보여 줄 상태 이름"),
  labelKey: z
    .string()
    .optional()
    .describe("상태 이름의 문구 key(`<노드>.label`). 이름은 요청 언어로 번역된 값이다"),
  coreStatus: orderItemStatusSchema.optional(),
  message: z.string().optional().describe("구매자 안내문"),
  messageKey: z.string().optional().describe("안내문의 문구 key(`<노드>.message`)"),
  enteredAt: z.string(),
  deadlineAt: z.string().optional().describe("가장 가까운 기한(ISO 8601)"),
  attachments: z
    .array(z.string())
    .optional()
    .describe("가장 최근 행동이 붙인 첨부 주소(시안 등). 없으면 생략"),
  earlierAttachments: z
    .array(z.string())
    .optional()
    .describe(
      "앞 상태에서 붙인 첨부(수정 요청 뒤의 이전 시안 등). 다음 첨부가 오면 바뀐다. 없으면 생략",
    ),
  inputs: z
    .object({
      by: z.string().describe("적은 사람 — seller · buyer"),
      values: z.array(
        z.object({
          key: z.string(),
          label: z.string(),
          type: z.string(),
          value: z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]),
          display: z
            .string()
            .optional()
            .describe(
              "화면에 보일 값 — 이름 붙인 선택지(`{ value, label }`)면 이름. 없으면 `value`를 그대로 보인다",
            ),
        }),
      ),
    })
    .optional()
    .describe("이 상태로 오게 한 행동의 입력값(수정 내용 등). 없으면 생략"),
  progress: z.boolean().optional(),
  fields: z.record(z.string(), flowFieldValueSchema).describe("구매자 공개 범위의 커스텀 필드"),
});
export type FlowState = z.infer<typeof flowStateSchema>;

/**
 * 주문상품의 지금 단계 — 구매자 화면이 흐름 구조를 몰라도 그릴 수 있게 서버가 정리한 값이다. `type`으로 화면 모양을 고르고,
 * `actions`(입력 칸 포함)로 버튼·폼을 그린다. 판정은 서버다.
 */
export const ORDER_STEP_TYPES = [
  "BUYER_ACTION",
  "SELLER_PROCESSING",
  "IN_DELIVERY",
  "DELIVERED",
  "COMPLETED",
  "CANCELED",
  "CLAIM_IN_PROGRESS",
] as const;

export const orderStepSchema = z.object({
  type: z
    .string()
    .describe(
      "BUYER_ACTION 구매자 확인·입력 필요 · SELLER_PROCESSING 판매자 처리 중 · IN_DELIVERY 배송 중 · DELIVERED 배송·제공 완료 · " +
        "COMPLETED 구매확정 · CANCELED 취소 · CLAIM_IN_PROGRESS 취소·반품·교환 처리 중. 값이 늘어날 수 있다(모르는 값은 SELLER_PROCESSING처럼 보인다)",
    ),
  label: z.string().describe("지금 상태 이름(구매자용)"),
  labelKey: z.string().optional().describe("상태 이름의 문구 key(`flowState.labelKey`와 같다)"),
  message: z.string().optional().describe("판매자가 둔 안내문"),
  messageKey: z.string().optional().describe("안내문의 문구 key(`flowState.messageKey`와 같다)"),
  deadlineAt: z.string().optional().describe("가장 가까운 기한(ISO 8601)"),
  attachments: z.array(z.string()).optional().describe("판매자가 올린 자료(시안 등)"),
  earlierAttachments: z
    .array(z.string())
    .optional()
    .describe("앞 단계에서 올린 자료(수정 요청 뒤의 이전 시안 등)"),
  inputs: flowStateSchema.shape.inputs,
  actions: z
    .array(flowActionSchema)
    .describe(
      "이 단계에서 구매자가 할 행동(입력 칸 포함). `BUYER_ACTION`이면 하나 이상이다. 취소·반품 요청·구매확정은 `actions`(주문상품)에 있다",
    ),
  claimable: z
    .array(
      z.object({
        action: z
          .enum(["CANCEL", "CANCEL_REQUEST", "RETURN_REQUEST", "EXCHANGE_REQUEST"])
          .describe(
            "CANCEL 바로 취소 · CANCEL_REQUEST 취소 요청(판매자 확인) · RETURN_REQUEST 반품 요청 · EXCHANGE_REQUEST 교환 요청",
          ),
        until: z
          .string()
          .optional()
          .describe("이 시각까지만 신청할 수 있다(ISO 8601). 없으면 이 단계 동안"),
      }),
    )
    .optional()
    .default([])
    .describe(
      "지금 신청할 수 있는 취소·반품·교환 — 흐름 노드의 권한 표가 정한다. 화면은 이 목록으로 「지금 취소할 수 있습니다」 같은 안내를 그린다. 진행 중 클레임이 있으면 빈 목록",
    ),
  data: z
    .object({
      delivery: z
        .object({
          carrierName: z.string().nullable(),
          trackingNumber: z.string().nullable(),
          trackingUrl: z.string().nullable(),
          dispatchedAt: z.string(),
        })
        .optional()
        .describe("`IN_DELIVERY` — 발송 정보"),
    })
    .optional()
    .describe("단계별 부가 정보. 없으면 생략"),
});
export type OrderStep = z.infer<typeof orderStepSchema>;

export const flowActionRequestSchema = z.object({
  input: z.record(z.string(), z.unknown()).optional(),
});
export type FlowActionRequest = z.infer<typeof flowActionRequestSchema>;

/** 비회원 행동 — 비회원 주문 조회와 같은 확인(연락처·주문 조회 비밀번호)을 함께 보낸다 */
export const guestFlowActionRequestSchema = flowActionRequestSchema.extend({
  phone: z.string(),
  orderPassword: z.string(),
});
export type GuestFlowActionRequest = z.infer<typeof guestFlowActionRequestSchema>;

export const flowActionResultSchema = z.object({
  status: z.literal("COMPLETED"),
  flowState: flowStateSchema,
  actions: z.array(flowActionSchema),
  affectedOrderItemIds: z.array(z.string()),
  claim: z
    .object({
      claimId: z.string(),
      claimNo: z.string().nullable(),
      approved: z
        .boolean()
        .optional()
        .default(false)
        .describe(
          "즉시 취소(권한 방식 INSTANT)라 판매자 승인 없이 취소·환불했다. 서버는 항상 싣는다",
        ),
    })
    .optional()
    .describe(
      "취소·반품·교환 행동(하위 플로우 `core.claim.*`)이 접수한 클레임. 클레임 API(`POST /me/order-items/{id}/claims`)와 같은 접수다. 다른 행동은 생략",
    ),
});
export type FlowActionResult = z.infer<typeof flowActionResultSchema>;

/**
 * 주문 전체 행동 결과 — 같은 행동을 주문의 주문상품마다 실행한다. 한 주문상품의 실패가 다른 주문상품을 되돌리지 않는다(부분 실행).
 * 묶음 진행이면 한 번 실행이 묶음의 주문상품을 함께 움직인다(COMPLETED로 함께 나온다). 그 행동이 없는 주문상품은 SKIPPED다
 */
export const orderFlowActionResultSchema = z.object({
  orderId: z.string(),
  key: z.string(),
  results: z.array(
    z.object({
      orderItemId: z.string(),
      status: z
        .enum(["COMPLETED", "SKIPPED", "FAILED"])
        .describe(
          "COMPLETED 실행 · SKIPPED 이 주문상품에는 그 행동이 없다 · FAILED 실행하다 거절됐다",
        ),
      reason: z
        .string()
        .optional()
        .describe(
          "SKIPPED·FAILED의 이유 — 꺼진 이유(EXPIRED·CONDITION·NOT_IN_STATE) 또는 오류 코드",
        ),
      message: z.string().optional(),
    }),
  ),
});
export type OrderFlowActionResult = z.infer<typeof orderFlowActionResultSchema>;
