// How far a chef can get with the inputs of its client (contracts §5.2): over any stretch of a match
// the server applies at most one movement step per tick plus INPUT_CREDITS_MAX, however the inputs
// arrive. And a late input costs nothing: the chef ends where it would have ended on a perfect line.
import type { InputMsg } from "@kc/shared";
import { INPUT_CREDITS_MAX } from "@kc/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolveInteract, resolveThrow } from "../interaction";
import { stepMovement, TICK_DT, type ChefBody } from "../physics";
import { createRng, type Rng } from "../rng";
import { useFixtureContent } from "../testing/content";
import { LEVEL_OPEN, withLevel } from "../testing/fixtures";
import { newMatch } from "../testing/match";
import { feed, startPlaying } from "../testing/run";
import { queueInput } from "./inputQueue";
import { setPlayerConnected } from "./players";
import { tickMatch } from "./tick";
import type { MatchState, PlayerState } from "./types";

// The real functions, with their calls counted.
vi.mock("../physics", async (load) => {
  const real = await load<typeof import("../physics")>();
  return { ...real, stepMovement: vi.fn(real.stepMovement) };
});
vi.mock("../interaction", async (load) => {
  const real = await load<typeof import("../interaction")>();
  return {
    ...real,
    resolveInteract: vi.fn(real.resolveInteract),
    resolveThrow: vi.fn(real.resolveThrow),
  };
});

useFixtureContent();
beforeEach(() => vi.clearAllMocks());

const LONG = withLevel(LEVEL_OPEN, {
  id: "fx-long",
  durationSeconds: 120,
  grid: ["#".repeat(200), `#1234${".".repeat(194)}#`, "#".repeat(200)],
});
const WALK_STEP = 4.2 / 60;

function chef(s: MatchState): PlayerState {
  const p = s.players[0];
  if (p === undefined) throw new Error("no chef");
  return p;
}

function play(): MatchState {
  const s = newMatch({ level: LONG, slots: [0] });
  startPlaying(s);
  return s;
}

/** Runs one tick; returns the movement steps it applied. */
function stepsOfTick(s: MatchState): number {
  const before = vi.mocked(stepMovement).mock.calls.length;
  tickMatch(s, TICK_DT);
  return vi.mocked(stepMovement).mock.calls.length - before;
}

/** The largest (steps − ticks) over every stretch of consecutive ticks. */
function largestLead(steps: readonly number[]): number {
  let best = 0;
  let lead = 0;
  for (const n of steps) {
    lead = Math.max(0, lead + n - 1);
    best = Math.max(best, lead);
  }
  return best;
}

describe("the pace of a chef", () => {
  /** How many of the inputs made so far a client lets go of before each tick. */
  type Pattern = (rng: Rng, held: number) => number;
  const patterns: Record<string, Pattern> = {
    "on time": (_, held) => held,
    "now and then late": (rng, held) => (rng.next() < 0.2 ? 0 : held),
    bunched: (rng, held) => (held >= 1 + rng.int(12) ? held : 0),
    "held back and released": (rng, held) => (held >= 12 ? held : rng.next() < 0.02 ? held : 0),
    "gaps of seconds": (rng, held) => (held > 1 ? (rng.next() < 0.01 ? held : 0) : 2 * rng.int(2)),
    "anything at all": (rng) => rng.int(4) * rng.int(5),
  };

  it.each(Object.keys(patterns))(
    "%s: never more steps than ticks plus the allowance, over any stretch",
    (name) => {
      for (let seed = 1; seed <= 15; seed++) {
        const rng = createRng(seed);
        const s = play();
        const p = chef(s);
        const steps: number[] = [];
        let made = 0;
        let sent = 0;
        let reconnecting = 0;
        for (let t = 0; t < 1500; t++) {
          if (seed % 3 === 0 && rng.next() < 0.02) {
            // A new connection: over a live one, or after a drop of up to 40 ticks.
            if (rng.next() < 0.5) setPlayerConnected(s, 0, true);
            else {
              setPlayerConnected(s, 0, false);
              reconnecting = 1 + rng.int(40);
            }
          }
          if (reconnecting > 0 && --reconnecting === 0) setPlayerConnected(s, 0, true);
          made += 1;
          const n = patterns[name]?.(rng, made - sent) ?? 0;
          for (let i = 0; i < n; i++) {
            feed(s, 0, { mx: rng.next() < 0.5 ? 1 : -1, ...(rng.next() < 0.05 && { dash: true }) });
          }
          sent += n;
          steps.push(stepsOfTick(s));
          expect(p.input.credits).toBeGreaterThanOrEqual(0);
        }
        expect(largestLead(steps), `seed ${seed}`).toBeLessThanOrEqual(INPUT_CREDITS_MAX);
      }
    },
  );

  it.each([
    ["3 of every 12 ticks late", (t: number) => (t % 12 < 3 ? 0 : t % 12 === 3 ? 4 : 1)],
    ["12 held back, sent every 12 ticks", (t: number) => (t % 12 === 0 ? 12 : 0)],
    ["12 held back, sent every 13 ticks", (t: number) => (t % 13 === 0 ? 12 : 0)],
    ["24 sent every 12 ticks", (t: number) => (t % 12 === 0 ? 24 : 0)],
    ["15 sent every 14 ticks", (t: number) => (t % 14 === 0 ? 15 : 0)],
  ])("%s: over 40 s no faster than walking, plus the allowance once", (_, send) => {
    const s = play();
    const p = chef(s);
    const from = p.body.x;
    const ticks = 2400;
    for (let t = 0; t < ticks; t++) {
      for (let i = send(t); i > 0; i--) feed(s, 0, { mx: 1 });
      tickMatch(s, TICK_DT);
    }
    expect(p.body.x - from).toBeLessThanOrEqual((ticks + INPUT_CREDITS_MAX) * WALK_STEP + 1e-9);
  });

  it("connecting again and again gains no steps", () => {
    const s = play();
    const steps: number[] = [];
    for (let t = 0; t < 1200; t++) {
      if (t % 18 === 0) setPlayerConnected(s, 0, false);
      if (t % 18 === 12) {
        setPlayerConnected(s, 0, true);
        for (let i = 0; i < 12; i++) feed(s, 0, { mx: 1, dash: true });
      }
      steps.push(stepsOfTick(s));
    }
    expect(largestLead(steps)).toBeLessThanOrEqual(INPUT_CREDITS_MAX);
  });
});

