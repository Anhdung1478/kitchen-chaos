import type { Page } from "@playwright/test";
import { debugMatch, type DebugItem, type DebugMatch } from "./debug";
import { assertFrameRate, meanFrameMs } from "./frames";

// A chef driven by key presses only (arrows, E, Space), with every wait on `__kcDebug` state: the
// predicted position for walking and facing, the server-confirmed items for the effect of each E.
// Movement stays inside the test kitchen's open 4 × 2 floor (x 2–5, y 2–3), which has no corners,
// so walking one tile along an axis needs no steering on the other axis.
//
// Every wait also watches the match phase: if the match ends first (a run too slow to serve within
// the 45 s test match), the chef fails at once, naming the step it was on.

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
/** TUNING.walkSpeed (tiles/s) and TUNING.acceleration (tiles/s²), and the 60 Hz input step. */
const WALK_SPEED = 4.2;
const ACCELERATION = 40;
const STEP_S = 1 / 60;
const STEP_MS = 1000 / 60;
/**
 * A walk ends within this distance of the tile centre, on the walking axis: still on the tile, and
 * after `face` presses against the station the target stays the station in front (with the
 * STOP_SHORT aim, at most 0.38 tile off-centre: cos ≥ 0.91, against ≤ 0.84 for a diagonal neighbour).
 */
const ARRIVE_TOLERANCE = 0.3;
/** Tiles short of the centre a walk aims at (see stepTo). */
const STOP_SHORT = 0.08;
/** Farther than this from the aim, a walk holds the key; nearer, it uses short presses. */
const FINE_RANGE = 0.5;
/** Held-key moves before a walk switches to short presses wherever it is. */
const MAX_HELD_MOVES = 3;
/** Short presses (one-frame presses and taps) one walk may use. */
const MAX_SHORT_PRESSES = 80;
/** Seconds a released key may still take to reach the game, beyond the frame estimate. */
const RELEASE_LEAD_S = 0.03;
/** How long the effect of an E may take to show in this client's server-confirmed state. */
const EFFECT_TIMEOUT_MS = 2_000;
const MAX_PRESSES = 3;
const POLL_MS = 50;

type Me = DebugMatch["me"];

/** The shape the page-side predicates read (they run in the page: no closures over Node code). */
interface PageGlobals {
  __kcDebug?: { match(): { me: Me; phase: string } | null };
}

/**
 * How far one press moves a chef from rest when its key is held for `steps` input steps: the
 * acceleration and the deceleration after it (game-core stepMovement, with nothing in the way).
 */
function travelForSteps(steps: number): number {
  let v = 0;
  let x = 0;
  for (let i = 0; i < steps; i += 1) {
    v = Math.min(WALK_SPEED, v + ACCELERATION * STEP_S);
    x += v * STEP_S;
  }
  while (v > 0) {
    v = Math.max(0, v - ACCELERATION * STEP_S);
    x += v * STEP_S;
  }
  return x;
}

export class Chef {
  /** E presses that had to be repeated because the first showed no effect (reported). */
  readonly repeats: string[] = [];
  readonly log: string[] = [];
  /** Frame-time samples taken during the match, as "chef k at <where>: <ms>" (reported). */
  readonly frames: string[] = [];
  /** The latest frame-time sample of this chef's page (ms), or null before the first walk. */
  private frameMs: number | null = null;
  /**
   * How far the last one-frame press really moved the chef (tiles), or null before the first:
   * when the keyup lands a frame late (a busy page), a "one-frame" press moves more than the
   * frame time predicts, and the walk must then tap instead of swinging past the aim.
   */
  private lastFramePress: number | null = null;
  /** The step in progress, for the message when the match ends during it. */
  private step = "starting";

  constructor(
    readonly name: string,
    readonly page: Page,
    readonly slot: number,
  ) {}

