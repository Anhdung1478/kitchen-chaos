import { describe, expect, it } from "vitest";
import {
  checkDisplayName,
  checkEmail,
  checkPassword,
  checkUsername,
  COMMON_PASSWORDS,
  issuesToFieldErrors,
  normalizeDisplayName,
  normalizeEmail,
  chefIdSchema,
  displayNameSchema,
  emailSchema,
  levelIdSchema,
  roomCodeSchema,
  savedDisplayNameSchema,
  usernameSchema,
  uuidSchema,
} from "./validation";

describe("usernameSchema", () => {
  it.each(["abc", "Alice_01", "a".repeat(20)])("accepts %s", (value) => {
    expect(usernameSchema.safeParse(value).success).toBe(true);
  });
  it.each(["ab", "a".repeat(21), "has space", "dash-name", "émile", ""])("rejects %s", (value) => {
    expect(usernameSchema.safeParse(value).success).toBe(false);
  });
});

describe("emailSchema", () => {
  it("trims and lowercases", () => {
    expect(emailSchema.parse("  Alice@Example.COM ")).toBe("alice@example.com");
  });
  it.each(["not-an-email", "a@", `${"a".repeat(250)}@x.io`])("rejects %s", (value) => {
    expect(emailSchema.safeParse(value).success).toBe(false);
  });
});

describe("displayNameSchema", () => {
  it("trims before checking the length", () => {
    expect(displayNameSchema.parse("  Bình  ")).toBe("Bình");
    expect(displayNameSchema.safeParse("  a  ").success).toBe(false);
  });
  it("accepts 2 and 24 characters", () => {
    expect(displayNameSchema.safeParse("ab").success).toBe(true);
    expect(displayNameSchema.safeParse("a".repeat(24)).success).toBe(true);
  });
  it("rejects 25 characters and control characters", () => {
    expect(displayNameSchema.safeParse("a".repeat(25)).success).toBe(false);
    expect(displayNameSchema.safeParse("Al\u0007ice").success).toBe(false);
    expect(displayNameSchema.safeParse("Al\nice").success).toBe(false);
  });
});

describe("savedDisplayNameSchema", () => {
  it("still reads a name saved before invisible names were refused, so that its owner can log in", () => {
    expect(displayNameSchema.safeParse("\u200b\u200b").success).toBe(false);
    expect(savedDisplayNameSchema.safeParse("\u200b\u200b").success).toBe(true);
    expect(savedDisplayNameSchema.safeParse("Bình").success).toBe(true);
  });
  it.each(["", "a", "a".repeat(25), "Al\u0007ice"])("rejects %j", (value) => {
    expect(savedDisplayNameSchema.safeParse(value).success).toBe(false);
  });
});

describe("content ids", () => {
  it("accepts lowercase dashed ids", () => {
    expect(chefIdSchema.safeParse("tomato").success).toBe(true);
    expect(levelIdSchema.safeParse("starter-kitchen").success).toBe(true);
  });
  it("rejects other shapes and lengths", () => {
    expect(chefIdSchema.safeParse("Tomato").success).toBe(false);
    expect(chefIdSchema.safeParse("").success).toBe(false);
    expect(chefIdSchema.safeParse("a".repeat(33)).success).toBe(false);
    expect(levelIdSchema.safeParse("starter_kitchen").success).toBe(false);
    expect(levelIdSchema.safeParse("a".repeat(49)).success).toBe(false);
  });
});

describe("roomCodeSchema", () => {
  it("uppercases and trims a typed code", () => {
    expect(roomCodeSchema.parse(" k7mpq2 ")).toBe("K7MPQ2");
  });
  it.each(["K7MPQ", "K7MPQ22", "K0MPQ2", "KOMPQ2", "K1MPQ2", "KIMPQ2"])("rejects %s", (value) => {
    expect(roomCodeSchema.safeParse(value).success).toBe(false);
  });
});

describe("uuidSchema", () => {
  it("accepts a UUID and rejects other strings", () => {
    expect(uuidSchema.safeParse("6f1c2e3a-8b4d-4c5e-9f60-718293a4b5c6").success).toBe(true);
    expect(uuidSchema.safeParse("not-a-uuid").success).toBe(false);
  });
});

describe("checkUsername", () => {
  it.each([
    ["", "required"],
    ["ab", "too_short"],
    ["abc", null],
    ["a".repeat(20), null],
    ["a".repeat(21), "too_long"],
    ["bad name", "invalid_chars"],
    ["tên", "invalid_chars"],
    ["Chef_42", null],
  ])("%j -> %s", (value, expected) => {
    expect(checkUsername(value)).toBe(expected);
  });
});

