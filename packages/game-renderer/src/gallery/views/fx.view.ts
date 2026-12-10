import {
  Box3,
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
} from "three";
import {
  createFxSystem,
  fxColorFor,
  FX_BURST_KINDS,
  FX_LOOP_KINDS,
  type FxBurstKind,
  type FxLoopKind,
  type FxOptions,
} from "../../fx/index";
import { getModelMeta } from "../../meta";
import { THEMES } from "../../style/palette";
import { preset } from "./preset";
import type { GalleryContext, GalleryPreset, GalleryView } from "./types";

const CELL = 1.8;
const ROW = 2.6;
/** The height of a counter top, so effects sit where they do in the game. */
const TOP = 0.62;
/** Seconds the loops run before the page's time 0, so every preset shows them in steady state. */
const PREWARM = 3;
/** Bursts fire at time 0 and again every this many seconds (only the live page gets that far). */
const REFIRE = 2;

interface BurstCell {
  readonly kind: FxBurstKind;
  /** On the floor (a dash, a fall into water) or on a counter. */
  readonly onFloor: boolean;
  readonly options: FxOptions;
}
const BURST_CELLS: readonly BurstCell[] = FX_BURST_KINDS.map((kind) => ({
  kind,
  onFloor: kind === "dashPuff" || kind === "splash",
  options: kind === "chopFlecks" ? { color: fxColorFor("carrot") } : {},
}));

/** Loops drawn over real cookware, emitting from its anchors.fx. */
const VESSEL: Readonly<Partial<Record<FxLoopKind, string>>> = {
  steam: "cookware:pot",
  frySpatter: "cookware:pan",
};

/** Where each other loop emits, above the counter top. */
const LOOP_HEIGHT: Readonly<Record<FxLoopKind, number>> = {
  steam: 0.3,
  frySpatter: 0.1,
  grillSmoke: 0.1,
  smoke: 0.2,
  flames: 0.02,
  extinguisherSpray: 0.15,
};

async function build(ctx: GalleryContext): Promise<Box3> {
  const { kit, scene, params } = ctx;
  const theme = THEMES[params.theme];
  const content = new Group();
  scene.add(content);
  const columns = Math.max(FX_BURST_KINDS.length, FX_LOOP_KINDS.length);
  const width = columns * CELL;

  const floor = new Mesh(
    new PlaneGeometry(width + 1, 2 * ROW + 1),
    new MeshStandardMaterial({ color: theme.floorA, roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  content.add(floor);
  const counterGeometry = new BoxGeometry(0.9, TOP, 0.9);
  counterGeometry.translate(0, TOP / 2, 0);
  const counterMaterial = new MeshStandardMaterial({ color: theme.counterTop, roughness: 0.8 });
  const counter = (x: number, z: number): void => {
    const mesh = new Mesh(counterGeometry, counterMaterial);
    mesh.position.set(x, 0, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    content.add(mesh);
  };
  const columnX = (i: number, count: number): number => (i - (count - 1) / 2) * CELL;

  const fx = createFxSystem(kit);
  scene.add(fx.root);

  // Back row: the loops, each following an object as the game does: steam over the real pot and spatter over the
  // real pan (through their anchors.fx), the others over an emitter on the counter.
  for (const [i, kind] of FX_LOOP_KINDS.entries()) {
    const x = columnX(i, FX_LOOP_KINDS.length);
    const z = -ROW / 2;
    counter(x, z);
    const vessel = VESSEL[kind];
    let blockout = false;
    if (vessel !== undefined) {
      const model = await kit.registry.create(vessel, { theme: params.theme });
      model.position.set(x, TOP, z);
      model.traverse((child) => {
        child.castShadow = true;
      });
      content.add(model);
      fx.loop(kind, model);
      blockout = getModelMeta(model)?.blockout === true;
    } else {
      const emitter = new Group();
      const spray = kind === "extinguisherSpray";
      emitter.position.set(spray ? x - 0.45 : x, TOP + LOOP_HEIGHT[kind], z);
      content.add(emitter);
      fx.loop(kind, emitter, spray ? { direction: { x: 1, y: 0, z: 0.25 } } : {});
    }
    ctx.addLabel(kind, new Vector3(x, 0, z + 0.7), { blockout });
  }

  // Front row: the bursts.
  const bursts = BURST_CELLS.map((cell, i) => {
    const x = columnX(i, BURST_CELLS.length);
    const z = ROW / 2;
    if (!cell.onFloor) counter(x, z);
    ctx.addLabel(cell.kind, new Vector3(x, 0, z + 0.7));
    return { ...cell, at: new Vector3(x, cell.onFloor ? 0.05 : TOP + 0.02, z) };
  });

  for (let i = 0; i < PREWARM * 60; i += 1) kit.update(1 / 60, null);
  const fire = (): void => {
    for (const b of bursts) fx.burst(b.kind, b.at, b.options);
  };
  fire();
  let sinceFire = 0;
  kit.own({
    update(dt) {
      sinceFire += dt;
      if (sinceFire >= REFIRE) {
        sinceFire -= REFIRE;
        fire();
      }
    },
    dispose() {
      counterGeometry.dispose();
      counterMaterial.dispose();
    },
  });

  scene.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(floor);
  bounds.max.y = 1.2;
  return bounds;
}

const p = (name: string, params: Parameters<typeof preset>[2]): GalleryPreset =>
  preset("fx", name, params);

/** Bursts fire at t = 0: early, rising, mid, falling and late stills; loops are in steady state in all of them. */
const FX_PRESETS: readonly GalleryPreset[] = [
  p("fx-early", { t: 0.1 }),
  p("fx-rise", { t: 0.25 }),
  p("fx", { t: 0.45 }),
  p("fx-fall", { t: 0.8 }),
  p("fx-late", { t: 1.2 }),
  p("fx-night", { t: 0.25, theme: "night-market" }),
  p("fx-night-late", { t: 1.2, theme: "night-market" }),
  p("fx-game", { t: 0.25, px: 55 }),
  p("fx-night-game", { t: 0.25, px: 55, theme: "night-market" }),
  p("fx-low", { t: 0.25, quality: "low" }),
  p("fx-sunset", { t: 0.25, theme: "floating-restaurant" }),
  p("fx-sunset-game", { t: 0.25, px: 55, theme: "floating-restaurant" }),
];

export const view: GalleryView = { name: "fx", presets: FX_PRESETS, build };
