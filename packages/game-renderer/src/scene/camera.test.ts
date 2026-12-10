import { Box3, OrthographicCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { CAMERA_ELEVATION_DEG, fitGameCamera, pixelsPerTile } from "./camera";

const SIN = Math.sin((55 * Math.PI) / 180);
const COS = Math.cos((55 * Math.PI) / 180);
const TOP = 0.16;
const BOTTOM = 0.04;
const MAX_HEIGHT = 1.3;

const SIZES = [
  { w: 14, d: 10 },
  { w: 16, d: 11 },
  { w: 17, d: 10 },
] as const;
const VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 1920, height: 1080 },
  { width: 1000, height: 1000 },
  { width: 3440, height: 500 },
  { width: 300, height: 1200 },
  { width: 64, height: 48 },
  { width: 1, height: 1 },
] as const;

function boundsOf(w: number, d: number, x0 = 0, z0 = 0): Box3 {
  return new Box3(new Vector3(x0, 0, z0), new Vector3(x0 + w, MAX_HEIGHT, z0 + d));
}

function corners(box: Box3): Vector3[] {
  const out: Vector3[] = [];
  for (const x of [box.min.x, box.max.x])
    for (const y of [box.min.y, box.max.y])
      for (const z of [box.min.z, box.max.z]) out.push(new Vector3(x, y, z));
  return out;
}

function ndc(camera: OrthographicCamera, point: Vector3): Vector3 {
  return point.clone().project(camera);
}

/** Hand-derived vertical extent in camera space: the tallest corner is back-top, the lowest front-floor. */
function handVerticalExtent(d: number): number {
  return (d / 2) * SIN + MAX_HEIGHT * COS + (d / 2) * SIN;
}

