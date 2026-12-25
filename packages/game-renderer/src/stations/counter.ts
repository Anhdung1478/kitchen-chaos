import type { Object3D } from "three";
import type { PartSpec } from "../geometry.js";
import type { StationType } from "../keys.js";
import type { ModelAnchors } from "../meta.js";
import type { ModelContext } from "../registry.js";
import { THEMES } from "../style/palette.js";
import type { ColorValue } from "../types.js";
import { bodyPart, counterFront, slabPart, topInsetPart } from "./counter-body.js";
import { ICON, iconLayer, STATION_ICON_OUTLINES } from "./icons.js";
import { modelRoot, type Layer } from "./shared.js";

/** Counter-shaped stations fill their tile exactly. */
export const COUNTER_FOOTPRINT = [0.5, 0.5] as const;

export interface CounterStationSpec {
  readonly type: StationType;
  readonly anchors: ModelAnchors;
  /** Default the theme's counterBody. */
  readonly body?: ColorValue;
  /** Default the theme's counterTop; null leaves the slab out (the station builds its own top). */
  readonly top?: ColorValue | null;
  /** Default matte. */
  readonly bodyMaterial?: "matte" | "satin";
  /** The slab's material. Default matte. */
  readonly topMaterial?: "matte" | "satin";
  /** Default true: the theme's panel, skirt or grooves, with the station's icon at the usual place. */
  readonly themedFront?: boolean;
  /** Where the icon goes; default on the theme's front, none without it; null for none. */
  readonly icon?: { readonly y: number; readonly surfaceZ: number; readonly scale?: number } | null;
  /** More layers: outlined silhouette parts, details, satin steel. */
  readonly layers?: readonly Layer[];
  /** Outlined matte parts added to the body mesh. */
  readonly bodyExtras?: () => readonly PartSpec[];
  /** Matte, not outlined, added to the details mesh (decals, the front, small fittings). */
  readonly details?: () => readonly PartSpec[];
  readonly extras?: () => readonly Object3D[];
}

/**
 * A station on the shared counter: mesh "body" (outlined: walls, and the slab when it has the same material), "top"
 * when the slab has another material, "details" (matte, not outlined: front, fittings), "icon", then the spec's
 * layers and dynamic extras.
 */
export function counterStation(ctx: ModelContext, spec: CounterStationSpec): Object3D {
  const theme = ctx.variant.theme;
  const t = THEMES[theme];
  const topColor = spec.top === undefined ? t.counterTop : spec.top;
  const bodyMaterial = spec.bodyMaterial ?? "matte";
  const topMaterial = spec.topMaterial ?? "matte";
  const slabOwnMesh = topColor !== null && topMaterial !== bodyMaterial;
  const front = spec.themedFront === false ? null : counterFront(theme);
  const icon =
    spec.icon !== undefined
      ? spec.icon
      : front !== null
        ? { y: ICON.y, surfaceZ: front.iconZ }
        : null;
  const layers: Layer[] = [
    {
      name: "body",
      material: bodyMaterial,
      parts: () => [
        bodyPart(spec.body ?? t.counterBody),
        ...(topColor !== null && !slabOwnMesh
          ? [slabPart(t.counterPanel, 0.615), topInsetPart(topColor)]
          : []),
        ...(spec.bodyExtras?.() ?? []),
      ],
    },
  ];
  if (slabOwnMesh)
    layers.push({ name: "top", material: topMaterial, parts: () => [slabPart(topColor)] });
  layers.push({
    name: "details",
    material: "matte",
    outline: false,
    parts: () => [...(front?.parts ?? []), ...(spec.details?.() ?? [])],
  });
  if (icon !== null && STATION_ICON_OUTLINES[spec.type] !== null)
    layers.push(iconLayer(spec.type, icon, icon.scale));
  layers.push(...(spec.layers ?? []));
  const { joined } = ctx.variant;
  const id = `station:${spec.type}|${theme}${joined === null ? "" : `|${joined}`}`;
  return modelRoot(ctx, id, layers, spec.extras?.() ?? [], {
    anchors: spec.anchors,
    footprint: COUNTER_FOOTPRINT,
  });
}

export const COUNTER_ANCHORS = {
  top: [0, 0.62, 0],
  ring: [0, 1.15, 0],
  fx: [0, 0.64, 0],
} as const satisfies ModelAnchors;

/** The plain counter: the theme's counter and nothing else. Its fx anchor is where a fire burns. */
export function createCounter(ctx: ModelContext): Object3D {
  return counterStation(ctx, { type: "counter", anchors: COUNTER_ANCHORS });
}
