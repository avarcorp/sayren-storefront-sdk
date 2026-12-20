import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  createStorefrontSession,
  type SessionStorage,
  STOREFRONT_SESSION_KEYS,
} from "../src";

/** Map 기반 인메모리 SessionStorage 어댑터 (앱의 쿠키/localStorage 어댑터 대역) */
function memoryStorage(
  seed?: Record<string, string>,
): SessionStorage & { map: Map<string, string> } {
  const map = new Map<string, string>(Object.entries(seed ?? {}));
  return {
    map,
    get: (key) => map.get(key) ?? null,
    set: (key, value) => {
      map.set(key, value);
    },
    remove: (key) => {
      map.delete(key);
    },
  };
}

function jsonResponse(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });
}

function tokenPairBody(overrides?: Partial<Record<string, unknown>>) {
  return {
    accessToken: "AT1",
    refreshToken: "RT1",
    expiresIn: 3600,
    ...overrides,
  };
}

const BASE = "https://shop.api.example.com/storefront/v1";

afterEach(() => {
  // 테스트 간 navigator stub 누수 방지
  // Node 22+는 전역 navigator가 getter-only라 직접 대입 시 TypeError → vi.stubGlobal로 안전하게 되돌린다.
  vi.unstubAllGlobals();
});

describe("STOREFRONT_SESSION_KEYS", () => {
  it("고유한 저장 키 리터럴을 소유한다", () => {
    expect(STOREFRONT_SESSION_KEYS.accessToken).toBe("sayren.storefront.accessToken");
    expect(STOREFRONT_SESSION_KEYS.refreshToken).toBe("sayren.storefront.refreshToken");
  });
});

describe("createStorefrontSession.login", () => {
  it("POST /auth/login에 X-Store-Code를 싣고, 토큰을 저장·통지한다", async () => {
    const storage = memoryStorage();
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(tokenPairBody()));
    const session = createStorefrontSession({
      baseUrl: BASE,
      storeCode: "acme",
      storage,
      fetch: fetchMock,
    });
    const notified = vi.fn();
    session.subscribe(notified);

    await session.login({ email: "buyer@example.com", password: "pw12345678" });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE}/auth/login`);
    expect((init.headers as Record<string, string>)["x-store-code"]).toBe("acme");
    expect(JSON.parse(init.body as string)).toMatchObject({
      email: "buyer@example.com",
      password: "pw12345678",
    });

    expect(session.accessToken).toBe("AT1");
    expect(session.refreshToken).toBe("RT1");
    expect(storage.get(STOREFRONT_SESSION_KEYS.accessToken)).toBe("AT1");
    expect(storage.get(STOREFRONT_SESSION_KEYS.refreshToken)).toBe("RT1");
    expect(notified).toHaveBeenCalledTimes(1);
  });

  it("비-2xx 응답이면 ApiError(status/code)를 던진다 — 앱이 error.code로 분기 가능", async () => {
    const storage = memoryStorage();
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          meta: {
            status: 401,
            code: "INVALID_CREDENTIALS",
            message: "잘못된 계정",
            isSuccess: false,
          },
          data: null,
          error: {
            code: "INVALID_CREDENTIALS",
            message: "이메일 또는 비밀번호를 확인하십시오",
            traceId: "t-7",
          },
        },
        { status: 401 },
      ),
    );
    const session = createStorefrontSession({ baseUrl: BASE, storage, fetch: fetchMock });

    const error = await session
      .login({ email: "buyer@example.com", password: "wrongpassword" })
      .then(() => null)
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(401);
    expect((error as ApiError).code).toBe("INVALID_CREDENTIALS");
    expect((error as ApiError).message).toBe("이메일 또는 비밀번호를 확인하십시오");
    expect((error as ApiError).traceId).toBe("t-7");
    // 실패 시 토큰을 저장하지 않는다
    expect(session.accessToken).toBeNull();
  });
});

describe("createStorefrontSession.refresh — rotation", () => {
  it("현재 refreshToken으로 POST /auth/token/refresh 후 회전된 토큰을 저장한다", async () => {
    const storage = memoryStorage({
      [STOREFRONT_SESSION_KEYS.accessToken]: "OLD_AT",
      [STOREFRONT_SESSION_KEYS.refreshToken]: "OLD_RT",
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(tokenPairBody({ accessToken: "NEW_AT", refreshToken: "NEW_RT" })),
      );
    const session = createStorefrontSession({ baseUrl: BASE, storage, fetch: fetchMock });

    const ok = await session.refresh();

    expect(ok).toBe(true);
    expect(session.accessToken).toBe("NEW_AT");
    expect(session.refreshToken).toBe("NEW_RT");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE}/auth/token/refresh`);
    expect(JSON.parse(init.body as string)).toEqual({ refreshToken: "OLD_RT" });
  });

  it("refreshToken이 없으면 /auth/token/refresh 호출 없이 false + clear (best-effort 로그아웃만 발생)", async () => {
    const storage = memoryStorage({ [STOREFRONT_SESSION_KEYS.accessToken]: "OLD_AT" });
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}));
    const session = createStorefrontSession({ baseUrl: BASE, storage, fetch: fetchMock });

    expect(await session.refresh()).toBe(false);
    expect(session.accessToken).toBeNull();
    // clear()의 best-effort 로그아웃 외에 /auth/token/refresh로는 나가지 않는다
    for (const call of fetchMock.mock.calls) {
      expect((call[0] as string).endsWith("/auth/token/refresh")).toBe(false);
    }
  });

  it("갱신 실패 시 세션을 clear하고 false", async () => {
    const storage = memoryStorage({
      [STOREFRONT_SESSION_KEYS.accessToken]: "OLD_AT",
      [STOREFRONT_SESSION_KEYS.refreshToken]: "OLD_RT",
    });
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        {
          meta: { status: 401, code: "INVALID_GRANT", message: "만료됨", isSuccess: false },
          data: null,
          error: { code: "INVALID_GRANT", message: "만료됨" },
        },
        { status: 401 },
      ),
    );
    const notified = vi.fn();
    const session = createStorefrontSession({ baseUrl: BASE, storage, fetch: fetchMock });
    session.subscribe(notified);

    expect(await session.refresh()).toBe(false);
    expect(session.accessToken).toBeNull();
    expect(session.refreshToken).toBeNull();
    expect(notified).toHaveBeenCalled();
  });
});

