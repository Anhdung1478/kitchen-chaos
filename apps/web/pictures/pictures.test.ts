// @vitest-environment node
import { existsSync, readFileSync } from "node:fs";
import { CHEFS, listRecipes } from "@kc/game-content";
import { createRendererKit } from "@kc/game-renderer";
import { isValidElement, type ReactNode } from "react";
import { BoxGeometry, Mesh, MeshBasicMaterial, type BufferGeometry } from "three";
import { describe, expect, it } from "vitest";
import { createT } from "../src/i18n/translate";
import { buildOrderCardData, dishContents } from "../src/screens/hud/orderCardData";
import {
  codeFingerprint,
  fileFingerprint,
  fingerprints,
  sameFingerprint,
  sceneFingerprint,
  type Fingerprint,
} from "./fingerprint";
import { sheetPlans } from "./keys";

const REBUILD = "run `pnpm pictures:build`, look at the pictures and commit the files it writes";

const at = (path: string): URL => new URL(path, import.meta.url);
const json = (path: string): unknown =>
  existsSync(at(path)) ? JSON.parse(readFileSync(at(path), "utf8")) : null;
const plans = sheetPlans();
const shipped = json("../src/assets/pictures/sheets.json");
const saved = json("./fingerprints.json") as {
  files: Record<string, string>;
  drawing: string;
  pictures: Record<string, Fingerprint>;
} | null;

/** The model key of an icon element (a ModelIcon). */
function keyOf(icon: ReactNode): string {
  if (!isValidElement<{ modelKey?: string }>(icon) || icon.props.modelKey === undefined) {
    throw new Error("not a model icon");
  }
  return icon.props.modelKey;
}

describe("the shipped pictures", () => {
  it("have one for every dish, every ingredient on a card or list, and every chef", () => {
    const t = createT("en");
    const asked = new Set(CHEFS.map((c) => `chef:${c.id}`));
    for (const { id } of listRecipes()) {
      const card = buildOrderCardData(t, { id: 1, recipeId: id, duration: 1, expiresAtTick: 1 });
      for (const icon of [card.icon, ...card.components.map((c) => c.icon)]) asked.add(keyOf(icon));
      for (const c of dishContents(t, id)) asked.add(c.modelKey);
    }
    expect([...asked].sort()).toEqual(plans.flatMap((p) => p.keys).sort());
    expect(shipped, `the list of pictures changed: ${REBUILD}`).toEqual(plans);
  });

  it("show real models, not stand-ins", () => {
    const kit = createRendererKit({ quality: "low" });
    const standIns = plans.flatMap((p) => p.keys).filter((key) => kit.registry.isBlockout(key));
    kit.dispose();
    expect(standIns).toEqual([]);
  });

  it("were drawn from the models as they are now", () => {
    const now = fingerprints(plans);
    const changed = Object.keys(now).filter(
      (key) => !sameFingerprint(now[key], saved?.pictures[key]),
    );
    expect(changed, `these models look different now: ${REBUILD}`).toEqual([]);
  });

  it("were drawn by the drawing code as it is now", () => {
    const now = codeFingerprint(readFileSync(at("./draw.ts"), "utf8"));
    expect(now, `draw.ts changed: ${REBUILD}`).toBe(saved?.drawing);
  });

  it("are the files their list was written with", () => {
    for (const { name } of plans) {
      const file = at(`../src/assets/pictures/${name}.webp`);
      const mark = existsSync(file) ? fileFingerprint(readFileSync(file)) : "missing";
      expect(mark, `${name}.webp does not belong to the list: ${REBUILD}`).toBe(saved?.files[name]);
    }
  });
});

describe("a fingerprint", () => {
  it.each<[string, (geometry: BufferGeometry) => void]>([
    ["draw range", (geometry) => geometry.setDrawRange(0, 3)],
    ["groups", (geometry) => geometry.clearGroups()],
  ])("notices a change of the %s", (_, change) => {
    const mesh = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
    const before = sceneFingerprint(mesh);
    change(mesh.geometry);
    expect(sameFingerprint(before, sceneFingerprint(mesh))).toBe(false);
  });

  it("of code does not depend on the line endings", () => {
    expect(codeFingerprint("a;\r\nb;\r\n")).toBe(codeFingerprint("a;\nb;\n"));
    expect(codeFingerprint("a;\nb;\n")).not.toBe(codeFingerprint("a;\nc;\n"));
  });
});
