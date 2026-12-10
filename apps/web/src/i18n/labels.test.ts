import { describe, expect, it } from "vitest";
import { en } from "./en";
import { errorMessage, fieldErrorMessage, itemLabel } from "./labels";
import { createTFrom } from "./translate";
import type { Messages } from "./types";
import { vi } from "./vi";

// Task 3 supplies the real text; these fixtures extend the catalogues with just what the rules read.
const enFixture: Messages = {
  ...en,
  ingredient: { pork: "Pork", egg: "Egg", "soup-bones": "Soup Bones" },
  ingredientAs: {
    egg: { "cooked-fry": "Fried Egg", "cooked-boil": "Boiled Egg" },
    "soup-bones": { cooked: "Broth" },
  },
  stateAdj: { raw: "Raw", chopped: "Chopped", cooked: "Cooked", burnt: "Burnt" },
  equipment: { pot: "Pot" },
  error: { unknown: "Oops, something went wrong. Try again.", room_full: "Room full" },
  fieldError: { too_short: "At least {min} characters", too_long: "At most {max} characters" },
} as Messages;
const viFixture: Messages = {
  ...vi,
  ingredient: { pork: "Thịt heo", egg: "Trứng", "soup-bones": "Xương hầm" },
  ingredientAs: {
    egg: { "cooked-fry": "Trứng chiên", "cooked-boil": "Trứng luộc" },
    "soup-bones": { cooked: "Nước dùng" },
  },
  stateAdj: { raw: "sống", chopped: "thái", cooked: "chín", burnt: "cháy" },
  equipment: { pot: "Nồi" },
  error: { unknown: "Ối, có lỗi rồi. Thử lại nhé.", room_full: "Phòng đầy" },
  fieldError: { too_short: "Ít nhất {min} ký tự", too_long: "Tối đa {max} ký tự" },
} as Messages;

const tEn = createTFrom(enFixture, "en");
const tVi = createTFrom(viFixture, "vi");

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
    expect(errorMessage(tEn, "room_full")).toBe("Room full");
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

  it("falls back to error.unknown for an unknown code", () => {
    expect(fieldErrorMessage(tEn, "weird", "email")).toBe("Oops, something went wrong. Try again.");
  });
});