  /** This client's match; throws a clear error when the match is no longer being played. */
  async state(): Promise<DebugMatch> {
    const m = await debugMatch(this.page);
    if (m === null) throw new Error(`${this.name}: no match runtime (during "${this.step}")`);
    if (m.phase !== "playing") {
      throw new Error(
        `${this.name}: the match left "playing" (phase ${m.phase}, tick ${m.tick}, ` +
          `${m.timeLeft} s left) during "${this.step}": the run was too slow to serve the ramen ` +
          `in time (frame times: ${this.frames.join("; ") || "not sampled"})`,
      );
    }
    return m;
  }

  /** Samples this page's frame time, records it and fails fast when it is over the limit. */
  async sampleFrames(where: string): Promise<void> {
    const ms = await meanFrameMs(this.page, 500);
    this.frameMs = ms;
    this.frames.push(`${this.name} at ${where}: ${ms.toFixed(0)}`);
    assertFrameRate(ms, `${this.name} at ${where}`);
  }

  private note(text: string, m?: DebugMatch): void {
    const where =
      m === undefined ? "" : ` @tick ${m.tick} (${m.me.x.toFixed(2)}, ${m.me.y.toFixed(2)})`;
    this.log.push(`${this.name}: ${text}${where}`);
  }

  /** Holds `key` while `during` runs, and releases it even when `during` throws. */
  private async holding<T>(key: string, during: () => Promise<T>): Promise<T> {
    await this.page.keyboard.down(key);
    try {
      return await during();
    } finally {
      await this.page.keyboard.up(key);
    }
  }