describe("fitGameCamera", () => {
  it("looks 55 degrees below the horizontal towards -z", () => {
    const camera = new OrthographicCamera();
    fitGameCamera(camera, boundsOf(14, 10), { width: 1280, height: 720 });
    const dir = camera.getWorldDirection(new Vector3());
    expect(dir.z).toBeLessThan(0);
    expect(dir.x).toBeCloseTo(0, 9);
    const below = (Math.asin(-dir.y) * 180) / Math.PI;
    expect(below).toBeCloseTo(CAMERA_ELEVATION_DEG, 2);
    expect(camera.near).toBe(0.1);
    expect(camera.far).toBe(200);
    expect(camera.zoom).toBe(1);
  });

  it("matches the hand-derived frustum for 14 x 10 at 1280 x 720", () => {
    const camera = new OrthographicCamera();
    fitGameCamera(camera, boundsOf(14, 10), { width: 1280, height: 720 }, { margin: 0 });
    // 10/2*sin55 + 1.3*cos55 + 10/2*sin55 = 8.93717 ; usable 0.8 -> H = 11.17146 ; width needs 14 / 1.7778 = 7.875.
    const height = handVerticalExtent(10) / 0.8;
    expect(handVerticalExtent(10)).toBeCloseTo(8.937169, 5);
    expect(camera.top - camera.bottom).toBeCloseTo(height, 9);
    expect(camera.right - camera.left).toBeCloseTo(height * (1280 / 720), 9);
    // With the default margin 0.4 per side: (8.937169 + 0.8) / 0.8 = 12.1715 -> 720 / 12.1715 = 59.15 px.
    fitGameCamera(camera, boundsOf(14, 10), { width: 1280, height: 720 });
    expect(camera.top - camera.bottom).toBeCloseTo((8.937169 + 0.8) / 0.8, 5);
  });

  it("makes the width the limiting axis for a tall narrow window", () => {
    const camera = new OrthographicCamera();
    fitGameCamera(camera, boundsOf(14, 10), { width: 300, height: 1200 }, { margin: 0 });
    // aspect 0.25: H = 14 / 0.25 = 56 (vertical would need only 11.17).
    expect(camera.top - camera.bottom).toBeCloseTo(56, 9);
  });

  for (const { w, d } of SIZES) {
    for (const viewport of VIEWPORTS) {
      const label = `${w}x${d} in ${viewport.width}x${viewport.height}`;
      it(`keeps every corner inside the HUD bands: ${label}`, () => {
        const camera = new OrthographicCamera();
        // Off-centre bounds prove the fit follows the centre.
        const box = boundsOf(w, d, 3, -2);
        fitGameCamera(camera, box, viewport);
        const yMin = -1 + 2 * BOTTOM;
        const yMax = 1 - 2 * TOP;
        for (const c of corners(box)) {
          const p = ndc(camera, c);
          expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
          expect(p.x).toBeGreaterThanOrEqual(-1 - 1e-6);
          expect(p.x).toBeLessThanOrEqual(1 + 1e-6);
          expect(p.y).toBeGreaterThanOrEqual(yMin - 1e-6);
          expect(p.y).toBeLessThanOrEqual(yMax + 1e-6);
          expect(p.z).toBeGreaterThanOrEqual(-1);
          expect(p.z).toBeLessThanOrEqual(1);
        }
      });

      it(`is tight on one axis without margin, and centres in the band: ${label}`, () => {
        const camera = new OrthographicCamera();
        const box = boundsOf(w, d, 3, -2);
        fitGameCamera(camera, box, viewport, { margin: 0 });
        const points = corners(box).map((c) => ndc(camera, c));
        const xs = points.map((p) => p.x);
        const ys = points.map((p) => p.y);
        const spanX = Math.max(...xs) - Math.min(...xs);
        const spanY = Math.max(...ys) - Math.min(...ys);
        const bandHeight = 2 * (1 - TOP - BOTTOM);
        const fillX = spanX / 2;
        const fillY = spanY / bandHeight;
        expect(Math.max(fillX, fillY)).toBeGreaterThanOrEqual(0.98);
        expect(Math.max(fillX, fillY)).toBeLessThanOrEqual(1 + 1e-6);
        const bandCentre = (-1 + 2 * BOTTOM + 1 - 2 * TOP) / 2;
        expect((Math.max(...ys) + Math.min(...ys)) / 2).toBeCloseTo(bandCentre, 6);
        expect((Math.max(...xs) + Math.min(...xs)) / 2).toBeCloseTo(0, 6);
      });
    }
  }

  it("respects custom HUD bands and margin", () => {
    const camera = new OrthographicCamera();
    const box = boundsOf(14, 10);
    fitGameCamera(
      camera,
      box,
      { width: 1280, height: 720 },
      { margin: 1, hudTop: 0.3, hudBottom: 0.1 },
    );
    for (const c of corners(box)) {
      const p = ndc(camera, c);
      expect(p.y).toBeLessThanOrEqual(1 - 0.6 + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(-1 + 0.2 - 1e-6);
    }
  });

  it("applies the fixed pose but not the frustum for a degenerate viewport or empty bounds", () => {
    const bad = [
      { width: 0, height: 720 },
      { width: 1280, height: 0 },
      { width: -5, height: 720 },
      { width: 1280, height: -1 },
      { width: Number.NaN, height: 720 },
      { width: 1280, height: Number.POSITIVE_INFINITY },
    ];
    const box = boundsOf(14, 10);
    const reference = new OrthographicCamera();
    fitGameCamera(reference, box, { width: 1280, height: 720 });
    for (const viewport of bad) {
      const camera = new OrthographicCamera();
      const frustum = [camera.left, camera.right, camera.top, camera.bottom];
      fitGameCamera(camera, box, viewport);
      expect([camera.left, camera.right, camera.top, camera.bottom]).toEqual(frustum);
      expect(camera.near).toBe(0.1);
      expect(camera.far).toBe(200);
      expect(camera.position.toArray()).toEqual(
        new OrthographicCamera().position.set(7, SIN * 50, 5 + COS * 50).toArray(),
      );
      const dir = camera.getWorldDirection(new Vector3());
      expect((Math.asin(-dir.y) * 180) / Math.PI).toBeCloseTo(55, 6);
      expect(camera.projectionMatrix.toArray().every(Number.isFinite)).toBe(true);
      // A later valid call equals a valid first call.
      fitGameCamera(camera, box, { width: 1280, height: 720 });
      expect(camera.projectionMatrix.toArray()).toEqual(reference.projectionMatrix.toArray());
      expect(camera.matrixWorld.toArray()).toEqual(reference.matrixWorld.toArray());
    }
    const camera = new OrthographicCamera();
    fitGameCamera(camera, new Box3(), { width: 100, height: 100 });
    expect(camera.position.toArray()).toEqual([0, SIN * 50, COS * 50]);
    expect(camera.near).toBe(0.1);
    expect(camera.far).toBe(200);
  });

  it("stays finite and keeps the centre in view for a zero-volume box", () => {
    for (const margin of [0, 0.4]) {
      const camera = new OrthographicCamera();
      const point = new Vector3(4, 0.5, -3);
      fitGameCamera(
        camera,
        new Box3(point.clone(), point.clone()),
        { width: 1280, height: 720 },
        { margin },
      );
      expect(camera.projectionMatrix.toArray().every(Number.isFinite)).toBe(true);
      expect(camera.position.toArray().every(Number.isFinite)).toBe(true);
      const p = point.clone().project(camera);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
      expect(p.y).toBeGreaterThanOrEqual(-1 + 2 * BOTTOM);
      expect(p.y).toBeLessThanOrEqual(1 - 2 * TOP);
    }
  });

  it("is tight on one axis at the default margin, measured against the margin-grown extents", () => {
    for (const { w, d } of SIZES) {
      for (const viewport of VIEWPORTS) {
        const camera = new OrthographicCamera();
        fitGameCamera(camera, boundsOf(w, d), viewport);
        // Content with its margin fills the width or the band exactly.
        const widthFill = (w + 0.8) / (camera.right - camera.left);
        const bandFill =
          (handVerticalExtent(d) + 0.8) / ((camera.top - camera.bottom) * (1 - TOP - BOTTOM));
        expect(Math.max(widthFill, bandFill)).toBeGreaterThanOrEqual(0.98);
        expect(Math.max(widthFill, bandFill)).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  });

  it("is fully replaced by a second call with different bounds", () => {
    const camera = new OrthographicCamera();
    fitGameCamera(camera, boundsOf(17, 10, 5, 5), { width: 800, height: 600 });
    fitGameCamera(camera, boundsOf(14, 10), { width: 1280, height: 720 });
    const fresh = new OrthographicCamera();
    fitGameCamera(fresh, boundsOf(14, 10), { width: 1280, height: 720 });
    expect(camera.zoom).toBe(1);
    expect(camera.up.toArray()).toEqual([0, 1, 0]);
    expect(camera.projectionMatrix.toArray()).toEqual(fresh.projectionMatrix.toArray());
    expect(camera.matrixWorld.toArray()).toEqual(fresh.matrixWorld.toArray());
  });

  it("never produces NaN for absurd HUD bands or aspect ratios", () => {
    const camera = new OrthographicCamera();
    fitGameCamera(
      camera,
      boundsOf(14, 10),
      { width: 1e6, height: 1 },
      { hudTop: 0.7, hudBottom: 0.5 },
    );
    expect(camera.projectionMatrix.toArray().every(Number.isFinite)).toBe(true);
    expect(camera.position.toArray().every(Number.isFinite)).toBe(true);
    fitGameCamera(camera, boundsOf(14, 10), { width: 1, height: 1e6 });
    expect(camera.projectionMatrix.toArray().every(Number.isFinite)).toBe(true);
  });
});

describe("pixelsPerTile", () => {
  it("is between 40 and 70 for 14 x 10 at 1280 x 720", () => {
    const camera = new OrthographicCamera();
    fitGameCamera(camera, boundsOf(14, 10), { width: 1280, height: 720 });
    const ppt = pixelsPerTile(camera, 720);
    expect(ppt).toBeGreaterThan(40);
    expect(ppt).toBeLessThan(70);
    expect(ppt).toBeCloseTo(720 / ((8.937169 + 0.8) / 0.8), 4);
  });

  it("scales with zoom and returns 0 for a degenerate frustum", () => {
    const camera = new OrthographicCamera(-2, 2, 1, -1);
    expect(pixelsPerTile(camera, 300)).toBe(150);
    camera.zoom = 2;
    expect(pixelsPerTile(camera, 300)).toBe(300);
    camera.top = camera.bottom;
    expect(pixelsPerTile(camera, 300)).toBe(0);
  });
});
