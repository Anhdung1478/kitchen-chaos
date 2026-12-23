// The predicted chef against the REAL server among walkers and cars (milestone-12.md B2, B3), on
// game-core's street kitchen: play begins at tick 181; the porters of route 1 walk west along the
// pavement y 8 from tick 421 on, every 360 ticks; vans drive east on the road y 6 from tick 541 on.
import { TUNING, type WalkersDef } from "@kc/game-content";
import { walkersAt } from "@kc/game-core";
import { afterEach, describe, expect, it } from "vitest";
import type { InputFrame } from "./inputSampler";
import { RECONCILE_EPS } from "./prediction";
import { LEVEL_STREET } from "./testing/levels";
import { DELAYS, LiveScene, largestError, shown, type LiveOptions } from "./testing/liveScene";

const STARTS_AT = 181;
const WALKERS = LEVEL_STREET.environment.find((m): m is WalkersDef => m.id === "walkers")!;
/** chefRadius + walkerRadius. */
const TOUCH = 0.65;
const SPAWN = { x: 1.5, y: 2.5 };

let scene: LiveScene;
afterEach(() => scene.dispose());

function start(opts: Omit<LiveOptions, "level">): LiveScene {
  scene = new LiveScene({ level: LEVEL_STREET, ...opts });
  return scene;
}

function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** The ticks from `from` on at which a walker touched the chef on the server. */
function touches(s: LiveScene, from: number): number {
  let count = 0;
  for (const [tick, body] of s.server) {
    if (tick < from) continue;
    const people = walkersAt(s.state.level, WALKERS, tick - STARTS_AT);
    if (people.some((w) => distance(w, body) < TOUCH + 0.02)) count += 1;
  }
  return count;
}

const WALKER_CASES: {
  name: string;
  at: { x: number; y: number };
  drive: (tick: number) => Partial<InputFrame>;
}[] = [
  { name: "standing in a walker's way", at: { x: 6.5, y: 8.5 }, drive: () => ({}) },
  {
    name: "standing a little to the side of a walker's line",
    at: { x: 6.5, y: 8.8 },
    drive: () => ({}),
  },
  {
    name: "walking into a walker",
    at: { x: 3.5, y: 8.5 },
    drive: (t) => (t >= 520 && t < 640 ? { mx: 1 } : {}),
  },
  {
    name: "dashing at a walker, again and again",
    at: { x: 5.5, y: 8.5 },
    drive: (t) => (t >= 590 && t < 680 ? { mx: 1, dash: true } : {}),
  },
  {
    name: "walking after a walker and dashing into the back",
    at: { x: 10.5, y: 9.5 },
    drive: (t) => (t < 500 ? {} : t < 520 ? { my: -1 } : { mx: -1, dash: t > 540 }),
  },
];

describe("prediction agrees with the real server beside a walker", () => {
  for (const c of WALKER_CASES) {
    for (const delay of DELAYS) {
      it(`${c.name} (delay ${delay})`, () => {
        const s = start({ delay, at: { 0: c.at }, drive: c.drive });
        s.until(720);
        expect(touches(s, 500)).toBeGreaterThan(10);
        expect(largestError(s.corrections)).toBeLessThan(0.2);
        expect(shown(s.corrections)).toEqual([]);
      });
    }
  }
});

