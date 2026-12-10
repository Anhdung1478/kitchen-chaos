import { describe, expect, it } from "vitest";
import { en } from "./en";
import { errorMessage, fieldErrorMessage, itemLabel } from "./labels";
import { createTFrom } from "./translate";
import { vi } from "./vi";

const tEn = createTFrom(en, "en");
const tVi = createTFrom(vi, "vi");

describe("itemLabel", () => {
  it("names a raw ingredient", () => {
    expect(itemLabel(tEn, "pork")).toBe("Pork");
    expect(itemLabel(tEn, "pork", "raw")).toBe("Pork");
    expect(itemLabel(tEn, "pork", null, null)).toBe("Pork");
  });

  it("uses the item.withState template for other states", () => {
    expect(itemLabel(tEn, "pork", "chopped")).toBe("Chopped Pork");
    expect(itemLabel(tVi, "pork", "chopped")).toBe("Thịt heo thái");
  });

  it("prefers the state-method key", () => {
    expect(itemLabel(tEn, "egg", "cooked", "fry")).toBe("Fried Egg");
    expect(itemLabel(tVi, "egg", "cooked", "boil")).toBe("Trứng luộc");
  });

  it("falls back from the method key to the state key", () => {
    expect(itemLabel(tEn, "soup-bones", "cooked", "boil")).toBe("Broth");
  });

  it("falls back from the state key to the template", () => {
    expect(itemLabel(tEn, "egg", "cooked", "grill")).toBe("Cooked Egg");
  });

  it("names equipment and passes unknown ids through", () => {
    expect(itemLabel(tEn, "pot")).toBe("Pot");
    expect(itemLabel(tVi, "pot")).toBe("Nồi");
    expect(itemLabel(tEn, "mystery")).toBe("mystery");
  });
});

describe("errorMessage", () => {
  it("maps a known code", () => {
    expect(errorMessage(tEn, "room_full")).toBe("That room is full (4 chefs max).");
  });

  it("falls back to error.unknown", () => {
    expect(errorMessage(tEn, "no_such_code")).toBe("Oops, something went wrong. Try again.");
    expect(errorMessage(tVi, "no_such_code")).toBe("Ối, có lỗi rồi. Thử lại nhé.");
  });
});

describe("fieldErrorMessage", () => {
  it("fills the limits of the field", () => {
    expect(fieldErrorMessage(tEn, "too_short", "username")).toBe("At least 3 characters");
    expect(fieldErrorMessage(tEn, "too_short", "password")).toBe("At least 8 characters");
    expect(fieldErrorMessage(tEn, "too_long", "displayName")).toBe("At most 24 characters");
    expect(fieldErrorMessage(tVi, "too_long", "email")).toBe("Tối đa 254 ký tự");
  });

  it("uses the generic invalid_chars text only for the username", () => {
    expect(fieldErrorMessage(tEn, "invalid_chars", "username")).toBe("Letters, numbers and _ only");
    expect(fieldErrorMessage(tEn, "invalid_chars", "displayName")).toBe(
      "Contains characters that aren't allowed",
    );
    expect(fieldErrorMessage(tVi, "invalid_chars", "email")).toBe("Có ký tự không hợp lệ");
  });

  it("has its own text for the invalid code", () => {
    expect(fieldErrorMessage(tEn, "invalid", "email")).toBe("That doesn't look right");
  });

  it("falls back to error.unknown for an unknown code", () => {
    expect(fieldErrorMessage(tEn, "weird", "email")).toBe("Oops, something went wrong. Try again.");
  });
});
