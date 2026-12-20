import * as z from "zod";

/** 표준 엔벨로프의 $.error 상세 */
export const errorDetailSchema = z.object({
  code: z.string(),
  message: z.string(),
  traceId: z.string().optional(),
  /**
   * 이 에러 코드를 설명하는 문서 URL(선택). 서버가 코드별 매핑을 가진 코드에만 실린다 —
   * 없으면 필드가 아예 없으므로 소비측은 있을 때만 쓴다
   */
  docs: z.url().optional().catch(undefined),
  /**
   * 에러 코드별 보조 데이터(선택). 예: 관리 API `LIVE_GATE_NOT_MET`의
   * `{ conditions: LiveGateCondition[] }`. 형태는 에러 코드마다 다르므로 소비측이 코드별 스키마로 다시 파싱한다
   */
  details: z.record(z.string(), z.unknown()).optional().catch(undefined),
});

/** 표준 응답 엔벨로프 — $.meta / $.data / $.error */
export const envelopeSchema = z.object({
  meta: z.object({
    status: z.number(),
    code: z.string(),
    message: z.string(),
    isSuccess: z.boolean(),
  }),
  data: z.unknown().optional(),
  /** 구형 필드 — data로 개명되기 전 응답과의 전환기 호환 */
  content: z.unknown().optional(),
  error: errorDetailSchema.nullable(),
});

export type ApiErrorBody = z.infer<typeof errorDetailSchema>;

/** 표준 엔벨로프면 $.data(구형 $.content)를, 아니면(평면 응답) 본문 전체를 반환 */
export function unwrapData(json: unknown): unknown {
  const envelope = envelopeSchema.safeParse(json);
  if (!envelope.success) return json;
  return envelope.data.data ?? envelope.data.content ?? null;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly traceId?: string,
    public readonly body?: unknown,
    /** 엔벨로프 `$.error.details` — 에러 코드별 보조 데이터. 없으면 undefined */
    public readonly details?: Record<string, unknown>,
    /** 엔벨로프 `$.error.docs` — 이 에러 코드를 설명하는 문서 URL. 매핑이 없으면 undefined */
    public readonly docs?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * 비-2xx 응답 본문(raw JSON)을 표준 ApiError로 변환한다 — http 클라이언트와 session 매니저가
 * **동일한 에러 형태**(status·code·message·traceId)를 던지도록 하는 단일 원천.
 * 표준 엔벨로프($.error) 우선, 구형 평면 에러({ code, message })는 폴백.
 */
export function toApiError(status: number, raw: unknown): ApiError {
  const envelope = envelopeSchema.safeParse(raw);
  const detail = envelope.success
    ? envelope.data.error
    : (errorDetailSchema.safeParse(raw).data ?? null);
  if (detail) {
    return new ApiError(
      status,
      detail.code,
      detail.message,
      detail.traceId,
      raw,
      detail.details,
      detail.docs,
    );
  }
  return new ApiError(status, "UNKNOWN", `HTTP ${status}`, undefined, raw);
}

/**
 * 경로 템플릿 태그 — 보간 값(경로 파라미터)마다 encodeURIComponent를 적용한다.
 * `/`·`?`·`#` 등이 섞인 id가 다른 경로·쿼리로 해석되지 않게 한다. 예: path`/payments/${id}`
 * (store-sdk `path`와 같은 구현)
 */
export function path(strings: TemplateStringsArray, ...params: Array<string | number>): string {
  return strings.reduce(
    (acc, part, i) => acc + part + (i < params.length ? encodeURIComponent(String(params[i])) : ""),
    "",
  );
}

export type TokenSource = string | null | undefined | (() => string | null | undefined);

export function resolveToken(source: TokenSource): string | null {
  const value = typeof source === "function" ? source() : source;
  return value ?? null;
}

export interface HttpOptions {
  baseUrl: string;
  fetch?: typeof globalThis.fetch;
  headers?: () => Record<string, string>;
  onResponse?: (response: Response) => void;
  /**
   * 401 시 호출 — 세션을 갱신하고 true면 요청을 **1회 재시도**한다(headers 콜백이 새 토큰을 읽는다).
   * false거나 재시도 후에도 401이면 onUnauthorized로 넘어간다.
   */
  refresh?: () => Promise<boolean>;
  /** 복구 불가능한 401(갱신 실패/재시도 후에도 401) 시 호출 — 재로그인 유도용 */
  onUnauthorized?: () => void;
}

export type Query = Record<string, string | number | boolean | undefined>;

export function buildQuery(query?: Query): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export interface RequestOptions {
  query?: Query;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface Http {
  request<T>(
    method: string,
    path: string,
    schema: z.ZodType<T>,
    options?: RequestOptions,
  ): Promise<T>;
  requestVoid(method: string, path: string, options?: RequestOptions): Promise<void>;
}

/** 운영 스토어프론트 API 주소(버전 경로 포함) — 클라이언트·인증·분석·세션의 `baseUrl` 기본값. 개발·로컬에서만 지정한다 */
export const SAYREN_STOREFRONT_API_BASE_URL = "https://api.sayren.io/storefront/v1";

export function createHttp(options: HttpOptions): Http {
  // 주입이 없으면 부를 때마다 지금의 전역 fetch를 쓴다 — 클라이언트를 만든 뒤 fetch를 감싸는 도구(MSW·계측)도 적용된다
  const fetchFn: typeof globalThis.fetch =
    options.fetch ?? ((input, init) => globalThis.fetch(input, init));

  async function send(
    method: string,
    path: string,
    request?: RequestOptions,
    retried = false,
  ): Promise<Response> {
    const url = `${options.baseUrl}${path}${buildQuery(request?.query)}`;
    const headers: Record<string, string> = {
      ...(request?.body !== undefined ? { "content-type": "application/json" } : {}),
      ...options.headers?.(),
      ...request?.headers,
    };
    const response = await fetchFn(url, {
      method,
      headers,
      body: request?.body !== undefined ? JSON.stringify(request.body) : undefined,
    });
    options.onResponse?.(response);
    // 401 → 세션 갱신 후 1회 재시도. headers 콜백이 갱신된 토큰을 읽으므로 재시도는 새 토큰으로 나간다.
    if (response.status === 401 && !retried && options.refresh) {
      if (await options.refresh()) return send(method, path, request, true);
    }
    if (!response.ok) {
      if (response.status === 401) options.onUnauthorized?.();
      const raw = await response.json().catch(() => null);
      throw toApiError(response.status, raw);
    }
    return response;
  }

  return {
    async request<T>(
      method: string,
      path: string,
      schema: z.ZodType<T>,
      request?: RequestOptions,
    ): Promise<T> {
      const response = await send(method, path, request);
      const json: unknown = await response.json();
      return schema.parse(unwrapData(json));
    },
    async requestVoid(method: string, path: string, request?: RequestOptions): Promise<void> {
      await send(method, path, request);
    },
  };
}