describe("checkEmail", () => {
  it.each([
    ["  Foo@Example.COM ", null],
    ["nope", "invalid_format"],
    [`${"a".repeat(243)}@example.com`, "too_long"],
    ["", "required"],
    ["   ", "required"],
  ])("%j -> %s", (value, expected) => {
    expect(checkEmail(value)).toBe(expected);
  });
  it("normalizes", () => {
    expect(normalizeEmail("  Foo@Example.COM ")).toBe("foo@example.com");
  });
});

describe("checkPassword", () => {
  it.each([
    ["", "u", "required"],
    ["abcdefg", "u", "too_short"],
    ["zq8!kd2x", "u", null],
    ["a".repeat(128), "u", null],
    ["a".repeat(129), "u", "too_long"],
    ["ChefBob99", "chefbob99", "same_as_username"],
    ["Password1", "u", "too_common"],
    ["12345678", "u", "too_common"],
  ])("(%j, %j) -> %s", (password, username, expected) => {
    expect(checkPassword(password, username)).toBe(expected);
  });
  it("has a lowercase list of at least 100 passwords of 8+ characters", () => {
    expect(COMMON_PASSWORDS.size).toBeGreaterThanOrEqual(100);
    for (const p of COMMON_PASSWORDS) {
      expect(p.length).toBeGreaterThanOrEqual(8);
      expect(p).toBe(p.toLowerCase());
    }
  });
});

describe("checkDisplayName", () => {
  it.each([
    [" A ", "too_short"],
    ["", "required"],
    ["  Chef Bob  ", null],
    ["a".repeat(24), null],
    ["a".repeat(25), "too_long"],
    ["Bob", "invalid_chars"],
    ["Bếp Trưởng", null],
    // Nothing to see: zero-width space and joiner, soft hyphen, word joiner, Hangul filler, Braille blank.
    ["\u200b\u200b", "invalid_chars"],
    ["\u200b", "invalid_chars"],
    ["\u200d\u00ad\u2060", "invalid_chars"],
    ["\u3164\ufe0f\u2800", "invalid_chars"],
    ["\u200b \u200b", "invalid_chars"],
    // Marks with nothing to stand on, and signs that are blank by definition.
    ["\u0301\u0301", "invalid_chars"],
    ["\u200b\u0302\u0303", "invalid_chars"],
    ["\u{1d159}\u{1d159}", "invalid_chars"],
    ["\u{13441}\u{13442}", "invalid_chars"],
    ["\u{16fe4}\u{16fe4}", "invalid_chars"],
    // Joiners and marks beside something visible stay allowed.
    ["Ng\u200buyễn", null],
    ["Nguye\u0302\u0303n Dũng", null],
    ["\u{1f468}\u200d\u{1f373}", null], // man, joiner, cooking
    ["\u2764\ufe0f\u{1f35c}", null], // red heart, bowl
    ["\u0646\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645", null], // Persian, with a non-joiner
    ["\u0939\u093f\u0928\u094d\u0926\u0940", null], // Hindi, with vowel signs and a virama
    ["\u0645\u064f\u062d\u064e\u0645\u0651\u064e\u062f", null], // Arabic, with vowel marks
  ])("%j -> %s", (value, expected) => {
    expect(checkDisplayName(value)).toBe(expected);
  });
  it("trims", () => {
    expect(normalizeDisplayName("  Chef Bob  ")).toBe("Chef Bob");
  });
  it("takes a name typed with separate marks as the same name written with whole letters", () => {
    const composed = "Nguyễn Thị Bích Ngọc".normalize("NFC");
    const decomposed = composed.normalize("NFD");
    expect([...composed]).toHaveLength(20);
    expect([...decomposed]).toHaveLength(25);
    for (const typed of [composed, decomposed]) {
      expect(checkDisplayName(typed)).toBeNull();
      expect(normalizeDisplayName(typed)).toBe(composed);
      expect(displayNameSchema.parse(typed)).toBe(composed);
    }
    expect(checkDisplayName("e\u0301")).toBe("too_short");
  });
});

describe("issuesToFieldErrors", () => {
  it("keeps the first issue per key and maps unknown messages to invalid", () => {
    expect(
      issuesToFieldErrors([
        { path: ["a"], message: "too_long" },
        { path: ["a"], message: "required" },
        { path: [], message: "whatever" },
      ]),
    ).toEqual({ a: "too_long", _form: "invalid" });
  });
});
