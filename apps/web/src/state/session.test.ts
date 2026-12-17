import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLanguage } from "../i18n/language";
import { DEFAULT_SETTINGS, useSettings } from "./settings";
import { useSession } from "./session";

const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  username: "chef_one",
  displayName: "Chef One",
  chefId: "tomato",
};
const fetchMock = vi.fn<typeof fetch>();

function route(handlers: Record<string, () => Response>): void {
  fetchMock.mockImplementation((input, init) => {
    const key = `${init?.method ?? "GET"} ${String(input)}`;
    const handler = handlers[key];
    return Promise.resolve(handler ? handler() : new Response(null, { status: 404 }));
  });
}
const settingsRoute = (language: string) => () =>
  Response.json({ settings: { ...DEFAULT_SETTINGS, language } });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  localStorage.clear();
  sessionStorage.clear();
  useLanguage.getState().setLang("en");
  useSettings.getState().reset();
  useSession.setState({
    status: "checking",
    unreachableReason: null,
    user: null,
    notice: null,
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("session store", () => {
  it("bootstrap with 200 authenticates and loads settings", async () => {
    route({
      "GET /api/auth/me": () => Response.json({ user: USER }),
      "GET /api/settings": settingsRoute("vi"),
    });
    await useSession.getState().bootstrap();
    expect(useSession.getState()).toMatchObject({ status: "authenticated", user: USER });
    expect(useSettings.getState().loaded).toBe(true);
    expect(useLanguage.getState().lang).toBe("vi");
  });

  it("bootstrap with 401 is anonymous", async () => {
    route({
      "GET /api/auth/me": () =>
        Response.json({ error: { code: "unauthorized", message: "no" } }, { status: 401 }),
    });
    await useSession.getState().bootstrap();
    expect(useSession.getState()).toMatchObject({ status: "anonymous", user: null });
  });

  it("login failure leaves the session unchanged and returns the error", async () => {
    route({
      "POST /api/auth/login": () =>
        Response.json({ error: { code: "invalid_credentials", message: "no" } }, { status: 401 }),
    });
    const result = await useSession.getState().login("a", "b");
    expect(result).toMatchObject({ ok: false, code: "invalid_credentials" });
    expect(useSession.getState().status).toBe("checking");
  });

  it("register success authenticates", async () => {
    route({
      "POST /api/auth/register": () => Response.json({ user: USER }, { status: 201 }),
      "GET /api/settings": settingsRoute("en"),
    });
    const result = await useSession.getState().register("chef_one", "a@b.co", "pw");
    expect(result.ok).toBe(true);
    expect(useSession.getState().status).toBe("authenticated");
  });

  it("register keeps the language chosen before registering and saves it to the new account", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let saved: unknown = null;
    fetchMock.mockImplementation((input, init) => {
      const key = `${init?.method ?? "GET"} ${String(input)}`;
      if (key === "POST /api/auth/register") {
        return Promise.resolve(Response.json({ user: USER }, { status: 201 }));
      }
      if (key === "GET /api/settings") return Promise.resolve(settingsRoute("en")());
      if (key === "PUT /api/settings") {
        saved = JSON.parse(String(init?.body));
        return Promise.resolve(Response.json({ settings: saved }));
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    useLanguage.getState().setLang("vi");
    await useSession.getState().register("chef_one", "a@b.co", "pw");
    expect(useLanguage.getState().lang).toBe("vi");
    expect(useSettings.getState().value.language).toBe("vi");
    await vi.advanceTimersByTimeAsync(1000);
    expect(saved).toMatchObject({ language: "vi" });
    vi.useRealTimers();
  });

  it("register keeps the chosen language when loading the new account's settings fails, and saves it on the retry", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let settingsStatus = 500;
    let saved: unknown = null;
    fetchMock.mockImplementation((input, init) => {
      const key = `${init?.method ?? "GET"} ${String(input)}`;
      if (key === "POST /api/auth/register") {
        return Promise.resolve(Response.json({ user: USER }, { status: 201 }));
      }
      if (key === "GET /api/settings") {
        return Promise.resolve(
          settingsStatus === 200 ? settingsRoute("en")() : new Response(null, { status: 500 }),
        );
      }
      if (key === "PUT /api/settings") {
        saved = JSON.parse(String(init?.body));
        return Promise.resolve(Response.json({ settings: saved }));
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    useLanguage.getState().setLang("vi");
    await useSession.getState().register("chef_one", "a@b.co", "pw");
    expect(useSettings.getState().loadStatus).toBe("error");
    expect(useLanguage.getState().lang).toBe("vi");
    settingsStatus = 200;
    await useSettings.getState().retry();
    expect(useLanguage.getState().lang).toBe("vi");
    await vi.advanceTimersByTimeAsync(1000);
    expect(saved).toMatchObject({ language: "vi" });
    vi.useRealTimers();
  });

  it("a registered-then-logged-out tab gives the next account's own language", async () => {
    route({
      "POST /api/auth/register": () => Response.json({ user: USER }, { status: 201 }),
      "GET /api/settings": () => new Response(null, { status: 500 }),
      "POST /api/auth/logout": () => new Response(null, { status: 204 }),
      "POST /api/auth/login": () => Response.json({ user: USER }),
    });
    useLanguage.getState().setLang("vi");
    await useSession.getState().register("chef_one", "a@b.co", "pw");
    expect(sessionStorage.getItem("kc.keepLanguage")).toBe("1");
    await useSession.getState().logout();
    expect(sessionStorage.getItem("kc.keepLanguage")).toBeNull();
    route({
      "POST /api/auth/login": () => Response.json({ user: USER }),
      "GET /api/settings": settingsRoute("en"),
    });
    await useSession.getState().login("other", "pw");
    expect(useLanguage.getState().lang).toBe("en");
  });

  it("a stale register choice never reaches a login (expired session, then another account)", async () => {
    route({
      "POST /api/auth/register": () => Response.json({ user: USER }, { status: 201 }),
      "GET /api/settings": () => new Response(null, { status: 500 }),
    });
    useLanguage.getState().setLang("vi");
    await useSession.getState().register("chef_one", "a@b.co", "pw");
    route({
      "GET /api/auth/me": () => Response.json({}, { status: 401 }),
      "POST /api/auth/login": () => Response.json({ user: USER }),
      "GET /api/settings": settingsRoute("en"),
    });
    await useSession.getState().bootstrap();
    expect(sessionStorage.getItem("kc.keepLanguage")).toBeNull();
    await useSession.getState().login("other", "pw");
    expect(useLanguage.getState().lang).toBe("en");
  });

  it("login still takes the account's language after a failed register", async () => {
    route({
      "POST /api/auth/register": () =>
        Response.json({ error: { code: "conflict" } }, { status: 409 }),
      "POST /api/auth/login": () => Response.json({ user: USER }),
      "GET /api/settings": settingsRoute("vi"),
    });
    await useSession.getState().register("chef_one", "a@b.co", "pw");
    await useSession.getState().login("chef_one", "pw");
    expect(useLanguage.getState().lang).toBe("vi");
  });

  it("logout goes anonymous with a notice and keeps the language", async () => {
    route({
      "POST /api/auth/login": () => Response.json({ user: USER }),
      "GET /api/settings": settingsRoute("vi"),
      "POST /api/auth/logout": () => new Response(null, { status: 204 }),
    });
    await useSession.getState().login("chef_one", "pw");
    await useSession.getState().logout();
    expect(useSession.getState()).toMatchObject({
      status: "anonymous",
      user: null,
      notice: "loggedOut",
    });
    expect(useLanguage.getState().lang).toBe("vi");
    expect(useSettings.getState().loaded).toBe(false);
  });

  it("logout goes anonymous locally even when the request fails (design: local logout wins)", async () => {
    route({
      "POST /api/auth/login": () => Response.json({ user: USER }),
      "GET /api/settings": settingsRoute("en"),
      "POST /api/auth/logout": () =>
        Response.json({ error: { code: "internal", message: "boom" } }, { status: 500 }),
    });
    await useSession.getState().login("chef_one", "pw");
    await useSession.getState().logout();
    expect(useSession.getState()).toMatchObject({
      status: "anonymous",
      user: null,
      notice: "loggedOut",
    });
  });

  it("expire, patchUser and clearNotice", async () => {
    route({
      "POST /api/auth/login": () => Response.json({ user: USER }),
      "GET /api/settings": settingsRoute("en"),
    });
    await useSession.getState().login("chef_one", "pw");
    useSession.getState().patchUser({ displayName: "New Name" });
    expect(useSession.getState().user?.displayName).toBe("New Name");
    useSession.getState().expire("replaced");
    expect(useSession.getState()).toMatchObject({ status: "anonymous", notice: "replaced" });
    useSession.getState().clearNotice();
    expect(useSession.getState().notice).toBeNull();
  });

  it("bootstrap with a network error is unreachable/network, and retry recovers", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await useSession.getState().bootstrap();
    expect(useSession.getState()).toMatchObject({
      status: "unreachable",
      unreachableReason: "network",
    });
    route({
      "GET /api/auth/me": () => Response.json({ user: USER }),
      "GET /api/settings": settingsRoute("en"),
    });
    await useSession.getState().retryBootstrap();
    expect(useSession.getState()).toMatchObject({
      status: "authenticated",
      unreachableReason: null,
    });
  });

  it("bootstrap with a 500 or an unparseable body is unreachable/server", async () => {
    route({ "GET /api/auth/me": () => new Response("<html>", { status: 500 }) });
    await useSession.getState().bootstrap();
    expect(useSession.getState()).toMatchObject({
      status: "unreachable",
      unreachableReason: "server",
    });
    route({ "GET /api/auth/me": () => Response.json({ user: { id: "bad" } }) });
    await useSession.getState().bootstrap();
    expect(useSession.getState()).toMatchObject({
      status: "unreachable",
      unreachableReason: "server",
    });
  });

  it("a 401 on a settings save expires the session; a 401 on login does not", async () => {
    route({
      "POST /api/auth/login": () => Response.json({ user: USER }),
      "GET /api/settings": settingsRoute("en"),
    });
    await useSession.getState().login("chef_one", "pw");
    route({
      "PUT /api/settings": () =>
        Response.json({ error: { code: "unauthorized", message: "x" } }, { status: 401 }),
    });
    await useSettings.getState().retry(); // nothing to retry
    expect(useSession.getState().status).toBe("authenticated");
    useSettings.setState({ saveStatus: "error" });
    await useSettings.getState().retry();
    expect(useSession.getState()).toMatchObject({ status: "anonymous", notice: "expired" });

    useSession.setState({ status: "anonymous", notice: null });
    route({
      "POST /api/auth/login": () =>
        Response.json({ error: { code: "invalid_credentials", message: "x" } }, { status: 401 }),
    });
    await useSession.getState().login("a", "b");
    expect(useSession.getState().notice).toBeNull();
  });
});
