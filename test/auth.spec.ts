import { describe, expect, it, vi } from "vitest";
import { createStorefrontAuth, IdpCallbackError } from "../src/auth";

function envelope(data: unknown, status = 200): Response {
  return new Response(
    JSON.stringify({
      meta: { status, code: "OK", message: "", isSuccess: status < 400 },
      data,
      error: null,
    }),
    { status, headers: { "content-type": "application/json" } },
  );
}

const tokens = { accessToken: "at", refreshToken: "rt", expiresIn: 1800 };

describe("createStorefrontAuth", () => {
  it("anonymous()는 상점 코드를 실어 익명 세션을 발급받는다", async () => {
    const fetch = vi.fn(async () =>
      envelope({ cartToken: "ct_1", expiresAt: "2026-10-24T00:00:00.000Z" }, 201),
    );
    const auth = createStorefrontAuth({
      baseUrl: "https://api.test/storefront/v1",
      storeCode: "shop",
      fetch,
    });

    await expect(auth.anonymous()).resolves.toEqual({
      cartToken: "ct_1",
      expiresAt: "2026-10-24T00:00:00.000Z",
    });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.test/storefront/v1/auth/anonymous");
    expect(init.method).toBe("POST");
    expect(new Headers(init.headers).get("x-store-code")).toBe("shop");
  });

  it("session()은 cartToken을 실어 로그인하고 토큰 쌍을 돌려준다", async () => {
    const fetch = vi.fn(async () => envelope(tokens));
    const auth = createStorefrontAuth({
      baseUrl: "https://api.test/storefront/v1",
      storeCode: "shop",
      fetch,
    });

    await expect(
      auth.session({ email: "a@example.com", password: "pw", cartToken: "ct_1" }),
    ).resolves.toEqual(tokens);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.test/storefront/v1/auth/login");
    expect(JSON.parse(String(init.body))).toEqual({
      email: "a@example.com",
      password: "pw",
      cartToken: "ct_1",
    });
  });

  it("signOut()은 액세스 토큰으로 로그아웃을 호출한다", async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 204 }));
    const auth = createStorefrontAuth({
      baseUrl: "https://api.test/storefront/v1",
      storeCode: "shop",
      fetch,
    });

    await auth.signOut("at");
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.test/storefront/v1/auth/logout");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer at");
  });

  it("signOut()은 만료된 액세스 토큰(401)이면 성공으로 본다", async () => {
    const fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            meta: { status: 401, code: "UNAUTHORIZED", message: "", isSuccess: false },
            data: null,
            error: { code: "UNAUTHORIZED", message: "만료" },
          }),
          { status: 401, headers: { "content-type": "application/json" } },
        ),
    );
    const auth = createStorefrontAuth({
      baseUrl: "https://api.test/storefront/v1",
      storeCode: "shop",
      fetch,
    });
    await expect(auth.signOut("expired")).resolves.toBeUndefined();
  });

  it("withdraw()는 액세스 토큰과 비밀번호로 탈퇴를 호출하고, 막히면 details를 준다", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            meta: { status: 409, code: "WITHDRAWAL_BLOCKED", message: "", isSuccess: false },
            data: null,
            error: {
              code: "WITHDRAWAL_BLOCKED",
              message: "진행 중",
              details: { inProgressOrderItems: 1, openClaims: 0, pendingPayments: 0 },
            },
          }),
          { status: 409, headers: { "content-type": "application/json" } },
        ),
      );
    const auth = createStorefrontAuth({
      baseUrl: "https://api.test/storefront/v1",
      storeCode: "shop",
      fetch,
    });

    await auth.withdraw("at", { password: "pw" });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.test/storefront/v1/auth/withdraw");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer at");
    expect(JSON.parse(String(init.body))).toEqual({ password: "pw" });

    await expect(auth.withdraw("at", { password: "pw" })).rejects.toMatchObject({
      status: 409,
      code: "WITHDRAWAL_BLOCKED",
      details: { inProgressOrderItems: 1 },
    });
  });

  it("requestPasswordReset는 /auth/password-reset에 이메일·복귀 주소를 보낸다(204 본문 없음)", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 204 }));
    const auth = createStorefrontAuth({
      baseUrl: "https://api.test/storefront/v1",
      storeCode: "shop",
      fetch,
    });
    await auth.requestPasswordReset({
      email: "buyer@example.com",
      successUrl: "https://shop.example.com/login",
    });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.test/storefront/v1/auth/password-reset");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      email: "buyer@example.com",
      successUrl: "https://shop.example.com/login",
    });
  });

  it("idp()는 PKCE(S256)·state를 만들어 authorize를 부르고, verifier를 돌려준다", async () => {
    const fetch = vi.fn(async () =>
      envelope({ url: "https://kauth.kakao.com/oauth/authorize?x=1" }),
    );
    const auth = createStorefrontAuth({
      baseUrl: "https://api.test/storefront/v1",
      storeCode: "shop",
      fetch,
    });
    const started = await auth.idp("kakao", { redirectUri: "https://shop.test/auth/callback" });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.test/storefront/v1/auth/idp/kakao/authorize");
    const body = JSON.parse(String(init.body));
    expect(body.state).toBe(started.state);
    const digest = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(started.codeVerifier)),
    );
    const expected = btoa(String.fromCharCode(...digest))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(body.codeChallenge).toBe(expected);
    expect(started.codeVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(started.url).toContain("kauth.kakao.com");
  });

  it("idpCallback()은 state가 다르거나 취소면 호출 없이 IdpCallbackError", async () => {
    const fetch = vi.fn(async () => envelope(tokens));
    const auth = createStorefrontAuth({
      baseUrl: "https://api.test/storefront/v1",
      storeCode: "shop",
      fetch,
    });
    const base = { codeVerifier: "v".repeat(43), expectedState: "s1" };
    await expect(auth.idpCallback({ ...base, code: "c", state: "other" })).rejects.toMatchObject({
      reason: "state_mismatch",
    });
    await expect(
      auth.idpCallback({ ...base, code: null, state: "s1", error: "access_denied" }),
    ).rejects.toBeInstanceOf(IdpCallbackError);
    expect(fetch).not.toHaveBeenCalled();

    await expect(
      auth.idpCallback({ ...base, code: "c", state: "s1", cartToken: "ct" }),
    ).resolves.toEqual(tokens);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.test/storefront/v1/auth/idp/token");
    expect(JSON.parse(String(init.body))).toEqual({
      code: "c",
      codeVerifier: "v".repeat(43),
      cartToken: "ct",
    });
  });

  it("실패는 ApiError로 올린다", async () => {
    const fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            meta: { status: 404, code: "STORE_NOT_FOUND", message: "", isSuccess: false },
            data: null,
            error: { code: "STORE_NOT_FOUND", message: "상점 없음" },
          }),
          { status: 404, headers: { "content-type": "application/json" } },
        ),
    );
    const auth = createStorefrontAuth({
      baseUrl: "https://api.test/storefront/v1",
      storeCode: "shop",
      fetch,
    });
    await expect(auth.anonymous()).rejects.toMatchObject({ status: 404, code: "STORE_NOT_FOUND" });
  });
});