describe("createStorefrontSession.refresh — 동시성 & 탭 직렬화", () => {
  it("동시 다발 refresh는 네트워크 1회만 (single-flight)", async () => {
    const storage = memoryStorage({
      [STOREFRONT_SESSION_KEYS.accessToken]: "OLD_AT",
      [STOREFRONT_SESSION_KEYS.refreshToken]: "OLD_RT",
    });
    let resolveFetch: (r: Response) => void = () => {};
    const fetchMock = vi.fn().mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );
    const session = createStorefrontSession({ baseUrl: BASE, storage, fetch: fetchMock });

    const p1 = session.refresh();
    const p2 = session.refresh();
    const p3 = session.refresh();
    resolveFetch(jsonResponse(tokenPairBody({ accessToken: "NEW_AT", refreshToken: "NEW_RT" })));
    const results = await Promise.all([p1, p2, p3]);

    expect(results).toEqual([true, true, true]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("navigator.locks가 있으면 락 콜백으로 회전을 직렬화한다", async () => {
    const storage = memoryStorage({
      [STOREFRONT_SESSION_KEYS.accessToken]: "OLD_AT",
      [STOREFRONT_SESSION_KEYS.refreshToken]: "OLD_RT",
    });
    const lockRequest = vi.fn(async (_name: string, cb: () => Promise<boolean>) => await cb());
    vi.stubGlobal("navigator", { locks: { request: lockRequest } });
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(tokenPairBody({ accessToken: "NEW_AT", refreshToken: "NEW_RT" })),
      );
    const session = createStorefrontSession({ baseUrl: BASE, storage, fetch: fetchMock });

    expect(await session.refresh()).toBe(true);
    expect(lockRequest).toHaveBeenCalledTimes(1);
    const [lockName] = lockRequest.mock.calls[0] as [string, unknown];
    expect(lockName).toBe(STOREFRONT_SESSION_KEYS.refreshToken);
    expect(session.accessToken).toBe("NEW_AT");
  });

  it("다른 탭이 이미 회전했으면(락 진입 시 세션 변경) refresh 소비 없이 true", async () => {
    const storage = memoryStorage({
      [STOREFRONT_SESSION_KEYS.accessToken]: "OLD_AT",
      [STOREFRONT_SESSION_KEYS.refreshToken]: "OLD_RT",
    });
    const fetchMock = vi.fn();
    // 락 콜백 실행 직전에 다른 탭이 세션을 회전시킨 상황을 재현
    vi.stubGlobal("navigator", {
      locks: {
        request: async (_name: string, cb: () => Promise<boolean>) => {
          storage.set(STOREFRONT_SESSION_KEYS.accessToken, "OTHER_TAB_AT");
          return cb();
        },
      },
    });
    const session = createStorefrontSession({ baseUrl: BASE, storage, fetch: fetchMock });

    expect(await session.refresh()).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    // 내 refresh 토큰은 소비되지 않았다
    expect(storage.get(STOREFRONT_SESSION_KEYS.refreshToken)).toBe("OLD_RT");
  });
});

describe("createStorefrontSession — accessToken/refreshToken getters", () => {
  it("저장된 값을 그대로 반영한다", () => {
    const storage = memoryStorage({
      [STOREFRONT_SESSION_KEYS.accessToken]: "AT",
      [STOREFRONT_SESSION_KEYS.refreshToken]: "RT",
    });
    const session = createStorefrontSession({ baseUrl: BASE, storage });

    expect(session.accessToken).toBe("AT");
    expect(session.refreshToken).toBe("RT");
  });
});

describe("createStorefrontSession.userinfo", () => {
  it("토큰이 없으면 null (네트워크 없이)", async () => {
    const storage = memoryStorage();
    const fetchMock = vi.fn();
    const session = createStorefrontSession({ baseUrl: BASE, storage, fetch: fetchMock });

    expect(await session.userinfo()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("토큰이 있으면 GET /me를 Bearer로 호출해 Member를 반환한다", async () => {
    const storage = memoryStorage({ [STOREFRONT_SESSION_KEYS.accessToken]: "AT1" });
    const member = {
      memberId: "M1",
      email: "buyer@example.com",
      name: "구매자",
      phone: null,
      point: 0,
      marketingAgreed: false,
      joinedAt: "2026-01-01T00:00:00.000Z",
      reconsentRequired: false,
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(member));
    const session = createStorefrontSession({
      baseUrl: BASE,
      storeCode: "acme",
      storage,
      fetch: fetchMock,
    });

    const result = await session.userinfo();

    expect(result).toEqual(member);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE}/me`);
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer AT1");
    expect((init.headers as Record<string, string>)["x-store-code"]).toBe("acme");
  });
});

describe("createStorefrontSession.clear", () => {
  it("키를 제거하고 best-effort 로그아웃을 시도하며 통지한다", async () => {
    const storage = memoryStorage({
      [STOREFRONT_SESSION_KEYS.accessToken]: "AT1",
      [STOREFRONT_SESSION_KEYS.refreshToken]: "RT1",
    });
    const fetchMock = vi.fn().mockRejectedValue(new Error("network down"));
    const notified = vi.fn();
    const session = createStorefrontSession({ baseUrl: BASE, storage, fetch: fetchMock });
    session.subscribe(notified);

    // 로그아웃 네트워크 실패가 clear() 밖으로 던져지지 않아야 한다
    expect(() => session.clear()).not.toThrow();

    expect(storage.get(STOREFRONT_SESSION_KEYS.accessToken)).toBeNull();
    expect(storage.get(STOREFRONT_SESSION_KEYS.refreshToken)).toBeNull();
    expect(notified).toHaveBeenCalledTimes(1);
    // 마이크로태스크가 흐를 시간을 준다 (fire-and-forget 로그아웃 호출 확인)
    await Promise.resolve();
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE}/auth/logout`);
  });
});
