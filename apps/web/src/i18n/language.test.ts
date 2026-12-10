import { beforeEach, describe, expect, it } from "vitest";
import { initialLang, useLanguage } from "./language";

describe("language store", () => {
  beforeEach(() => {
    localStorage.clear();
    useLanguage.getState().setLang("en");
  });

  it("defaults to English", () => {
    localStorage.clear();
    expect(initialLang()).toBe("en");
  });

  it("setLang updates the store, localStorage and <html lang>", () => {
    useLanguage.getState().setLang("vi");
    expect(useLanguage.getState().lang).toBe("vi");
    expect(localStorage.getItem("kc.lang")).toBe("vi");
    expect(document.documentElement.lang).toBe("vi");
    expect(initialLang()).toBe("vi");
  });

  it("ignores a junk saved value", () => {
    localStorage.setItem("kc.lang", "fr");
    expect(initialLang()).toBe("en");
  });
});
