// The flames of the burning floor tiles: one loop of the renderer's effect `flames` over each (the
// burnt tile itself has none), the same as over a burning station.
import type { FxLoopHandle, FxSystem } from "@kc/game-renderer";
import type { Tile } from "./environmentLooks";

/**
 * So many fires burn at full strength at once. All flames share 128 particles and one loop keeps
 * about 16 of them alive at High (26 a second for 0.6 s), so with more fires the oldest flames would
 * be cut off and some tiles would show none.
 */
export const FULL_FLAMES = 8;
const FLAME_HEIGHT = 0.1;

/** How strongly each of `fires` flames burns, so that every one of them shows. */
export function flameIntensity(fires: number): number {
  return fires <= FULL_FLAMES ? 1 : FULL_FLAMES / fires;
}

/** The burning stations: they share the particles (StationLayer). */
export interface StationFlames {
  readonly fires: number;
  setFlames(intensity: number): void;
}

export class FloorFlames {
  private readonly fx: Pick<FxSystem, "loop">;
  private readonly width: number;
  private readonly stations: StationFlames;
  /** By tile (y * width + x). */
  private readonly loops: (FxLoopHandle | undefined)[] = [];
  /** By tile: the update that saw it burn last. */
  private readonly seen: number[] = [];
  private readonly lit: number[] = [];
  private updates = 0;
  private intensity = 1;

  constructor(fx: Pick<FxSystem, "loop">, width: number, stations: StationFlames) {
    this.fx = fx;
    this.width = width;
    this.stations = stations;
  }

  /** Once per frame: all tiles that burn now. */
  update(fires: readonly Tile[]): void {
    this.updates += 1;
    const intensity = flameIntensity(fires.length + this.stations.fires);
    const changed = intensity !== this.intensity;
    this.intensity = intensity;
    for (let i = 0; i < fires.length; i++) {
      const tile = fires[i]!;
      const index = tile.y * this.width + tile.x;
      this.seen[index] = this.updates;
      if (this.loops[index] === undefined) this.light(tile, index);
    }
    let kept = 0;
    for (let i = 0; i < this.lit.length; i++) {
      const index = this.lit[i]!;
      if (this.seen[index] !== this.updates) this.stop(index);
      else {
        this.lit[kept++] = index;
        if (changed) this.loops[index]?.setIntensity(intensity);
      }
    }
    if (this.lit.length !== kept) this.lit.length = kept;
    if (changed) this.stations.setFlames(intensity);
  }

  dispose(): void {
    for (const index of this.lit) this.stop(index);
    this.lit.length = 0;
  }

  private light(tile: Tile, index: number): void {
    const loop = this.fx.loop("flames", { x: tile.x + 0.5, y: FLAME_HEIGHT, z: tile.y + 0.5 });
    if (this.intensity !== 1) loop.setIntensity(this.intensity);
    this.loops[index] = loop;
    this.lit.push(index);
  }

  private stop(index: number): void {
    this.loops[index]?.stop();
    this.loops[index] = undefined;
  }
}
