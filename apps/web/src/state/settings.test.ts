import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLanguage } from "../i18n/language";
import {
  DEFAULT_SETTINGS,
  forgetLocalLanguageChoice,
  keepLocalLanguageOnNextLoad,
  setSettingsApplier,
  useSettings,
} from "./settings";

const fetchMock = vi.fn<typeof fetch>();

function settingsBody(over: Record<string, unknown> = {}) {
  return { settings: { ...DEFAULT_SETTINGS, ...over } };
}

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  localStorage.clear();
  sessionStorage.clear();
  useLanguage.getState().setLang("en");
  useSettings.getState().reset();
  setSettingsApplier(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function loadSettings(): Promise<void> {
  fetchMock.mockResolvedValueOnce(Response.json(settingsBody()));
  await useSettings.getState().load();
  fetchMock.mockClear();
}

const setMaster = (master: number) =>
  useSettings.getState().update((v) => ({ ...v, audio: { ...v.audio, master } }));

describe("settings store", () => {
  it("load applies the server's language and stores it", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(settingsBody({ language: "vi" })));
    const applier = vi.fn();
    setSettingsApplier(applier);
    await useSettings.getState().load();
    expect(useSettings.getState().loaded).toBe(true);
    expect(useLanguage.getState().lang).toBe("vi");
    expect(localStorage.getItem("kc.lang")).toBe("vi");
    expect(applier).toHaveBeenCalledWith(expect.objectContaining({ language: "vi" }));
  });

  it("treats a settings body that fails validation as a failed load", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json(settingsBody({ audio: { master: 3, music: 0.5, sfx: 0.5 } })),
    );
    await useSettings.getState().load();
    expect(useSettings.getState().loaded).toBe(false);
    expect(useSettings.getState().value.audio.master).toBe(DEFAULT_SETTINGS.audio.master);
  });

  it("three updates within 600 ms send exactly one PUT with the last value", async () => {
    await loadSettings();
    fetchMock.mockResolvedValue(Response.json(settingsBody()));
    setMaster(0.1);
    await vi.advanceTimersByTimeAsync(300);
    setMaster(0.2);
    await vi.advanceTimersByTimeAsync(300);
    setMaster(0.3);
    await vi.advanceTimersByTimeAsync(599);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("/api/settings");
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(String(init?.body))).toMatchObject({ audio: { master: 0.3 } });
  });

  it("goes saving then saved", async () => {
    await loadSettings();
    let release: (r: Response) => void = () => undefined;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (release = r)));
    setMaster(0.5);
    await vi.advanceTimersByTimeAsync(600);
    expect(useSettings.getState().saveStatus).toBe("saving");
    release(Response.json(settingsBody()));
    await vi.advanceTimersByTimeAsync(0);
    expect(useSettings.getState().saveStatus).toBe("saved");
  });

  it("a failing PUT gives error and retrySave recovers", async () => {
    await loadSettings();
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: { code: "internal_error", message: "x" } }, { status: 500 }),
    );
    setMaster(0.5);
    await vi.advanceTimersByTimeAsync(600);
    expect(useSettings.getState().saveStatus).toBe("error");
    fetchMock.mockResolvedValueOnce(Response.json(settingsBody()));
    await useSettings.getState().retry();
    expect(useSettings.getState().saveStatus).toBe("saved");
  });

  it("does not save before settings are loaded", async () => {
    setMaster(0.5);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a language change through the language store is mirrored and saved", async () => {
    await loadSettings();
    fetchMock.mockResolvedValue(Response.json(settingsBody({ language: "vi" })));
    useLanguage.getState().setLang("vi");
    expect(useSettings.getState().value.language).toBe("vi");
    await vi.advanceTimersByTimeAsync(600);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      language: "vi",
    });
  });

  it("update applies the language through the language store", async () => {
    useSettings.getState().update((v) => ({ ...v, language: "vi" }));
    expect(useLanguage.getState().lang).toBe("vi");
  });

  it("reset restores defaults but keeps the language", async () => {
    useSettings
      .getState()
      .update((v) => ({ ...v, language: "vi", audio: { ...v.audio, master: 0 } }));
    useSettings.getState().reset();
    expect(useSettings.getState().value.audio.master).toBe(DEFAULT_SETTINGS.audio.master);
    expect(useSettings.getState().value.language).toBe("vi");
    expect(useLanguage.getState().lang).toBe("vi");
  });

  it("a failed load is visible and retry recovers it", async () => {
    fetchMock.mockResolvedValueOnce(new Response("x", { status: 500 }));
    await useSettings.getState().load();
    expect(useSettings.getState().loadStatus).toBe("error");
    expect(useSettings.getState().loaded).toBe(false);
    fetchMock.mockResolvedValueOnce(Response.json(settingsBody()));
    await useSettings.getState().retry();
    expect(useSettings.getState().loadStatus).toBe("loaded");
  });

  it("retry does nothing while logged out", async () => {
    await useSettings.getState().retry();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a load that resolves after reset is ignored", async () => {
    let release: (r: Response) => void = () => undefined;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (release = r)));
    const pending = useSettings.getState().load();
    expect(useSettings.getState().loadStatus).toBe("loading");
    useSettings.getState().reset();
    release(Response.json(settingsBody({ language: "vi" })));
    await pending;
    expect(useSettings.getState().loaded).toBe(false);
    expect(useSettings.getState().loadStatus).toBe("idle");
    expect(useLanguage.getState().lang).toBe("en");
  });

  it("a stale save response is ignored and the status stays saving while a change is pending", async () => {
    await loadSettings();
    let release: (r: Response) => void = () => undefined;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (release = r)));
    setMaster(0.5);
    await vi.advanceTimersByTimeAsync(600);
    setMaster(0.6); // newer change pending while the first save is in flight
    release(Response.json(settingsBody()));
    await vi.advanceTimersByTimeAsync(0);
    expect(useSettings.getState().saveStatus).toBe("saving");
    fetchMock.mockResolvedValueOnce(Response.json(settingsBody()));
    await vi.advanceTimersByTimeAsync(600);
    expect(useSettings.getState().saveStatus).toBe("saved");
  });

  it("a save in flight at reset is ignored and a pending save is never sent", async () => {
    await loadSettings();
    let release: (r: Response) => void = () => undefined;
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (release = r)));
    setMaster(0.5);
    await vi.advanceTimersByTimeAsync(600);
    setMaster(0.6);
    useSettings.getState().reset();
    release(Response.json(settingsBody()));
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(useSettings.getState().saveStatus).toBe("idle");
  });

  describe("a change still waiting for its 600 ms is not lost when the page goes away", () => {
    const hide = (state: "hidden" | "visible") => {
      Object.defineProperty(document, "visibilityState", { value: state, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    afterEach(() => hide("visible"));

    it("sends it at once on pagehide, as a keepalive request, and not a second time", async () => {
      await loadSettings();
      fetchMock.mockResolvedValue(Response.json(settingsBody()));
      setMaster(0.4);
      window.dispatchEvent(new Event("pagehide"));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(url).toBe("/api/settings");
      expect(init?.method).toBe("PUT");
      expect(init?.keepalive).toBe(true);
      expect(JSON.parse(String(init?.body))).toMatchObject({ audio: { master: 0.4 } });
      await vi.advanceTimersByTimeAsync(1000);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("sends it when the tab is hidden, but not when it becomes visible again", async () => {
      await loadSettings();
      fetchMock.mockResolvedValue(Response.json(settingsBody()));
      setMaster(0.4);
      hide("visible");
      expect(fetchMock).not.toHaveBeenCalled();
      hide("hidden");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0]?.[1]?.keepalive).toBe(true);
    });

    it("sends nothing when no change is pending", async () => {
      await loadSettings();
      window.dispatchEvent(new Event("pagehide"));
      hide("hidden");
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("a normal save is not a keepalive request", async () => {
      await loadSettings();
      fetchMock.mockResolvedValue(Response.json(settingsBody()));
      setMaster(0.4);
      await vi.advanceTimersByTimeAsync(600);
      expect(fetchMock.mock.calls[0]?.[1]?.keepalive).toBeUndefined();
    });
  });

  it("keeps the language chosen on the register screen when the first load fails and a retry succeeds", async () => {
    useLanguage.getState().setLang("vi");
    keepLocalLanguageOnNextLoad();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await useSettings.getState().load();
    expect(useSettings.getState().loadStatus).toBe("error");
    expect(useLanguage.getState().lang).toBe("vi");
    fetchMock.mockResolvedValue(Response.json(settingsBody({ language: "en" })));
    await useSettings.getState().retry();
    expect(useSettings.getState().loaded).toBe(true);
    expect(useSettings.getState().value.language).toBe("vi");
    expect(useLanguage.getState().lang).toBe("vi");
    fetchMock.mockClear();
    await vi.advanceTimersByTimeAsync(600);
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      language: "vi",
    });
  });

  it("keeps the register-time language across a page reload between the failed load and the retry", async () => {
    useLanguage.getState().setLang("vi");
    keepLocalLanguageOnNextLoad();
    expect(sessionStorage.getItem("kc.keepLanguage")).toBe("1");
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await useSettings.getState().load();
    // the page reloads: every module starts afresh, only the storage survives
    vi.resetModules();
    const fresh = await import("./settings");
    const freshLanguage = await import("../i18n/language");
    expect(freshLanguage.useLanguage.getState().lang).toBe("vi");
    fetchMock.mockResolvedValue(Response.json(settingsBody({ language: "en" })));
    await fresh.useSettings.getState().load();
    expect(fresh.useSettings.getState().value.language).toBe("vi");
    expect(sessionStorage.getItem("kc.keepLanguage")).toBeNull();
  });

  it("clears the stored choice after the load that applied it, on reset and on forget", async () => {
    keepLocalLanguageOnNextLoad();
    fetchMock.mockResolvedValue(Response.json(settingsBody()));
    await useSettings.getState().load();
    expect(sessionStorage.getItem("kc.keepLanguage")).toBeNull();
    keepLocalLanguageOnNextLoad();
    useSettings.getState().reset();
    expect(sessionStorage.getItem("kc.keepLanguage")).toBeNull();
    keepLocalLanguageOnNextLoad();
    forgetLocalLanguageChoice();
    expect(sessionStorage.getItem("kc.keepLanguage")).toBeNull();
  });

  it("follows a language switched after registering, before the settings arrive", async () => {
    useLanguage.getState().setLang("vi");
    keepLocalLanguageOnNextLoad();
    useLanguage.getState().setLang("en");
    fetchMock.mockResolvedValue(Response.json(settingsBody({ language: "vi" })));
    await useSettings.getState().load();
    expect(useSettings.getState().value.language).toBe("en");
    expect(useLanguage.getState().lang).toBe("en");
  });

  it("applies the server's language on a later load once the register choice was used", async () => {
    keepLocalLanguageOnNextLoad();
    fetchMock.mockResolvedValue(Response.json(settingsBody({ language: "en" })));
    await useSettings.getState().load();
    useSettings.getState().reset();
    fetchMock.mockResolvedValue(Response.json(settingsBody({ language: "vi" })));
    await useSettings.getState().load();
    expect(useLanguage.getState().lang).toBe("vi");
  });
});