// The server pushes a chef after each input, as the client does, and once in a tick without an input.
// On a link that jitters, ticks carry 0, 1 or 2 inputs, and an input is processed a tick or more away
// from the one the client counted on, so the walker stands a little elsewhere.
describe("prediction beside walkers when ticks carry 0, 1 and 2 inputs", () => {
  /** One push and one step of a chef. */
  const PUSH_AND_STEP = TUNING.walkerPushMax + TUNING.walkSpeed / 60;
  const FROM = 500;
  const TO = FROM + 600;
  const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
  /** The plan's limit for a correction beside a walker, in tiles. */
  const LIMIT = 0.2;

  /** The largest distance of the prediction from the server in [from, to). */
  function drift(s: LiveScene, from: number, to: number): number {
    let most = 0;
    for (const [tick, d] of s.drift) if (tick >= from && tick < to) most = Math.max(most, d);
    return most;
  }

  function play(opts: Omit<LiveOptions, "level">): LiveScene {
    const s = start({ jitter: 2, ...opts });
    s.until(TO);
    const counts = [...s.inputs].filter(([tick]) => tick >= FROM).map(([, n]) => n);
    for (const n of [0, 1, 2]) expect(counts.filter((c) => c === n).length).toBeGreaterThan(20);
    return s;
  }

  for (const delay of DELAYS) {
    for (const jitterSeed of SEEDS.slice(0, 5)) {
      it(`a chef who is pushed stays within a push and a step (delay ${delay}, seed ${jitterSeed})`, () => {
        // Pushed aside at about tick 620, steps back into the way, pushed again at about tick 980.
        const drive = (t: number): Partial<InputFrame> => (t >= 760 && t < 772 ? { my: -1 } : {});
        const s = play({ delay, jitterSeed, at: { 0: { x: 6.5, y: 8.5 } }, drive });
        expect(touches(s, FROM)).toBeGreaterThan(50);
        expect(touches(s, 900)).toBeGreaterThan(25);
        expect(drift(s, FROM, 900)).toBeLessThanOrEqual(PUSH_AND_STEP);
        expect(drift(s, 900, TO)).toBeLessThanOrEqual(PUSH_AND_STEP);
        expect(largestError(s.corrections)).toBeLessThan(LIMIT);
        // Nothing is left over from either push.
        expect(drift(s, 860, 900)).toBeLessThanOrEqual(RECONCILE_EPS);
        expect(drift(s, TO - 40, TO)).toBeLessThanOrEqual(RECONCILE_EPS);
      });
    }
  }

  /** Chefs who fight the walkers until 80 ticks before the end. */
  const FIGHTS = {
    against: {
      at: { x: 3.5, y: 8.5 },
      drive: (t: number): Partial<InputFrame> => (t >= 450 && t < TO - 80 ? { mx: 1 } : {}),
    },
    back: {
      at: { x: 10.5, y: 9.5 },
      drive: (t: number): Partial<InputFrame> =>
        t < 500 || t >= TO - 80 ? {} : t < 520 ? { my: -1 } : { mx: -1 },
    },
    dashBack: {
      at: { x: 10.5, y: 9.5 },
      drive: (t: number): Partial<InputFrame> =>
        t < 500 || t >= TO - 80 ? {} : t < 520 ? { my: -1 } : { mx: -1, dash: t > 540 },
    },
    dashes: {
      at: { x: 6.5, y: 8.5 },
      drive: (t: number): Partial<InputFrame> =>
        t < TO - 80 ? { mx: Math.floor(t / 40) % 2 === 0 ? 1 : -1, dash: true } : {},
    },
  };

  /**
   * The largest correction over the seeds, and the share of the snapshots that corrected by more than
   * the limit; the chef must touch walkers, and agree again at the end.
   */
  function fight(
    name: keyof typeof FIGHTS,
    seeds: readonly number[],
    link: Pick<LiveOptions, "delay" | "jitter" | "stalls">,
  ): { largest: number; share: number } {
    const errors: number[] = [];
    for (const jitterSeed of seeds) {
      const { at, drive } = FIGHTS[name];
      const s = play({ ...link, jitterSeed, at: { 0: at }, drive });
      expect(touches(s, FROM)).toBeGreaterThan(10);
      expect(drift(s, TO - 20, TO)).toBeLessThanOrEqual(RECONCILE_EPS);
      errors.push(...s.corrections.filter((c) => c.tick >= FROM).map((c) => c.error));
      s.dispose();
    }
    const over = errors.filter((error) => error > LIMIT).length;
    return { largest: Math.max(...errors), share: over / errors.length };
  }

  for (const [name, title] of [
    ["against", "walks against the walkers all the time"],
    ["back", "walks into a walker's back"],
    ["dashBack", "dashes into a walker's back"],
  ] as const) {
    for (const delay of DELAYS) {
      it(`a chef who ${title} is never corrected by more than 0.2 tiles (delay ${delay})`, () => {
        expect(fight(name, SEEDS, { delay }).largest).toBeLessThan(LIMIT);
      });
    }
  }

  describe("a chef who dashes back and forth into the walkers", () => {
    it("is never corrected by more than 0.2 tiles (delay 0)", () => {
      expect(fight("dashes", SEEDS, { delay: 0 }).largest).toBeLessThan(LIMIT);
    });

    // Known limitation, see docs/network-protocol.md: a tick more or less decides whether the walker
    // stops a step of the dash or lets it pass, and one such step is 0.18 tiles. Measured with these
    // 20 seeds: 0.435 tiles at most, in 1 of 3,960 snapshots, at 100 ms; 0.268, in 65 of 3,900, at 250.
    const DASH_SEEDS = Array.from({ length: 20 }, (_, i) => i + 1);
    for (const [delay, share] of [
      [6, 0.001],
      [15, 0.02],
    ] as const) {
      it(`known: is off by up to 0.45 tiles, seldom by more than 0.2 (delay ${delay})`, () => {
        const seen = fight("dashes", DASH_SEEDS, { delay });
        expect(seen.largest).toBeLessThan(0.45);
        expect(seen.share).toBeLessThan(share);
      }, 20_000);
    }
  });

  // A known limitation (docs/network-protocol.md): when a message in fifty is 100 ms late, the inputs
  // behind it are processed up to 6 ticks later than the client counted on. The chef then slips past a
  // walker on one side and is still held on the other until the next word from the server. These are
  // the largest corrections measured, pinned so that they do not grow unseen.
  for (const [name, most] of [
    ["back", 1.3],
    ["dashBack", 2.2],
  ] as const) {
    it(`known: rare stalls can put a chef at a walker's back off by up to ${most} tiles (${name})`, () => {
      const { largest } = fight(name, [10, 11, 13, 16, 18, 19], {
        delay: 15,
        jitter: 0,
        stalls: { share: 0.02, ticks: 6 },
      });
      expect(largest).toBeGreaterThan(LIMIT);
      expect(largest).toBeLessThan(most);
    });
  }
});

