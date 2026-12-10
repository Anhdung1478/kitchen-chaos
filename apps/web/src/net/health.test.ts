import { describe, expect, it } from "vitest";
import { checkServerHealth } from "./health";

function fakeFetch(respond: () => Promise<Response>): typeof fetch {
  return () => respond();
}

describe("checkServerHealth", () => {
  it("returns 'online' when the server answers 200 { ok: true }", async () => {
    const fetchFn = fakeFetch(async () => Response.json({ ok: true }));
    expect(await checkServerHealth(fetchFn)).toBe("online");
  });

  it("returns 'offline' for a non-2xx status", async () => {
    const fetchFn = fakeFetch(async () => new Response("bad gateway", { status: 502 }));
    expect(await checkServerHealth(fetchFn)).toBe("offline");
  });

  it("returns 'offline' when the body is not { ok: true }", async () => {
    const fetchFn = fakeFetch(async () => Response.json({ ok: false }));
    expect(await checkServerHealth(fetchFn)).toBe("offline");
  });

  it("returns 'offline' when the body is not JSON", async () => {
    const fetchFn = fakeFetch(async () => new Response("<html></html>", { status: 200 }));
    expect(await checkServerHealth(fetchFn)).toBe("offline");
  });

  it("returns 'offline' when the request fails", async () => {
    const fetchFn = fakeFetch(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await checkServerHealth(fetchFn)).toBe("offline");
  });

  it("requests /api/health", async () => {
    let requested = "";
    const fetchFn: typeof fetch = async (input) => {
      requested = String(input);
      return Response.json({ ok: true });
    };
    await checkServerHealth(fetchFn);
    expect(requested).toBe("/api/health");
  });
});
