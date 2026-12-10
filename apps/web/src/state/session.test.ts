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
  useLanguage.getState().setLang("en");
  useSettings.getState().reset();
  useSession.setState({ status: "checking", user: null, notice: null });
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
});
