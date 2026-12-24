// @vitest-environment node
import { existsSync, readFileSync, statSync } from "node:fs";
import { CHAPTERS, CHEFS, listIngredients, listRecipes } from "@kc/game-content";
import { createRendererKit } from "@kc/game-renderer";
import { isValidElement, type ReactNode } from "react";
import {
  Box3,
  BoxGeometry,
  Color,
  DataTexture,
  Mesh,
  MeshBasicMaterial,
  ShaderMaterial,
  Vector3,
  Vector4,
  type BufferGeometry,
} from "three";
import { describe, expect, it } from "vitest";
import { createT } from "../src/i18n/translate";
import { buildOrderCardData, dishContents } from "../src/screens/hud/orderCardData";
import { BACKDROP_URLS } from "../src/ui/Backdrop";
import { KITCHEN_URLS } from "../src/ui/kitchenPictures";
import {
  backdropFingerprints,
  codeFingerprint,
  DRAWING_CODE,
  fileFingerprint,
  fingerprints,
  KITCHEN_DRAWING_CODE,
  kitchenFingerprints,
  sameFingerprint,
  sceneFingerprint,
  TITLE_DRAWING_CODE,
  titleFingerprint,
  type Fingerprint,
} from "./fingerprint";
import { HOW_TO_KEYS, sheetPlans } from "./keys";
import { KITCHEN_SHOTS } from "./kitchen-settings";
import { TITLE } from "./title-settings";
import { createTitleStage } from "./title";

const REBUILD = "run `pnpm pictures:build`, look at the pictures and commit the files it writes";

/** The fingerprint of source files of this folder. */
const codeMark = (names: readonly string[]): string =>
  codeFingerprint(names.map((name) => readFileSync(at(`./${name}`), "utf8")).join("\n"));

const at = (path: string): URL => new URL(path, import.meta.url);
const json = (path: string): unknown =>
  existsSync(at(path)) ? JSON.parse(readFileSync(at(path), "utf8")) : null;
const plans = sheetPlans();
const shipped = json("../src/assets/pictures/sheets.json");
const saved = json("./fingerprints.json") as {
  files: Record<string, string>;
  drawing: string;
  pictures: Record<string, Fingerprint>;
  backdrops: Record<string, Fingerprint>;
  title: { drawing: string; scene: Fingerprint };
  kitchens: { drawing: string; scenes: Record<string, Fingerprint> };
} | null;

/** The model key of an icon element (a ModelIcon). */
function keyOf(icon: ReactNode): string {
  if (!isValidElement<{ modelKey?: string }>(icon) || icon.props.modelKey === undefined) {
    throw new Error("not a model icon");
  }
  return icon.props.modelKey;
}

