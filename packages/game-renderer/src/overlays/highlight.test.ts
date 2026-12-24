import {
  BoxGeometry,
  type BufferGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  Scene,
  ShaderChunk,
  ShaderMaterial,
  SkinnedMesh,
  Vector3,
  type Object3D,
} from "three";
import { describe, expect, it } from "vitest";
import { createRendererKit } from "../kit";
import { CAMERA_ELEVATION_DEG } from "../scene/camera";
import { DIMENSIONS } from "../style/proportions";
import { createContactShadow } from "./contact-shadow";
import {
  createTargetHighlight,
  HIGHLIGHT_FRAGMENT,
  HIGHLIGHT_PULSE_HZ,
  HIGHLIGHT_VERTEX,
  HIGHLIGHT_WIDTH,
  highlightPulse,
} from "./highlight";
import { buildSmoothHull } from "./smooth-hull";

function boxes(count: number, material = new MeshBasicMaterial()): Group {
  const group = new Group();
  for (let i = 0; i < count; i += 1) {
    const mesh = new Mesh(new BoxGeometry(0.4, 0.4, 0.4), material);
    mesh.position.x = i;
    group.add(mesh);
  }
  return group;
}

const hulls = (root: Object3D): Mesh[] =>
  root.children.filter((c): c is Mesh => (c as Mesh).isMesh);
const visible = (root: Object3D): Mesh[] => hulls(root).filter((m) => m.visible);

