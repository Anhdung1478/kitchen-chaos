import { expect, type Page } from "@playwright/test";
import { debugMatch, type DebugItem, type DebugMatch } from "./debug";

// A chef driven by key presses only (arrows, E, Space), with every wait on `__kcDebug` state: the
// predicted position for walking and facing, the server-confirmed items for the effect of each E.
// Movement stays inside the test kitchen's open 4 × 2 floor (x 2–5, y 2–3), which has no corners,
// so walking one tile along an axis needs no steering on the other axis.

export type Dir = "up" | "down" | "left" | "right";

const KEY: Readonly<Record<Dir, string>> = {
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
};
/** Facing bytes (game-core quantizeFacing): 0 right, 64 down, 128 left, 192 up. */
const FACING: Readonly<Record<Dir, number>> = { right: 0, down: 64, left: 128, up: 192 };
/** TUNING.chefRadius: how close the chef's centre gets to a solid tile's edge. */
const CHEF_RADIUS = 0.35;
/**
 * A walk ends within this distance of the tile centre, on the walking axis: still on the tile, and
 * after `face` presses against the station the target stays the station in front (with the
 * STOP_SHORT aim, at most 0.38 tile off-centre: cos ≥ 0.91, against ≤ 0.84 for a diagonal neighbour).
 */
const ARRIVE_TOLERANCE = 0.3;
/** Tiles short of the centre a walk aims at (see stepTo). */
const STOP_SHORT = 0.08;
/** TUNING.acceleration (tiles/s²): how fast a released chef stops. */
const ACCELERATION = 40;
const MAX_MOVE_ATTEMPTS = 10;
/** Seconds a released key may still take to reach the game, beyond the frame estimate. */
const RELEASE_LEAD_S = 0.03;
/** How long the effect of an E may take to show in this client's server-confirmed state. */
const EFFECT_TIMEOUT_MS = 2_000;
const MAX_PRESSES = 3;

type Me = DebugMatch["me"];

/** The shape the page-side predicates read (they run in the page: no closures over Node code). */
interface PageGlobals {
  __kcDebug?: { match(): { me: Me } | null };
}

export class Chef {
  /** E presses that had to be repeated because the first showed no effect (reported). */
  readonly repeats: string[] = [];
  readonly log: string[] = [];

  constructor(
    readonly name: string,
    readonly page: Page,
    readonly slot: number,
  ) {}

  async state(): Promise<DebugMatch> {
    const m = await debugMatch(this.page);
    if (m === null) throw new Error(`${this.name}: no match runtime`);
    return m;
  }

  private note(text: string, m?: DebugMatch): void {
    const where =
      m === undefined ? "" : ` @tick ${m.tick} (${m.me.x.toFixed(2)}, ${m.me.y.toFixed(2)})`;
    this.log.push(`${this.name}: ${text}${where}`);
  }

  /** Walks through each listed tile in turn; consecutive tiles must share a row or a column. */
  async walk(...tiles: readonly (readonly [number, number])[]): Promise<void> {
    for (const tile of tiles) await this.stepTo(tile[0], tile[1]);
  }

