import { expect, it } from "vitest";
import { createT } from "../i18n/translate";
import { stageLabel, stageName } from "./stageLabel";

const en = createT("en");
const vi = createT("vi");

it("puts the stage's number before its name", () => {
  expect(stageLabel(en, "starter-kitchen")).toBe("1-3 Full Kitchen");
  expect(stageLabel(vi, "starter-kitchen")).toBe("1-3 Bếp Đủ Món");
});

it("gives the test kitchen its name alone, and an unknown level its id", () => {
  expect(stageLabel(en, "test-kitchen")).toBe("Test Kitchen");
  expect(stageLabel(en, "gone-kitchen")).toBe("gone-kitchen");
  expect(stageName(en, "gone-kitchen")).toBe("gone-kitchen");
});
