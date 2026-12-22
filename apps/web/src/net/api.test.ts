import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "./protocol";
import { createApiClient, setUnauthorizedHandler } from "./api";

const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "chef_one",
  displayName: "Chef One",
  chefId: "tomato",
};

function client(respond: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const fetchFn = vi.fn((url: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(respond(String(url), init ?? {})),
  );
  return { api: createApiClient(fetchFn as unknown as typeof fetch), fetchFn };
}

describe("api client", () => {
  it("sends same-origin JSON requests and returns the validated body", async () => {
    const { api, fetchFn } = client(() => Response.json({ user: USER }, { status: 201 }));
    const result = await api.register({
      username: "chef_one",
      email: "a@b.co",
      password: "hunter2hunter2",
    });
    expect(result).toEqual({ ok: true, data: { user: USER } });
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe("/api/auth/register");
    expect(init?.method).toBe("POST");
    expect(init?.credentials).toBe("same-origin");
    expect(init?.headers).toMatchObject({
      accept: "application/json",
      "content-type": "application/json",
    });
  });

  it("maps an error body to code and status", async () => {
    const { api } = client(() =>
      Response.json({ error: { code: "username_taken", message: "taken" } }, { status: 409 }),
    );
    expect(await api.login({ identifier: "x", password: "y" })).toEqual({
      ok: false,
      status: 409,
      code: "username_taken",
      fields: {},
    });
  });

  it("keeps field errors", async () => {
    const { api } = client(() =>
      Response.json(
        { error: { code: "validation", message: "bad", fields: { password: "too_short" } } },
        { status: 400 },
      ),
    );
    const result = await api.register({ username: "chef_one", email: "a@b.co", password: "x" });
    expect(result).toMatchObject({ ok: false, status: 400, fields: { password: "too_short" } });
  });

  it("reports a thrown fetch as network", async () => {
    const { api } = client(() => {
      throw new TypeError("fetch failed");
    });
    expect(await api.me()).toEqual({ ok: false, status: 0, code: "network", fields: {} });
  });

  it("reports a non-error body on a failure status as unknown", async () => {
    const { api } = client(() => new Response("<html>", { status: 502 }));
    expect(await api.me()).toMatchObject({ ok: false, status: 502, code: "unknown" });
  });

  it("treats a success body that fails validation as an error", async () => {
    const { api } = client(() => Response.json({ user: { id: "nope" } }));
    expect(await api.me()).toMatchObject({ ok: false, status: 200, code: "unknown" });
  });

  it("gives data null for 204", async () => {
    const { api } = client(() => new Response(null, { status: 204 }));
    expect(await api.logout()).toEqual({ ok: true, data: null });
  });

  it("asks for a reset code, verifies it and confirms, without reporting a 401", async () => {
    const unauthorized = vi.fn();
    setUnauthorizedHandler(unauthorized);
    const { api, fetchFn } = client((url) =>
      url.endsWith("/request")
        ? Response.json({}, { status: 202 })
        : url.endsWith("/verify")
          ? Response.json({ resetToken: "tok" })
          : new Response(null, { status: 204 }),
    );
    expect(await api.requestPasswordReset({ email: "a@b.co", language: "vi" })).toEqual({
      ok: true,
      data: {},
    });
    expect(await api.verifyPasswordReset({ email: "a@b.co", code: "012345" })).toEqual({
      ok: true,
      data: { resetToken: "tok" },
    });
    expect(await api.confirmPasswordReset({ resetToken: "tok", newPassword: "pw" })).toEqual({
      ok: true,
      data: null,
    });
    expect(fetchFn.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      ["/api/auth/password-reset/request", "POST"],
      ["/api/auth/password-reset/verify", "POST"],
      ["/api/auth/password-reset/confirm", "POST"],
    ]);
    const failing = client(() =>
      Response.json({ error: { code: "unauthorized", message: "x" } }, { status: 401 }),
    );
    await failing.api.requestPasswordReset({ email: "a@b.co", language: "en" });
    await failing.api.verifyPasswordReset({ email: "a@b.co", code: "1" });
    await failing.api.confirmPasswordReset({ resetToken: "tok", newPassword: "pw" });
    expect(unauthorized).not.toHaveBeenCalled();
    setUnauthorizedHandler(null);
  });

  it("builds the match history query string", async () => {
    const { api, fetchFn } = client(() => Response.json({ matches: [], nextCursor: null }));
    const result = await api.listMatches({ cursor: "abc", limit: 5 });
    expect(result).toEqual({ ok: true, data: { matches: [], nextCursor: null } });
    expect(fetchFn.mock.calls[0]?.[0]).toBe("/api/matches?cursor=abc&limit=5");
  });

  it.each([403, 413])("maps %i to its error code", async (status) => {
    const { api } = client(() =>
      Response.json({ error: { code: "forbidden_origin", message: "x" } }, { status }),
    );
    expect(await api.putSettings(DEFAULT_SETTINGS)).toMatchObject({
      ok: false,
      status,
      code: "forbidden_origin",
    });
  });

  it("reads a numeric Retry-After on 429 and ignores other values", async () => {
    const body = { error: { code: "too_many_attempts", message: "x" } };
    const a = client(() => Response.json(body, { status: 429, headers: { "retry-after": "30" } }));
    expect(await a.api.login({ identifier: "x", password: "y" })).toMatchObject({
      code: "too_many_attempts",
      retryAfterSeconds: 30,
    });
    const b = client(() =>
      Response.json(body, { status: 429, headers: { "retry-after": "soon" } }),
    );
    expect(await b.api.login({ identifier: "x", password: "y" })).not.toHaveProperty(
      "retryAfterSeconds",
    );
  });

  describe("unauthorized handler", () => {
    const unauthorized = () =>
      Response.json({ error: { code: "unauthorized", message: "x" } }, { status: 401 });

    it("is called on a 401 from a protected route", async () => {
      const handler = vi.fn();
      setUnauthorizedHandler(handler);
      const { api } = client(unauthorized);
      await api.putSettings(DEFAULT_SETTINGS);
      await api.getProfile();
      expect(handler).toHaveBeenCalledTimes(2);
      setUnauthorizedHandler(null);
    });

    it("is not called for login, register or me", async () => {
      const handler = vi.fn();
      setUnauthorizedHandler(handler);
      const { api } = client(unauthorized);
      await api.login({ identifier: "x", password: "y" });
      await api.register({ username: "chef_one", email: "a@b.co", password: "pw" });
      await api.me();
      expect(handler).not.toHaveBeenCalled();
      setUnauthorizedHandler(null);
    });
  });
});