describe("a client that sends nothing while its tab is in the background", () => {
  for (const delay of DELAYS) {
    it(`follows a chef whom a walker pushes meanwhile and agrees on the return (delay ${delay})`, () => {
      const s = start({ delay, at: { 0: { x: 6.5, y: 8.5 } } });
      s.until(600);
      const sent = s.runtime.stats().inputsSent;
      s.hidden = true;
      s.until(660);
      expect(s.runtime.stats().inputsSent).toBe(sent);
      expect(s.server.get(660)!.y).toBeGreaterThan(9); // the server pushed the silent chef aside
      // The pushes come with the snapshots, three ticks at a time.
      expect(largestError(s.corrections)).toBeLessThanOrEqual(3 * TUNING.walkerPushMax);
      expect(largestError(s.corrections)).toBeGreaterThan(RECONCILE_EPS);
      s.hidden = false;
      s.corrections.length = 0;
      s.until(760);
      expect(s.runtime.stats().inputsSent).toBeGreaterThan(sent);
      expect(largestError(s.corrections)).toBeLessThanOrEqual(RECONCILE_EPS);
      const server = s.server.get(s.state.tick)!;
      expect(distance(s.runtime.predictor!.current, server)).toBeLessThanOrEqual(RECONCILE_EPS);
    });
  }
});

