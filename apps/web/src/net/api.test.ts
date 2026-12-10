import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "./api";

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

  it("builds the match history query string", async () => {
    const { api, fetchFn } = client(() => Response.json({ matches: [], nextCursor: null }));
    const result = await api.listMatches({ cursor: "abc", limit: 5 });
    expect(result).toEqual({ ok: true, data: { matches: [], nextCursor: null } });
    expect(fetchFn.mock.calls[0]?.[0]).toBe("/api/matches?cursor=abc&limit=5");
  });
});