describe("late inputs", () => {
  /** 600 inputs of a chef who turns, stops, dashes and presses keys. */
  function script(rng: Rng): InputMsg[] {
    const out: InputMsg[] = [];
    let mx = 1;
    let my = 0;
    for (let seq = 1; seq <= 600; seq++) {
      if (rng.next() < 0.1) mx = rng.int(3) - 1;
      if (rng.next() < 0.1) my = rng.int(3) - 1;
      const msg: InputMsg = { seq, mx, my, prep: false };
      if (rng.next() < 0.05) msg.dash = true;
      if (rng.next() < 0.05) msg.interact = true;
      if (rng.next() < 0.05) msg.throw = true;
      out.push(msg);
    }
    return out;
  }

  /** Plays `inputs`, input i arriving `late(i)` ticks late, in order; the body after each ack. */
  function run(inputs: readonly InputMsg[], late: (i: number) => number): Map<number, ChefBody> {
    const s = play();
    const p = chef(s);
    const bodies = new Map<number, ChefBody>();
    let next = 0;
    let open = 0; // the tick before which nothing later may arrive
    for (let t = 0; p.input.ackSeq < inputs.length; t++) {
      if (t > inputs.length + 100) throw new Error("an input was lost");
      for (;;) {
        const msg = inputs[next];
        if (msg === undefined || next > t) break;
        open = Math.max(open, next + late(next));
        if (open > t) break;
        queueInput(s, 0, msg);
        next += 1;
      }
      tickMatch(s, TICK_DT);
      bodies.set(p.input.ackSeq, { ...p.body });
    }
    return bodies;
  }

  it("up to 11 ticks late: the chef is where the inputs put it, and every press acts once", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const rng = createRng(seed);
      const inputs = script(rng);
      const onTime = run(inputs, () => 0);
      vi.clearAllMocks();
      const delays = inputs.map(() => (rng.next() < 0.15 ? rng.int(12) : 0));
      const bodies = run(inputs, (i) => delays[i] ?? 0);
      for (const [ack, body] of bodies) {
        if (ack > 0) expect(body, `seed ${seed}, ack ${ack}`).toEqual(onTime.get(ack));
      }
      const count = (key: "dash" | "interact" | "throw"): number =>
        inputs.filter((m) => m[key] === true).length;
      expect(vi.mocked(resolveInteract)).toHaveBeenCalledTimes(count("interact"));
      expect(vi.mocked(resolveThrow)).toHaveBeenCalledTimes(count("throw"));
      const dashes = vi.mocked(stepMovement).mock.calls.filter(([, m]) => m.dash).length;
      expect(dashes).toBe(count("dash"));
    }
  });
});