  private async stepTo(tx: number, ty: number): Promise<void> {
    const start = await this.state();
    const fromX = Math.floor(start.me.x);
    const fromY = Math.floor(start.me.y);
    if (fromX !== tx && fromY !== ty) {
      throw new Error(`${this.name}: (${tx}, ${ty}) is not in line with (${fromX}, ${fromY})`);
    }
    const axis: "x" | "y" = fromX !== tx ? "x" : "y";
    const goal = axis === "x" ? tx : ty;
    const from = axis === "x" ? fromX : fromY;
    // Aim a little short of the centre: an overshoot then rarely reaches a chef on the next tile
    // (the prediction does not know chef pushes; the server does).
    const target = goal + 0.5 - Math.sign(goal - from) * STOP_SHORT;
    const tries: string[] = [];
    for (let attempt = 0; attempt < MAX_MOVE_ATTEMPTS; attempt += 1) {
      const m = await this.state();
      const pos = m.me[axis];
      tries.push(`${pos.toFixed(2)}@${m.tick}`);
      const err = target - pos;
      if (Math.abs(err) <= ARRIVE_TOLERANCE) {
        this.note(`at (${tx}, ${ty})`, m);
        return;
      }
      const dir: Dir = axis === "x" ? (err > 0 ? "right" : "left") : err > 0 ? "down" : "up";
      const scratch = `__e2eMove_${this.slot}`;
      await this.page.keyboard.down(KEY[dir]);
      await this.page.waitForFunction(
        ({ axis, target, start, scratch, accel, lead }) => {
          const me = (globalThis as PageGlobals).__kcDebug?.match()?.me ?? null;
          if (me === null) return true;
          const g = globalThis as unknown as Record<string, { p: number; t: number } | undefined>;
          const now = performance.now();
          const pos = me[axis];
          const prev = g[scratch];
          g[scratch] = { p: pos, t: now };
          const sign = target > start ? 1 : -1;
          const remaining = (target - pos) * sign;
          if (remaining <= 0.05) return true;
          if (prev === undefined || now <= prev.t) return false;
          // Where the chef would stop if the key went up now: one and a half more frames at the
          // current speed (a frame runs every input step due since the last, all with the key
          // state of that moment) plus a little delivery delay, then the deceleration.
          const frameS = (now - prev.t) / 1000;
          const speed = Math.max(0, ((pos - prev.p) * sign) / frameS);
          const stopsAfter = speed * (1.5 * frameS + lead) + (speed * speed) / (2 * accel);
          return remaining - stopsAfter <= 0.1;
        },
        { axis, target, start: pos, scratch, accel: ACCELERATION, lead: RELEASE_LEAD_S },
        { polling: "raf", timeout: 5_000 },
      );
      await this.page.keyboard.up(KEY[dir]);
      await this.page.evaluate((k) => {
        delete (globalThis as Record<string, unknown>)[k];
      }, scratch);
      await this.settle();
    }
    throw new Error(
      `${this.name}: could not reach (${tx}, ${ty}) (aim ${target.toFixed(2)}; tries ${tries.join(" ")}): ` +
        `${JSON.stringify((await this.state()).me)}`,
    );
  }

  /** Waits until the predicted chef has stopped (same position over two input steps). */
  private async settle(): Promise<void> {
    const key = `__e2eSettle_${this.slot}`;
    await this.page.evaluate((k) => {
      delete (globalThis as Record<string, unknown>)[k];
    }, key);
    await this.page.waitForFunction(
      (k) => {
        const me = (globalThis as PageGlobals).__kcDebug?.match()?.me ?? null;
        if (me === null) return true;
        const g = globalThis as Record<string, unknown>;
        const prev = g[k] as Me | undefined;
        if (prev === undefined || Math.hypot(me.x - prev.x, me.y - prev.y) > 0.002) {
          g[k] = { ...me };
          return false;
        }
        return me.seq - prev.seq >= 2;
      },
      key,
      { polling: "raf", timeout: 5_000 },
    );
  }