describe("prediction through a knock-out", () => {
  const ROAD = { x: 5.5, y: 6.5 };
  /** Holds "right" from the middle of the knock-out until after the return. */
  const drive = (t: number): Partial<InputFrame> => (t >= 640 && t < 760 ? { mx: 1 } : {});

  /** The tick of the hit: the first on which the chef stands on the spawn. */
  function hitTick(s: LiveScene): number {
    for (const [tick, b] of s.server) if (b.x === SPAWN.x && b.y === SPAWN.y) return tick;
    throw new Error("nobody was hit");
  }

  /** How far the drawn chef went from one client tick to the next, where it was more than a dash. */
  function jumps(s: LiveScene): number[] {
    return s.drawn
      .slice(1)
      .map((d, i) => distance(d.me, s.drawn[i]!.me))
      .filter((step) => step > 0.2);
  }

  for (const delay of DELAYS) {
    it(`jumps out and back once each and keeps the inputs acknowledged (delay ${delay})`, () => {
      const s = start({ delay, at: { 0: ROAD }, drive });
      s.until(590);
      expect(s.player(0).outUntilTick).toBeNull();
      s.until(900);
      const hit = hitTick(s);
      const back = hit + 120;

      expect(shown(s.corrections)).toEqual(["snapped", "snapped"]);
      // Out: the chef stands on its spawn from the first snapshot that says so to the last.
      const out = s.drawn.filter((d) => d.tick >= hit + delay + 2 && d.tick < back + delay);
      expect(out.length).toBeGreaterThan(110);
      for (const d of out) expect(distance(d.me, SPAWN)).toBeLessThan(1e-9);
      // The jump out, and at most one more: a chef who walks at once comes back a few steps on.
      const [first, ...rest] = jumps(s);
      expect(first).toBeCloseTo(distance(ROAD, SPAWN), 6);
      expect(rest.length).toBeLessThanOrEqual(1);

      // Every snapshot while out acknowledges three inputs more than the one before.
      const acks = s.corrections.filter((c) => c.tick > hit && c.tick < back).map((c) => c.ack);
      for (let i = 1; i < acks.length; i++) expect(acks[i]! - acks[i - 1]!).toBe(3);

      // Afterwards the prediction is as good as before.
      const later = s.corrections.filter((c) => c.tick >= back + 3 && c.kind !== "snapped");
      expect(largestError(later)).toBeLessThanOrEqual(RECONCILE_EPS);
      const server = s.server.get(s.state.tick)!;
      expect(server.x).toBeGreaterThan(SPAWN.x + 1);
      expect(distance(s.runtime.predictor!.current, server)).toBeLessThanOrEqual(RECONCILE_EPS);
    });

    it(`a rejoin while out waits on the spawn, then plays on (delay ${delay})`, () => {
      const s = start({ delay, at: { 0: ROAD }, drive });
      s.until(640);
      const back = hitTick(s) + 120;
      s.corrections.length = 0;
      s.drawn.length = 0;
      s.join();
      s.until(back - 1);
      expect(s.runtime.predictor!.nextSeq()).toBeGreaterThan(s.runtime.start.keyframe.ack + 40);
      for (const d of s.drawn) expect(distance(d.me, SPAWN)).toBeLessThan(1e-9);
      expect(s.corrections.at(-1)!.ack).toBeGreaterThan(s.runtime.start.keyframe.ack);
      s.until(900);
      expect(shown(s.corrections)).toEqual(["snapped"]);
      const server = s.server.get(s.state.tick)!;
      expect(server.x).toBeGreaterThan(SPAWN.x + 1);
      expect(distance(s.runtime.predictor!.current, server)).toBeLessThanOrEqual(RECONCILE_EPS);
    });

    it(`the match ends for the client while the chef is out (delay ${delay})`, () => {
      const s = start({ delay, at: { 0: ROAD }, drive });
      s.until(660);
      s.runtime.onEnd({} as Parameters<typeof s.runtime.onEnd>[0]);
      s.tick(5);
      expect(distance(s.drawn.at(-1)!.me, SPAWN)).toBeLessThan(1e-9);
    });
  }
});

describe("another chef who is knocked out", () => {
  const OTHER_SPAWN = { x: 10.5, y: 2.5 };

  for (const delay of DELAYS) {
    it(`never slides from the road to the spawn (delay ${delay})`, () => {
      const road = { x: 7.5, y: 6.5 };
      const s = start({
        delay,
        at: { 1: road },
        remote: (t) => (t >= 640 ? { mx: -1 } : {}),
      });
      s.until(780);
      const seen = s.drawn.map((d) => d.other!);
      const hit = seen.findIndex((p) => distance(p, OTHER_SPAWN) < 0.01);
      expect(hit).toBeGreaterThan(0);
      for (const p of seen.slice(0, hit)) expect(distance(p, road)).toBeLessThan(0.01);
      // From there it walks off along its own row, without a jump.
      for (const [i, p] of seen.entries()) {
        if (i <= hit) continue;
        expect(p.y).toBeCloseTo(OTHER_SPAWN.y, 6);
        expect(distance(p, seen[i - 1]!)).toBeLessThan(0.25);
      }
      expect(seen.at(-1)!.x).toBeLessThan(OTHER_SPAWN.x - 1);
    });
  }
});
