import { describe, expect, it } from "vitest";
import {
  chefIdSchema,
  displayNameSchema,
  emailSchema,
  levelIdSchema,
  passwordSchema,
  roomCodeSchema,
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

describe("passwordSchema", () => {
  it("accepts 8 and 128 characters", () => {
    expect(passwordSchema.safeParse("a".repeat(8)).success).toBe(true);
    expect(passwordSchema.safeParse("a".repeat(128)).success).toBe(true);
  });
  it("rejects 7 and 129 characters", () => {
    expect(passwordSchema.safeParse("a".repeat(7)).success).toBe(false);
    expect(passwordSchema.safeParse("a".repeat(129)).success).toBe(false);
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