describe("TargetHighlight", () => {
  it("makes one hull per visible mesh, sharing geometry and one material", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    const target = boxes(3);
    target.children[2]!.visible = false;
    highlight.setTarget(target);
    const shown = visible(highlight.root);
    expect(shown).toHaveLength(2);
    const sources = target.children as Mesh[];
    for (const [i, hull] of shown.entries()) {
      const source = sources[i]?.geometry;
      expect(hull.geometry.getAttribute("position")).toBe(source?.getAttribute("position"));
      expect(hull.geometry.index).toBe(source?.index);
      expect(hull.geometry.getAttribute("aSmooth").count).toBe(
        source?.getAttribute("position").count,
      );
    }
    const material = kit.materials.custom<ShaderMaterial>("overlay-hull", () => {
      throw new Error("must exist");
    });
    for (const hull of shown) expect(hull.material).toBe(material);
    expect(material.side).toBe(1);
    expect(material.depthWrite).toBe(true);
    kit.dispose();
  });

  it("holds a hidden hull of each kind from the start, for the scene's compile to find both programs", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    expect(visible(highlight.root)).toEqual([]);
    const names = ["overlay-hull", "overlay-hull-instanced"].map((name) =>
      kit.materials.custom<ShaderMaterial>(name, () => {
        throw new Error("must exist");
      }),
    );
    const made = hulls(highlight.root);
    expect(made.map((hull) => hull.material)).toEqual(names);
    expect(made.map((hull) => (hull as InstancedMesh).isInstancedMesh === true)).toEqual([
      false,
      true,
    ]);
    // Without a position attribute three.js would compile them a program that no outline draws with.
    for (const hull of made) expect(hull.geometry.getAttribute("position")).toBeDefined();
    // The first targets take these, not others.
    highlight.setTarget(boxes(1));
    expect(hulls(highlight.root)).toEqual(made);
    highlight.setTarget(new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 2));
    expect(hulls(highlight.root)).toEqual(made);
    kit.dispose();
  });

  it("keeps the pool when the target shrinks, hides the extra and clears on null", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    // Four, and the instanced one that is there from the start.
    highlight.setTarget(boxes(4));
    expect(hulls(highlight.root)).toHaveLength(5);
    highlight.setTarget(boxes(1));
    expect(hulls(highlight.root)).toHaveLength(5);
    expect(visible(highlight.root)).toHaveLength(1);
    highlight.setTarget(null);
    expect(visible(highlight.root)).toHaveLength(0);
    kit.dispose();
  });

  it("never touches the target's materials or children", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    const material = new MeshBasicMaterial({ color: 0x123456 });
    const target = boxes(2, material);
    const before = target.children.length;
    const materialsCreated = kit.materials.stats().created;
    highlight.setTarget(target);
    kit.update(1 / 60, null);
    expect((target.children[0] as Mesh).material).toBe(material);
    expect(target.children).toHaveLength(before);
    expect(material.color.getHex()).toBe(0x123456);
    expect(kit.materials.stats().created).toBe(materialsCreated);
    kit.dispose();
  });

  it("follows a target that moves, with the target's world matrix", () => {
    const kit = createRendererKit();
    const scene = new Scene();
    const highlight = createTargetHighlight(kit);
    scene.add(highlight.root);
    const target = boxes(1);
    scene.add(target);
    highlight.setTarget(target);
    target.position.set(3, 0, -2);
    target.scale.setScalar(0.55);
    kit.update(1 / 60, null);
    const hull = visible(highlight.root)[0];
    const position = new Vector3().setFromMatrixPosition(hull?.matrixWorld ?? new Matrix4());
    expect(position.distanceTo(new Vector3(3, 0, -2))).toBeLessThan(1e-6);
    expect(hull?.matrixWorld.elements[0]).toBeCloseTo(0.55);
    expect(hull?.matrixAutoUpdate).toBe(false);
    kit.dispose();
  });

  it("outlines a station proxy that is not in any scene, and dynamic children added later", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    const proxy = boxes(1);
    proxy.position.set(2, 0, 2);
    highlight.setTarget(proxy);
    kit.update(1 / 60, null);
    expect(visible(highlight.root)).toHaveLength(1);
    proxy.add(new Mesh(new BoxGeometry(0.1, 0.1, 0.1), new MeshBasicMaterial()));
    kit.update(1 / 60, null);
    expect(visible(highlight.root)).toHaveLength(2);
    kit.dispose();
  });

  it("outlines an instanced mesh with its own instance matrices", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    const instanced = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), 5);
    instanced.count = 3;
    highlight.setTarget(instanced);
    const hull = highlight.root.children.find((c) => (c as InstancedMesh).isInstancedMesh) as
      InstancedMesh | undefined;
    expect(hull?.visible).toBe(true);
    expect(hull?.instanceMatrix).toBe(instanced.instanceMatrix);
    expect(hull?.count).toBe(3);
    expect(hull?.geometry.getAttribute("position")).toBe(
      instanced.geometry.getAttribute("position"),
    );
    highlight.setTarget(null);
    expect(hull?.visible).toBe(false);
    kit.dispose();
  });

  it("gives instanced and plain hulls separate materials, and one slot colour for both", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    const target = new Group();
    target.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial()));
    target.add(new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), 2));
    highlight.setTarget(target);
    const hulls = highlight.root.children as Mesh[];
    const plain = hulls.find((c) => !(c as InstancedMesh).isInstancedMesh);
    const instanced = hulls.find((c) => (c as InstancedMesh).isInstancedMesh);
    expect(plain?.material).toBeDefined();
    expect(instanced?.material).toBeDefined();
    expect(plain?.material).not.toBe(instanced?.material);
    highlight.setSlot(2);
    const colors = [plain, instanced].map((m) =>
      ((m?.material as ShaderMaterial).uniforms["uColor"]?.value as { getHex(): number }).getHex(),
    );
    expect(colors[0]).toBe(colors[1]);
    // Both read the kit's time.
    expect((instanced?.material as ShaderMaterial).uniforms["uTime"]).toBe(kit.time);
    kit.dispose();
  });

  it("changes the outline colour with one uniform", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    const material = kit.materials.custom<ShaderMaterial>("overlay-hull", () => {
      throw new Error("must exist");
    });
    const color = material.uniforms["uColor"]?.value as { getHex(): number };
    const coral = color.getHex();
    highlight.setSlot(1);
    expect(color.getHex()).not.toBe(coral);
    kit.dispose();
  });

  it("releases a target that is taken out of its scene, and every reference when cleared", () => {
    const kit = createRendererKit();
    const scene = new Scene();
    const highlight = createTargetHighlight(kit);
    scene.add(highlight.root);
    const target = boxes(2);
    scene.add(target);
    highlight.setTarget(target);
    expect(visible(highlight.root)).toHaveLength(2);
    scene.remove(target);
    kit.update(1 / 60, null);
    expect(visible(highlight.root)).toHaveLength(0);
    const source = (target.children[0] as Mesh).geometry;
    expect(hulls(highlight.root).some((h) => h.geometry === source)).toBe(false);
    kit.dispose();
  });

  it("does not leak when the target changes sixty times a second", () => {
    const kit = createRendererKit();
    const scene = new Scene();
    const warm = createTargetHighlight(kit);
    warm.setTarget(boxes(1));
    warm.dispose();
    const objects = (): number => {
      let n = 0;
      scene.traverse(() => (n += 1));
      return n;
    };
    const startObjects = objects();
    const startMaterials = kit.materials.stats().created;
    const startGeometries = kit.geometries.stats().entries;
    for (let i = 0; i < 600; i += 1) {
      const highlight = createTargetHighlight(kit);
      scene.add(highlight.root);
      highlight.setTarget(boxes(1 + (i % 4)));
      kit.update(1 / 60, null);
      highlight.setTarget(null);
      highlight.dispose();
    }
    expect(objects()).toBe(startObjects);
    expect(kit.materials.stats().created).toBe(startMaterials);
    expect(kit.geometries.stats().entries).toBe(startGeometries);
    // One long-lived highlight switching targets: the pool is bounded by the largest target.
    const one = createTargetHighlight(kit);
    scene.add(one.root);
    for (let i = 0; i < 600; i += 1) {
      one.setTarget(boxes(1 + (i % 4)));
      if (i % 5 === 0) one.setTarget(null);
    }
    expect(one.root.children.length).toBe(5);
    one.dispose();
    expect(objects()).toBe(startObjects);
    kit.dispose();
  });

  it("builds each hull geometry once per source geometry and frees it with the source", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    const target = boxes(1);
    highlight.setTarget(target);
    const first = visible(highlight.root)[0]?.geometry;
    highlight.setTarget(null);
    highlight.setTarget(target);
    expect(visible(highlight.root)[0]?.geometry).toBe(first);
    let disposed = false;
    first?.addEventListener("dispose", () => {
      disposed = true;
    });
    (target.children[0] as Mesh).geometry.dispose();
    expect(disposed).toBe(true);
    kit.dispose();
  });

  it("skips noOutline meshes, transparent meshes that cast no shadow, and skinned meshes", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    const target = new Group();
    const solid = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    const marked = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    marked.userData["noOutline"] = true;
    const glass = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial({ transparent: true }));
    const castingGlass = new Mesh(
      new BoxGeometry(1, 1, 1),
      new MeshBasicMaterial({ transparent: true }),
    );
    castingGlass.castShadow = true;
    const skinned = new SkinnedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
    target.add(solid, marked, glass, castingGlass, skinned);
    expect(() => highlight.setTarget(target)).not.toThrow();
    expect(visible(highlight.root)).toHaveLength(2);
    kit.dispose();
  });

  it("never outlines a contact shadow", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    const target = boxes(1);
    target.add(createContactShadow(kit, 0.3));
    highlight.setTarget(target);
    expect(visible(highlight.root)).toHaveLength(1);
    kit.dispose();
  });

  it("gives hull directions without a split at box edges and outward ones on a thin rim", () => {
    const box = new BoxGeometry(1, 1, 1);
    const hull = buildSmoothHull(box);
    const smooth = hull.getAttribute("aSmooth");
    const position = box.getAttribute("position");
    const seen = new Map<string, string>();
    for (let i = 0; i < position.count; i += 1) {
      const place = [position.getX(i), position.getY(i), position.getZ(i)].join();
      const direction = [smooth.getX(i), smooth.getY(i), smooth.getZ(i)]
        .map((v) => v.toFixed(4))
        .join();
      expect(seen.get(place) ?? direction).toBe(direction);
      seen.set(place, direction);
      expect(Math.hypot(smooth.getX(i), smooth.getY(i), smooth.getZ(i))).toBeCloseTo(1);
      // A corner direction points away from the centre on every axis.
      expect(smooth.getX(i) * position.getX(i)).toBeGreaterThan(0);
    }
    const plate = new CylinderGeometry(0.3, 0.3, 0.02, 24);
    const plateHull = buildSmoothHull(plate);
    const plateDirection = plateHull.getAttribute("aSmooth");
    const plateAt = plate.getAttribute("position");
    let rim = 0;
    for (let i = 0; i < plateAt.count; i += 1) {
      const radial = Math.hypot(plateAt.getX(i), plateAt.getZ(i));
      if (radial < 0.29) continue;
      rim += 1;
      const outward =
        (plateDirection.getX(i) * plateAt.getX(i) + plateDirection.getZ(i) * plateAt.getZ(i)) /
        radial;
      expect(outward).toBeGreaterThan(0.3);
    }
    expect(rim).toBeGreaterThan(24);
  });

  it.each([
    ["the front", 0],
    ["the right", 1],
    ["the back", 2],
    ["the left", 3],
  ])(
    "marks all four edges of a counter that faces %s, also between two others",
    (_way, quarter) => {
      const kit = createRendererKit();
      const highlight = createTargetHighlight(kit);
      const row = new Group();
      for (const [x, z] of [
        [0, 0],
        [-1, 0],
        [1, 0],
        [0, -1],
        [0, 1],
      ] as const) {
        const counter = kit.registry.createSync("station:counter", { theme: "starter-kitchen" });
        counter.position.set(x, 0, z);
        counter.rotation.y = (quarter * Math.PI) / 2;
        row.add(counter);
      }
      highlight.setTarget(row.children[0] ?? null);
      row.updateMatrixWorld(true);
      const elevation = (CAMERA_ELEVATION_DEG * Math.PI) / 180;
      const down = new Vector3(0, -Math.sin(elevation), -Math.cos(elevation));
      /** What the match camera sees at a point at the height of the counter tops; +z is where the counter faces. */
      const seen = (x: number, z: number): Object3D | undefined => {
        const from = new Vector3(x, DIMENSIONS.counterTop, z)
          .applyAxisAngle(new Vector3(0, 1, 0), (quarter * Math.PI) / 2)
          .addScaledVector(down, -5);
        return new Raycaster(from, down).intersectObjects([...visible(highlight.root), row])[0]
          ?.object;
      };
      const [hull] = visible(highlight.root);
      expect(visible(highlight.root)).toHaveLength(1);
      // Just inside and just outside the edges, along the whole length of each.
      for (const along of [-0.45, 0, 0.45]) {
        for (const across of [0.47, 0.51]) {
          expect(seen(across, along)).toBe(hull);
          expect(seen(-across, along)).toBe(hull);
          expect(seen(along, -across)).toBe(hull);
        }
        expect(seen(along, 0.52)).toBe(hull);
      }
      // The top itself and the neighbours' stay free.
      for (const [x, z] of [
        [0, 0],
        [0.4, 0.4],
        [-0.6, 0],
        [0.6, 0],
        [0, -0.6],
        [0, 0.65],
      ] as const) {
        expect(seen(x, z)).not.toBe(hull);
      }
      kit.dispose();
    },
  );

  it("gives every station with a counter top one band of eight triangles, and the others none", () => {
    const kit = createRendererKit();
    const corners = (geometry: BufferGeometry): number =>
      geometry.index?.count ?? geometry.getAttribute("position").count;
    for (const [type, extra] of [
      ["counter", 8],
      ["board", 8],
      ["stove", 8],
      ["sink", 8],
      ["plate-stack", 8],
      ["bowl-stack", 8],
      ["dirty-return", 8],
      ["serving-window", 8],
      ["grill", 0],
      ["crate", 0],
      ["trash", 0],
    ] as const) {
      const model = kit.registry.createSync(`station:${type}`, { theme: "night-market" });
      let added = 0;
      model.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh || mesh.userData["noOutline"] === true) return;
        const hull = buildSmoothHull(mesh.geometry);
        added += (corners(hull) - corners(mesh.geometry)) / 3;
        // One outline direction for every position, or the draw reads past the end of a buffer.
        expect(hull.getAttribute("aSmooth").count).toBe(hull.getAttribute("position").count);
      });
      expect(added, type).toBe(extra);
    }
    kit.dispose();
  });

  it("does not dispose a hull that shares the source's matrices, and stops sharing when hidden", () => {
    const kit = createRendererKit();
    const highlight = createTargetHighlight(kit);
    const instanced = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), 2);
    highlight.setTarget(instanced);
    const hull = highlight.root.children.find(
      (c) => (c as InstancedMesh).isInstancedMesh,
    ) as InstancedMesh;
    const mine = hull.instanceMatrix;
    expect(mine).toBe(instanced.instanceMatrix);
    highlight.setTarget(null);
    expect(hull.instanceMatrix).not.toBe(instanced.instanceMatrix);
    highlight.setTarget(instanced);
    let sourceFreed = false;
    instanced.addEventListener("dispose", () => {
      sourceFreed = true;
    });
    let sharedAtDispose: boolean | null = null;
    hull.addEventListener("dispose", () => {
      sharedAtDispose = hull.instanceMatrix === instanced.instanceMatrix;
    });
    highlight.dispose();
    expect(sharedAtDispose).toBe(false);
    expect(sourceFreed).toBe(false);
    kit.dispose();
  });

  it("uses the documented width, cancels the model scale and pulses 0.85 to 1 at 2 Hz", () => {
    const kit = createRendererKit();
    createTargetHighlight(kit);
    const material = kit.materials.custom<ShaderMaterial>("overlay-hull", () => {
      throw new Error("must exist");
    });
    expect(HIGHLIGHT_WIDTH).toBe(0.075);
    expect(material.uniforms["uWidth"]?.value).toBe(HIGHLIGHT_WIDTH);
    expect(material.uniforms["uTime"]).toBe(kit.time);
    expect(HIGHLIGHT_VERTEX).toContain("uWidth / scale");
    expect(HIGHLIGHT_VERTEX).toContain("length(model[0].xyz)");
    expect(HIGHLIGHT_VERTEX).toContain("aSmooth");
    expect(HIGHLIGHT_FRAGMENT).toContain("0.925 + 0.075 * sin(6.28318530718 * 2.0 * uTime)");
    expect(HIGHLIGHT_PULSE_HZ).toBe(2);
    expect(highlightPulse(0)).toBeCloseTo(0.925);
    expect(highlightPulse(0.125)).toBeCloseTo(1);
    expect(highlightPulse(0.375)).toBeCloseTo(0.85);
    expect(highlightPulse(0.5)).toBeCloseTo(highlightPulse(0));
    kit.dispose();
  });

  it("includes only shader chunks Three has", () => {
    for (const source of [HIGHLIGHT_VERTEX, HIGHLIGHT_FRAGMENT]) {
      for (const match of source.matchAll(/#include <(\w+)>/g)) {
        expect(Object.keys(ShaderChunk), match[1]).toContain(match[1]);
      }
    }
  });
});
