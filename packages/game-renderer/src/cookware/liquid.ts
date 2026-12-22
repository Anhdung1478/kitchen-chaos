import { Mesh, type BufferGeometry, type Object3D } from "three";
import { bakeParts, type PartSpec } from "../geometry.js";
import { meltingSquares } from "../ingredients/pantry/curry-block.js";
import { heapPart, riceGrains } from "../ingredients/pantry/rice.js";
import { sunkBone } from "../ingredients/proteins/soup-bones.js";
import type { IngredientId, IngredientState, CookwareId } from "../keys.js";
import type { RendererKit } from "../kit.js";
import { markDynamic } from "../meta.js";
import { FOOD, PALETTE } from "../style/palette.js";

/** What a vessel is filled with up to its anchor. `rice` is cooked rice, which has taken up its water. */
export type LiquidKind = "none" | "water" | "broth" | "curry" | "rice" | "oil";
type Visible = Exclude<LiquidKind, "none">;

const LIQUID_KINDS: readonly Visible[] = ["water", "broth", "curry", "rice", "oil"];
const LIQUID_COLORS: Readonly<Record<Visible, number>> = {
  water: PALETTE.water,
  broth: FOOD["soup-bones"].broth,
  curry: FOOD["curry-block"].sauce,
  rice: FOOD.rice.cookedShade,
  oil: FOOD.egg.crisp,
};
/** The radius of a pot's soup that the pieces below were measured for. */
const PIECES_RADIUS = 0.25;

/** What stands out of the surface and tells one full pot from another: the bone of the broth, melting squares of curry, grains. */
function surfacePieces(
  kit: RendererKit,
  kind: Visible,
  { radius, height }: LiquidShape,
): PartSpec[] {
  if (radius < PIECES_RADIUS) return [];
  const top = height / 2;
  if (kind === "broth") return sunkBone(1, [0.01, top + 0.06, -0.02], 0.5);
  if (kind === "curry") return meltingSquares(top + 0.045, 1.25);
  if (kind === "rice") {
    const heap = { radius: radius * 0.92, height: 0.075, y: top };
    return [
      heapPart(heap, FOOD.rice.cookedShade),
      ...riceGrains(kit.geometries, heap, {
        count: 80,
        seed: 35,
        size: 0.055,
        color: FOOD.rice.cooked,
      }),
    ];
  }
  return [];
}

type LiquidSet = Readonly<Record<Visible, BufferGeometry>>;

/**
 * Which geometries a liquid mesh may show. Keyed by geometry, so every clone of a model finds the same set through
 * the geometry it holds, and nothing per instance is stored on shared objects.
 */
const LIQUID_SETS = new WeakMap<BufferGeometry, LiquidSet>();

export interface LiquidShape {
  readonly radius: number;
  readonly height: number;
  /** The mesh's y: the liquid surface. */
  readonly y: number;
  /** True for a vessel whose only liquid is water (the steamer's ring under the slats). */
  readonly waterOnly?: boolean;
}

/**
 * The hidden, dynamic `liquid` child of a vessel: a thin disc with one cached geometry per liquid kind
 * (`liquid:<vessel>:<kind>`), drawn with the shared liquid material.
 */
export function createLiquidMesh(kit: RendererKit, vessel: string, shape: LiquidShape): Mesh {
  const build = (kind: Visible): BufferGeometry =>
    kit.geometries.get(`liquid:${vessel}:${kind}`, () =>
      bakeParts([
        {
          shape: {
            kind: "cylinder",
            radiusTop: shape.radius,
            radiusBottom: shape.radius,
            height: shape.height,
            radialSegments: 24,
          },
          color: LIQUID_COLORS[kind],
        },
        ...surfacePieces(kit, kind, shape),
      ]),
    );
  const water = build("water");
  const set: LiquidSet =
    shape.waterOnly === true
      ? { water, broth: water, curry: water, rice: water, oil: water }
      : {
          water,
          broth: build("broth"),
          curry: build("curry"),
          rice: build("rice"),
          oil: build("oil"),
        };
  for (const kind of LIQUID_KINDS) LIQUID_SETS.set(set[kind], set);
  const mesh = new Mesh(water, kit.materials.liquid);
  mesh.name = "liquid";
  mesh.position.set(0, shape.y, 0);
  mesh.visible = false;
  mesh.receiveShadow = true;
  markDynamic(mesh);
  return mesh;
}

/** Swaps the `liquid` child's geometry and visibility; "none" hides it. A no-op on models without a liquid child. */
export function setCookwareLiquid(cookware: Object3D, liquid: LiquidKind): void {
  const mesh = cookware.getObjectByName("liquid");
  if (!(mesh instanceof Mesh)) return;
  if (liquid === "none") {
    mesh.visible = false;
    return;
  }
  const set = LIQUID_SETS.get(mesh.geometry);
  if (!set) return;
  mesh.geometry = set[liquid];
  mesh.visible = true;
}

/**
 * Presentation only: burnt contents show no liquid; a pan with contents shows oil; cooked soup-bones broth; cooked
 * curry-block curry; cooked rice alone rice; any other contents in a pot or steamer water (a steamer only ever shows
 * water); nothing, none.
 */
export function liquidFor(
  holder: CookwareId,
  contents: readonly { readonly ingredient: IngredientId; readonly state: IngredientState }[],
): LiquidKind {
  if (contents.length === 0) return "none";
  if (contents.some((item) => item.state === "burnt")) return "none";
  if (holder === "pan") return "oil";
  if (holder === "steamer") return "water";
  const cooked = (id: IngredientId): boolean =>
    contents.some((item) => item.ingredient === id && item.state === "cooked");
  if (cooked("soup-bones")) return "broth";
  if (cooked("curry-block")) return "curry";
  if (contents.every((item) => item.ingredient === "rice" && item.state === "cooked"))
    return "rice";
  return "water";
}