  /**
   * Faces a solid neighbour: holds the direction until the chef turns that way and touches the
   * station's tile (pressing against a solid station only turns the chef), then releases.
   */
  async face(dir: Dir): Promise<void> {
    const m = await this.state();
    const tileX = Math.floor(m.me.x);
    const tileY = Math.floor(m.me.y);
    const contact =
      dir === "up"
        ? { axis: "y" as const, at: tileY + CHEF_RADIUS }
        : dir === "down"
          ? { axis: "y" as const, at: tileY + 1 - CHEF_RADIUS }
          : dir === "left"
            ? { axis: "x" as const, at: tileX + CHEF_RADIUS }
            : { axis: "x" as const, at: tileX + 1 - CHEF_RADIUS };
    await this.page.keyboard.down(KEY[dir]);
    await this.page.waitForFunction(
      ({ facing, axis, at }) => {
        const me = (globalThis as PageGlobals).__kcDebug?.match()?.me ?? null;
        return me === null || (me.facing === facing && Math.abs(me[axis] - at) < 0.06);
      },
      { facing: FACING[dir], axis: contact.axis, at: contact.at },
      { polling: "raf", timeout: 5_000 },
    );
    await this.page.keyboard.up(KEY[dir]);
    await this.settle();
    this.note(`faces ${dir}`, await this.state());
  }

  /** Presses E until `done` holds in this client's state (at most MAX_PRESSES presses). */
  async interact(what: string, done: (m: DebugMatch) => boolean): Promise<void> {
    for (let press = 1; press <= MAX_PRESSES; press += 1) {
      await this.page.keyboard.press("KeyE");
      try {
        await expect
          .poll(async () => done(await this.state()), {
            timeout: EFFECT_TIMEOUT_MS,
            intervals: [50],
          })
          .toBe(true);
        this.note(`E: ${what}${press > 1 ? ` (press ${press})` : ""}`, await this.state());
        return;
      } catch {
        this.repeats.push(
          `${this.name}: E for "${what}" showed no effect within ${EFFECT_TIMEOUT_MS} ms`,
        );
      }
    }
    throw new Error(
      `${this.name}: E for "${what}" never took effect: ${describe(await this.state(), this.slot)}`,
    );
  }

  /** Holds Space until `done` holds (the chopping is server state), then releases it. */
  async holdPrep(what: string, done: (m: DebugMatch) => boolean): Promise<void> {
    await this.page.keyboard.down("Space");
    await expect
      .poll(async () => done(await this.state()), { timeout: 8_000, intervals: [50] })
      .toBe(true);
    await this.page.keyboard.up("Space");
    this.note(`Space: ${what}`, await this.state());
  }

  /** Waits (doing nothing) until `cond` holds in this client's state. */
  async waitFor(what: string, cond: (m: DebugMatch) => boolean, timeout = 20_000): Promise<void> {
    await expect
      .poll(async () => cond(await this.state()), {
        timeout,
        intervals: [50],
        message: `${this.name} waits for ${what}`,
      })
      .toBe(true);
    this.note(`waited for ${what}`, await this.state());
  }
}

// ---------------------------------------------------------------- state queries

/** The item this slot holds, or null. */
export function heldBy(m: DebugMatch, slot: number): DebugItem | null {
  return m.items.find((i) => i.loc.t === "held" && i.loc.slot === slot) ?? null;
}

export function stationAt(m: DebugMatch, x: number, y: number): number {
  const s = m.stations.find((st) => st.x === x && st.y === y);
  if (s === undefined) throw new Error(`no station at (${x}, ${y})`);
  return s.id;
}

/** The item lying on the station at (x, y), or null. */
export function itemOn(m: DebugMatch, x: number, y: number): DebugItem | null {
  const id = stationAt(m, x, y);
  return m.items.find((i) => i.loc.t === "station" && i.loc.id === id) ?? null;
}

/** What is inside `parent` (cookware or container). */
export function contentsOf(m: DebugMatch, parent: DebugItem | null): DebugItem[] {
  if (parent === null) return [];
  return m.items.filter((i) => i.loc.t === "in" && i.loc.item === parent.id);
}

function describe(m: DebugMatch, slot: number): string {
  const held = heldBy(m, slot);
  return JSON.stringify({
    tick: m.tick,
    me: m.me,
    held:
      held === null
        ? null
        : { def: held.def, state: held.state, contents: contentsOf(m, held).map((i) => i.def) },
    items: m.items.map((i) => ({ def: i.def, state: i.state, loc: i.loc })),
  });
}