describe("the shipped pictures", () => {
  it("have one for every dish, every ingredient on a card or list and raw, and every chef", () => {
    const t = createT("en");
    const asked = new Set(CHEFS.map((c) => `chef:${c.id}`));
    for (const { id } of listRecipes()) {
      const card = buildOrderCardData(t, { id: 1, recipeId: id, duration: 1, expiresAtTick: 1 });
      for (const icon of [card.icon, ...card.components.map((c) => c.icon)]) asked.add(keyOf(icon));
      for (const c of dishContents(t, id)) asked.add(c.modelKey);
    }
    for (const { id } of listIngredients()) asked.add(`ingredient:${id}:raw`);
    for (const key of HOW_TO_KEYS) asked.add(key);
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

  // Six kitchens are built here: several seconds when other test files run beside it.
  it("have a backdrop for every chapter, of its kitchen as it is now", { timeout: 30_000 }, () => {
    const now = backdropFingerprints();
    expect(Object.keys(now)).toEqual(CHAPTERS.map((c) => c.id));
    expect(Object.keys(BACKDROP_URLS).sort()).toEqual(Object.keys(now).sort());
    const changed = Object.keys(now).filter(
      (chapter) => !sameFingerprint(now[chapter], saved?.backdrops[chapter]),
    );
    expect(changed, `these kitchens look different now: ${REBUILD}`).toEqual([]);
  });

  it(
    "have a title picture of the chefs and the market as they are now",
    { timeout: 30_000 },
    () => {
      expect(
        sameFingerprint(titleFingerprint(), saved?.title.scene),
        `the title picture looks different now: ${REBUILD}`,
      ).toBe(true);
    },
  );

  it("have a kitchen for the lobby per chapter, as it is now", { timeout: 30_000 }, () => {
    const now = kitchenFingerprints();
    expect(Object.keys(now)).toEqual(CHAPTERS.map((c) => c.id));
    expect(Object.keys(KITCHEN_URLS).sort()).toEqual(Object.keys(now).sort());
    const changed = Object.keys(now).filter(
      (chapter) => !sameFingerprint(now[chapter], saved?.kitchens.scenes[chapter]),
    );
    expect(changed, `these kitchens look different now: ${REBUILD}`).toEqual([]);
  });

  it("were drawn by the drawing code as it is now", () => {
    const changed = `the drawing code changed: ${REBUILD}`;
    expect(codeMark(DRAWING_CODE), changed).toBe(saved?.drawing);
    expect(codeMark(TITLE_DRAWING_CODE), changed).toBe(saved?.title.drawing);
    expect(codeMark(KITCHEN_DRAWING_CODE), changed).toBe(saved?.kitchens.drawing);
  });

  it("are the files their list was written with", () => {
    const names = [
      ...plans.map((p) => p.name),
      ...CHAPTERS.flatMap((c) => [`backdrop-${c.id}`, `kitchen-${c.id}`]),
      "title",
    ];
    expect(Object.keys(saved?.files ?? {}).sort()).toEqual([...names].sort());
    for (const name of names) {
      const file = at(`../src/assets/pictures/${name}.webp`);
      const mark = existsSync(file) ? fileFingerprint(readFileSync(file)) : "missing";
      expect(mark, `${name}.webp does not belong to the list: ${REBUILD}`).toBe(saved?.files[name]);
    }
  });
});

describe.each(CHAPTERS.map((c) => c.id))("the lobby's picture of %s", (chapter) => {
  it("is light", () => {
    const { size } = statSync(at(`../src/assets/pictures/kitchen-${chapter}.webp`));
    expect(size).toBeLessThanOrEqual(90 * 1024);
  });

  it("shows two chefs and three dishes on the counters", () => {
    const { chefs, laid } = KITCHEN_SHOTS[chapter];
    expect(chefs).toHaveLength(2);
    expect(laid.filter(([, , key]) => key.startsWith("dish:"))).toHaveLength(3);
  });
});

describe("the title picture", () => {
  it("is light enough for the first screen", () => {
    expect(statSync(at("../src/assets/pictures/title.webp")).size).toBeLessThanOrEqual(600 * 1024);
  });

  it(
    "keeps its chefs, faces and dishes, left of where the menu stands",
    { timeout: 30_000 },
    () => {
      const { kit, scene, camera } = createTitleStage();
      const chefs = scene.children.filter((o) => o.name.startsWith("chef:"));
      expect(chefs).toHaveLength(TITLE.chefs.length);
      for (const chef of chefs) {
        const corner = new Vector3();
        const seen = new Box3();
        chef.traverseVisible((o) => {
          if (!(o instanceof Mesh)) return;
          const at = (o.geometry as BufferGeometry).getAttribute("position");
          for (let i = 0; i < at.count; i += 1)
            seen.expandByPoint(
              corner.fromBufferAttribute(at, i).applyMatrix4(o.matrixWorld).project(camera),
            );
        });
        // Shares of the picture's half: 0 is its middle. The plate begins at 59 % of the width.
        expect(seen.min.x, chef.name).toBeGreaterThan(-1);
        expect(seen.max.x, chef.name).toBeLessThan(0.18);
        expect(seen.min.y, chef.name).toBeGreaterThan(-1);
        expect(seen.max.y, chef.name).toBeLessThan(1);
      }
      kit.dispose();
    },
  );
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

  it.each<[string, (material: ShaderMaterial) => void]>([
    ["colour", ({ uniforms }) => (uniforms["tint"]!.value as Color).set("#123457")],
    [
      "texture",
      ({ uniforms }) => ((uniforms["map"]!.value as DataTexture).image.data as Uint8Array).fill(9),
    ],
  ])("notices a change of a shader's %s", (_, change) => {
    const material = new ShaderMaterial({
      uniforms: {
        tint: { value: new Color("#123456") },
        map: { value: new DataTexture(new Uint8Array(4), 1, 1) },
      },
    });
    const mesh = new Mesh(new BoxGeometry(), material);
    const before = sceneFingerprint(mesh);
    change(material);
    expect(sameFingerprint(before, sceneFingerprint(mesh))).toBe(false);
  });

  it("notices a change of the order parts are drawn in", () => {
    const mesh = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ transparent: true }));
    const before = sceneFingerprint(mesh);
    mesh.renderOrder = 1;
    expect(sameFingerprint(before, sceneFingerprint(mesh))).toBe(false);
  });

  it("notices a change in a shader's list of vectors", () => {
    const material = new ShaderMaterial({ uniforms: { spots: { value: [new Vector4()] } } });
    const mesh = new Mesh(new BoxGeometry(), material);
    const before = sceneFingerprint(mesh);
    (material.uniforms["spots"]!.value as Vector4[])[0]!.w = 0.001;
    expect(sameFingerprint(before, sceneFingerprint(mesh))).toBe(false);
  });

  it("of code does not depend on the line endings", () => {
    expect(codeFingerprint("a;\r\nb;\r\n")).toBe(codeFingerprint("a;\nb;\n"));
    expect(codeFingerprint("a;\nb;\n")).not.toBe(codeFingerprint("a;\nc;\n"));
  });
});
