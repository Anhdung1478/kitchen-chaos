// Targeting geometry (contracts §3.9): which station or floor item a chef is aiming at, where a dropped
// item lands, and which fire the extinguisher reaches. Pure arithmetic; no trigonometry (the cone limit's
// cosine is a series in + - * /), so the server and every client choose the same target.
//
// Order of preference among the candidates that pass the range and cone tests (a total order):
//   1. larger cos (smaller angle), 2. smaller distance, 3. a station before a floor item, 4. lower id.
// Steps 1 and 2 compare with TIE_EPS. A plain "differs by more than 1e-9" scan is not transitive, so the
// result could depend on list order; instead the best value is found first and every candidate within
// TIE_EPS of that best value is kept, which does not depend on the order of the lists.
import { facingVector, type ChefBody } from "../physics";
import { cosOfDegrees } from "../physics/angles";
import { tuning } from "../content";
import type { TilePos } from "../level";
import type { FireTarget, Target, TargetCandidates } from "./types";

/**
 * Two scores closer than this count as equal. Cosines and distances come from sums and one square root of
 * doubles around 1, so their rounding noise is about 1e-15; 1e-9 is far above it and far below any real
 * difference between two tile centres (at least about 1e-3 in cosine for candidates within 3 tiles).
 */
const TIE_EPS = 1e-9;

interface Scored {
  readonly target: Target;
  readonly rank: 0 | 1; // 0 station, 1 floor item
  readonly id: number;
  readonly cos: number;
  readonly d: number;
}

function scoreAt(
  body: ChefBody,
  fx: number,
  fy: number,
  tx: number,
  ty: number,
  range: number,
  cosLimit: number,
): { cos: number; d: number } | null {
  const dx = tx + 0.5 - body.x;
  const dy = ty + 0.5 - body.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  const cos = d < TIE_EPS ? 1 : (fx * dx + fy * dy) / d;
  if (d > range + TIE_EPS || cos < cosLimit - TIE_EPS) return null;
  return { cos, d };
}

function findTargetIn(body: ChefBody, c: TargetCandidates, range: number): Target | null {
  const f = facingVector(body.facing);
  const cosLimit = cosOfDegrees(tuning().targetHalfAngleDeg);
  const kept: Scored[] = [];
  for (const s of c.stations) {
    const r = scoreAt(body, f.x, f.y, s.x, s.y, range, cosLimit);
    if (r !== null) {
      kept.push({ target: { kind: "station", stationId: s.id }, rank: 0, id: s.id, ...r });
    }
  }
  for (const it of c.floorItems) {
    const r = scoreAt(body, f.x, f.y, it.tx, it.ty, range, cosLimit);
    if (r !== null) {
      kept.push({ target: { kind: "floorItem", itemId: it.id }, rank: 1, id: it.id, ...r });
    }
  }
  if (kept.length === 0) return null;

  let maxCos = -Infinity;
  for (const k of kept) maxCos = Math.max(maxCos, k.cos);
  const byAngle = kept.filter((k) => k.cos > maxCos - TIE_EPS);
  let minD = Infinity;
  for (const k of byAngle) minD = Math.min(minD, k.d);

  let best: Scored | null = null;
  for (const k of byAngle) {
    if (k.d >= minD + TIE_EPS) continue;
    if (best === null || k.rank < best.rank || (k.rank === best.rank && k.id < best.id)) best = k;
  }
  return best === null ? null : best.target;
}

/**
 * The station or floor item the chef is aiming at: within range of the chef's centre to the candidate's tile
 * centre and within targetHalfAngleDeg of the facing; the best by the order in the file header, or null.
 */
export function findTarget(
  body: ChefBody,
  c: TargetCandidates,
  range: number = tuning().targetRange,
): Target | null {
  return findTargetIn(body, c, range);
}

/**
 * The fire the extinguisher reaches: the same geometry and order with range = extinguisherRange over the given
 * burning stations and burning floor tiles. On a tie a station comes before a tile, and tiles go row by row.
 */
export function findFireTarget(
  body: ChefBody,
  burning: readonly { id: number; x: number; y: number }[],
  burningTiles: readonly TilePos[],
): FireTarget | null {
  const rows = [...burningTiles].sort((a, b) => a.y - b.y || a.x - b.x);
  const floorItems = rows.map((t, id) => ({ id, tx: t.x, ty: t.y }));
  const t = findTargetIn(body, { stations: burning, floorItems }, tuning().extinguisherRange);
  if (t === null) return null;
  if (t.kind === "station") return { kind: "station", id: t.stationId };
  const tile = rows[t.itemId];
  return tile === undefined ? null : { kind: "tile", x: tile.x, y: tile.y };
}

/**
 * The tile containing centre + facing × dropReach if isFree says so; otherwise the chef's own tile if free;
 * otherwise null. isFree owns the map bounds and solidity, so a tile outside the map is never returned
 * unless isFree accepts it.
 */
export function findDropTile(
  body: ChefBody,
  isFree: (tx: number, ty: number) => boolean,
): TilePos | null {
  const f = facingVector(body.facing);
  const reach = tuning().dropReach;
  const fx = Math.floor(body.x + f.x * reach);
  const fy = Math.floor(body.y + f.y * reach);
  if (isFree(fx, fy)) return { x: fx, y: fy };
  const ox = Math.floor(body.x);
  const oy = Math.floor(body.y);
  if ((ox !== fx || oy !== fy) && isFree(ox, oy)) return { x: ox, y: oy };
  return null;
}
