import { describe, expect, it } from "vitest";
import { createT } from "../../i18n/translate";
import { formErrorText, mapApiError } from "./formErrors";

const t = createT("en");
const FIELDS = ["username", "email", "password"] as const;

describe("mapApiError", () => {
  it("puts a server field code on its field and keeps the validation text as the form error", () => {
    const result = mapApiError(
      t,
      { code: "validation", fields: { password: "too_common" } },
      FIELDS,
    );
    expect(result.fields.password).toBe(t("fieldError.too_common"));
    expect(result.form).toBe(t("error.validation"));
  });

  it("maps username_taken and email_taken to their fields", () => {
    expect(mapApiError(t, { code: "username_taken", fields: {} }, FIELDS)).toEqual({
      form: null,
      fields: { username: t("error.username_taken") },
    });
    expect(mapApiError(t, { code: "email_taken", fields: {} }, FIELDS)).toEqual({
      form: null,
      fields: { email: t("error.email_taken") },
    });
  });

  it("makes other codes a form error, also when the field is not in the form", () => {
    expect(mapApiError(t, { code: "network", fields: {} }, FIELDS)).toEqual({
      form: t("error.network"),
      fields: {},
    });
    expect(mapApiError(t, { code: "username_taken", fields: {} }, ["password"])).toEqual({
      form: t("error.username_taken"),
      fields: {},
    });
  });

  it("ignores validation fields the form does not have", () => {
    const result = mapApiError(t, { code: "validation", fields: { other: "invalid" } }, FIELDS);
    expect(result.fields).toEqual({});
  });
});

describe("formErrorText", () => {
  it("adds the wait time of a 429", () => {
    expect(formErrorText(t, "Too many", 30)).toBe("Too many Try again in 30 s.");
    expect(formErrorText(t, "Too many", undefined)).toBe("Too many");
    expect(formErrorText(t, null, 30)).toBeNull();
  });
});