  /** Polls this client's state until `cond` holds; the match ending fails at once (state()). */
  private async until(cond: (m: DebugMatch) => boolean, timeout: number): Promise<boolean> {
    const deadline = Date.now() + timeout;
    for (;;) {
      if (cond(await this.state())) return true;
      if (Date.now() >= deadline) return false;
      await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
  }

  /**
   * Walks one tile in the first free direction (right, left, down, up) and returns the tile.
   * `standable` says which tiles a chef can stand on (support/levels.ts `standableTile`, from the
   * level's own grid: floor and spawns, not walls, water, the gangplank or stations); without it,
   * a neighbour holding a station or outside the stations' bounds (the walls) is skipped, and water
   * or the plank could still be tried. A neighbour another chef stands on (an idler in the way) is
   * skipped too. One the chef still cannot reach is given up and the next direction tried.
   */
  async stepAnyFreeDirection(
    standable?: (x: number, y: number) => boolean,
  ): Promise<[number, number]> {
    const m = await this.state();
    const x = Math.floor(m.me.x);
    const y = Math.floor(m.me.y);
    const xs = m.stations.map((st) => st.x);
    const ys = m.stations.map((st) => st.y);
    const open =
      standable ??
      ((tx: number, ty: number): boolean =>
        tx >= Math.min(...xs) &&
        tx <= Math.max(...xs) &&
        ty >= Math.min(...ys) &&
        ty <= Math.max(...ys) &&
        !m.stations.some((st) => st.x === tx && st.y === ty));
    const occupied = (tx: number, ty: number): boolean =>
      m.players.some(
        (p) => p.slot !== this.slot && Math.floor(p.x) === tx && Math.floor(p.y) === ty,
      );
    const failures: string[] = [];
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const tile: [number, number] = [x + dx, y + dy];
      if (!open(...tile) || occupied(...tile)) continue;
      try {
        await this.walk(tile);
        return tile;
      } catch (error) {
        if (error instanceof Error && error.message.includes('left "playing"')) throw error;
        failures.push(
          `(${tile.join(", ")}): ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    throw new Error(
      `${this.name}: no free neighbour of (${x}, ${y}) to step onto: ${failures.join("; ")}`,
    );
  }

  /** Walks through each listed tile in turn; consecutive tiles must share a row or a column. */
  async walk(...tiles: readonly (readonly [number, number])[]): Promise<void> {
    if (this.frameMs === null) await this.sampleFrames("first walk");
    for (const tile of tiles) await this.stepTo(tile[0], tile[1]);
  }

  private async stepTo(tx: number, ty: number): Promise<void> {
    this.step = `walk to (${tx}, ${ty})`;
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
    let held = 0;
    let short = 0;
    for (;;) {
      const m = await this.state();
      const pos = m.me[axis];
      const err = target - pos;
      if (Math.abs(err) <= ARRIVE_TOLERANCE) {
        this.note(`at (${tx}, ${ty}) [${tries.map((t) => t.split(" ")[0]).join(" ")}]`, m);
        return;
      }
      const dir: Dir = axis === "x" ? (err > 0 ? "right" : "left") : err > 0 ? "down" : "up";
      if (Math.abs(err) > FINE_RANGE && held < MAX_HELD_MOVES) {
        held += 1;
        tries.push(`hold ${pos.toFixed(2)}@${m.tick}`);
        await this.heldMove(dir, axis, target, pos);
      } else if (short < MAX_SHORT_PRESSES) {
        short += 1;
        // One frame of held key moves `press` (from the sampled frame time): use it while that cannot carry the chef
        // past the far edge of the tolerance; nearer, tap (a tap is latched for exactly one input
        // step, about 0.01 tile), so the walk converges however much one frame moves.
        const frameSteps = Math.min(15, Math.max(1, Math.round((this.frameMs ?? 50) / STEP_MS)));
        const press = Math.max(travelForSteps(frameSteps), this.lastFramePress ?? 0);
        if (press <= Math.abs(err) + ARRIVE_TOLERANCE * 0.8) {
          tries.push(`frame ${pos.toFixed(2)}@${m.tick}`);
          await this.framePress(dir, axis, pos);
        } else {
          tries.push(`tap ${pos.toFixed(2)}@${m.tick}`);
          await this.tap(dir);
        }
      } else {
        throw new Error(
          `${this.name}: could not reach (${tx}, ${ty}) (aim ${target.toFixed(2)}; ` +
            `frame ${this.frameMs?.toFixed(0) ?? "?"} ms; moves ${tries.join(", ")}): ` +
            JSON.stringify(m.me),
        );
      }
    }
  }

  /** Holds the key and releases it where the chef is predicted to stop at the aim. */
  private async heldMove(dir: Dir, axis: "x" | "y", target: number, pos: number): Promise<void> {
    const scratch = `__e2eMove_${this.slot}`;
    await this.holding(KEY[dir], () =>
      this.page.waitForFunction(
        ({ axis, target, start, scratch, accel, lead, stepS }) => {
          const match = (globalThis as PageGlobals).__kcDebug?.match() ?? null;
          if (match === null || match.phase !== "playing") return true;
          const me = match.me;
          const g = globalThis as unknown as Record<
            string,
            { p: number; t: number; seq: number } | undefined
          >;
          const now = performance.now();
          const pos = me[axis];
          const prev = g[scratch];
          // On a screen faster than 60 Hz most frames run no input step: the chef stands still in
          // them and moves a whole step in the next, so the speed is measured from step to step.
          if (prev !== undefined && me.seq === prev.seq) return false;
          g[scratch] = { p: pos, t: now, seq: me.seq };
          const sign = target > start ? 1 : -1;
          const remaining = (target - pos) * sign;
          if (remaining <= 0.05) return true;
          if (prev === undefined || now <= prev.t) return false;
          // Where the chef would stop if the key went up now: one and a half more frames at the
          // current speed (a frame runs every input step due since the last, all with the key
          // state of that moment) plus a little delivery delay, then the deceleration.
          const frameS = (now - prev.t) / 1000;
          const speed = Math.max(0, ((pos - prev.p) * sign) / ((me.seq - prev.seq) * stepS));
          const stopsAfter = speed * (1.5 * frameS + lead) + (speed * speed) / (2 * accel);
          return remaining - stopsAfter <= 0.1;
        },
        {
          axis,
          target,
          start: pos,
          scratch,
          accel: ACCELERATION,
          lead: RELEASE_LEAD_S,
          stepS: STEP_S,
        },
        { polling: "raf", timeout: 5_000 },
      ),
    );
    await this.page.evaluate((k) => {
      delete (globalThis as Record<string, unknown>)[k];
    }, scratch);
    await this.settle();
  }

  /** Holds the key until one frame has stepped with it, then releases. */
  private async framePress(dir: Dir, axis: "x" | "y", pos: number): Promise<void> {
    const seq = (await this.state()).me.seq;
    await this.holding(KEY[dir], () =>
      this.page.waitForFunction(
        (seq0) => {
          const match = (globalThis as PageGlobals).__kcDebug?.match() ?? null;
          return match === null || match.phase !== "playing" || match.me.seq > seq0;
        },
        seq,
        { polling: "raf", timeout: 5_000 },
      ),
    );
    await this.settle();
    this.lastFramePress = Math.abs((await this.state()).me[axis] - pos);
  }

  /**
   * Presses and releases the key at once: the game sees it for one input step (the sampler latches
   * a tap), and the chef stops again on the next step. Waits for those two steps, not for a settle,
   * so a run of taps costs about one frame each.
   */
  private async tap(dir: Dir): Promise<void> {
    await this.holding(KEY[dir], async () => undefined);
    // Read after the tap: the first step from here on has seen it, if an earlier one has not.
    const seq = (await this.state()).me.seq;
    await this.page.waitForFunction(
      (seq0) => {
        const match = (globalThis as PageGlobals).__kcDebug?.match() ?? null;
        return match === null || match.phase !== "playing" || match.me.seq >= seq0 + 2;
      },
      seq,
      { polling: "raf", timeout: 5_000 },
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
        const match = (globalThis as PageGlobals).__kcDebug?.match() ?? null;
        if (match === null || match.phase !== "playing") return true;
        const me = match.me;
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
    this.step = `face ${dir}`;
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
    await this.holding(KEY[dir], () =>
      this.page.waitForFunction(
        ({ facing, axis, at }) => {
          const match = (globalThis as PageGlobals).__kcDebug?.match() ?? null;
          if (match === null || match.phase !== "playing") return true;
          return match.me.facing === facing && Math.abs(match.me[axis] - at) < 0.06;
        },
        { facing: FACING[dir], axis: contact.axis, at: contact.at },
        { polling: "raf", timeout: 5_000 },
      ),
    );
    await this.settle();
    this.note(`faces ${dir}`, await this.state());
  }

  /** Presses E until `done` holds in this client's state (at most MAX_PRESSES presses). */
  async interact(what: string, done: (m: DebugMatch) => boolean): Promise<void> {
    this.step = `E: ${what}`;
    for (let press = 1; press <= MAX_PRESSES; press += 1) {
      await this.page.keyboard.press("KeyE");
      if (await this.until(done, EFFECT_TIMEOUT_MS)) {
        this.note(`E: ${what}${press > 1 ? ` (press ${press})` : ""}`, await this.state());
        return;
      }
      this.repeats.push(
        `${this.name}: E for "${what}" showed no effect within ${EFFECT_TIMEOUT_MS} ms`,
      );
    }
    throw new Error(
      `${this.name}: E for "${what}" never took effect: ${describe(await this.state(), this.slot)}`,
    );
  }

  /** Holds Space until `done` holds (the chopping is server state), then releases it. */
  async holdPrep(what: string, done: (m: DebugMatch) => boolean): Promise<void> {
    this.step = `Space: ${what}`;
    const ok = await this.holding("Space", () => this.until(done, 8_000));
    if (!ok) {
      throw new Error(
        `${this.name}: Space for "${what}" never finished: ${describe(await this.state(), this.slot)}`,
      );
    }
    this.note(`Space: ${what}`, await this.state());
  }

  /** Waits (doing nothing) until `cond` holds in this client's state. */
  async waitFor(what: string, cond: (m: DebugMatch) => boolean, timeout = 20_000): Promise<void> {
    this.step = `wait for ${what}`;
    if (!(await this.until(cond, timeout))) {
      throw new Error(
        `${this.name} waited ${timeout} ms for ${what}: ${describe(await this.state(), this.slot)}`,
      );
    }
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
