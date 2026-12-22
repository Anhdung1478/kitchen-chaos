import { getLevel } from "@kc/game-content";
import { loadLevel } from "@kc/game-core";
import { fitGameCamera, yawFromGridDirection } from "@kc/game-renderer";
import { Box3, OrthographicCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { hudFitOptions, levelBox } from "./cameraFit";
import { hudLayoutFor } from "../ui/hudLayout";
import { facingToRotationY } from "./coords";

const starter = loadLevel(getLevel("starter-kitchen"), 2);

/** The difference of two angles, in [-π, π). */
function angleDiff(a: number, b: number): number {
  const d = a - b;
  return d - 2 * Math.PI * Math.floor((d + Math.PI) / (2 * Math.PI));
}

describe("levelBox", () => {
  it("spans the starter kitchen from the floor to the back wall's top", () => {
    const box = levelBox(starter);
    expect(box.min.toArray()).toEqual([0, 0, 0]);
    expect(box.max.toArray()).toEqual([14, 1.3, 10]);
  });

  it("writes into the box it is given", () => {
    const out = new Box3();
    expect(levelBox(starter, out)).toBe(out);
    expect(out.max.x).toBe(14);
  });
});

describe("hudFitOptions", () => {
  it("turns the HUD layout for the window size into viewport fractions", () => {
    expect(hudFitOptions({ width: 1280, height: 720 })).toEqual({
      hudTop: 140 / 720,
      hudBottom: 24 / 720,
    });
    expect(hudFitOptions({ width: 640, height: 360 })).toEqual({
      hudTop: 77 / 360,
      hudBottom: (24 * 0.55) / 360,
    });
  });

  it.each([
    [640, 360],
    [1024, 576],
    [1280, 720],
    [1920, 1080],
    [2560, 1080],
  ])("frames the whole kitchen inside the HUD bands at %i×%i", (width, height) => {
    const viewport = { width, height };
    const layout = hudLayoutFor(viewport);
    const camera = new OrthographicCamera();
    const box = levelBox(starter);
    fitGameCamera(camera, box, viewport, hudFitOptions(viewport));
    const p = new Vector3();
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        for (const z of [box.min.z, box.max.z]) {
          p.set(x, y, z).project(camera);
          const px = ((p.x + 1) / 2) * viewport.width;
          const py = ((1 - p.y) / 2) * viewport.height;
          expect(px, `x of (${x}, ${y}, ${z})`).toBeGreaterThanOrEqual(0);
          expect(px, `x of (${x}, ${y}, ${z})`).toBeLessThanOrEqual(viewport.width);
          expect(py, `y of (${x}, ${y}, ${z})`).toBeGreaterThanOrEqual(layout.band - 0.5);
          expect(py, `y of (${x}, ${y}, ${z})`).toBeLessThanOrEqual(height - layout.bottom + 0.5);
        }
      }
    }
  });
});

describe("facingToRotationY against the renderer", () => {
  it("matches yawFromGridDirection for every wire facing byte", () => {
    for (let f = 0; f < 256; f++) {
      const theta = (f * 2 * Math.PI) / 256;
      const expected = yawFromGridDirection(Math.cos(theta), Math.sin(theta));
      expect(Math.abs(angleDiff(facingToRotationY(theta), expected)), `byte ${f}`).toBeLessThan(
        1e-9,
      );
    }
  });
});
