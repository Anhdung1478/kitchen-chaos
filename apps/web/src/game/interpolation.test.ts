import { describe, expect, it } from "vitest";
import {
  facingFromWire,
  lerpAngle,
  PoseBuffer,
  PoseBufferSet,
  TELEPORT_DIST,
  type Pose2D,
} from "./interpolation";

const DEG = Math.PI / 180;

function pose(x: number, y = 0, facing = 0): Pose2D {
  return { x, y, facing };
}

function sampled(buffer: PoseBuffer, tick: number): Pose2D {
  const out = pose(NaN, NaN, NaN);
  expect(buffer.sample(tick, out)).toBe(true);
  return out;
}

/** Seeded pseudo-random numbers in [0, 1) (mulberry32). */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Angular distance between two angles, in [0, π]. */
function angleDist(a: number, b: number): number {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return d > Math.PI ? 2 * Math.PI - d : d;
}

describe("lerpAngle", () => {
  it("takes 350° → 10° the short way: halfway is 0°", () => {
    expect(lerpAngle(350 * DEG, 10 * DEG, 0.5)).toBeCloseTo(0, 9);
  });

  it("takes 3.1 → −3.1 rad the short way, through π", () => {
    expect(angleDist(lerpAngle(3.1, -3.1, 0.5), Math.PI)).toBeLessThan(1e-9);
    // Every point on the way stays near π, never swinging past 0.
    for (let t = 0; t <= 1; t += 0.125) {
      expect(angleDist(lerpAngle(3.1, -3.1, t), Math.PI)).toBeLessThanOrEqual(Math.PI - 3.1 + 1e-9);
    }
  });

  it("gives the ends at t = 0 and t = 1 and interpolates plain arcs linearly", () => {
    expect(angleDist(lerpAngle(1, 2, 0), 1)).toBeLessThan(1e-12);
    expect(angleDist(lerpAngle(1, 2, 1), 2)).toBeLessThan(1e-12);
    expect(lerpAngle(1, 2, 0.25)).toBeCloseTo(1.25, 12);
    expect(lerpAngle(-0.5, 0.5, 0.5)).toBeCloseTo(0, 12);
  });
});

describe("facingFromWire", () => {
  it("turns the wire byte into radians in [−π, π)", () => {
    expect(facingFromWire(0)).toBe(0);
    expect(facingFromWire(64)).toBeCloseTo(Math.PI / 2, 12);
    expect(facingFromWire(128)).toBeCloseTo(-Math.PI, 12);
    expect(facingFromWire(255)).toBeCloseTo((-2 * Math.PI) / 256, 12);
  });

  it("turns the short way across the wrap from 255 to 0", () => {
    const half = lerpAngle(facingFromWire(255), facingFromWire(0), 0.5);
    expect(half).toBeCloseTo(-Math.PI / 256, 12);
    for (let t = 0; t <= 1; t += 0.25) {
      expect(
        angleDist(lerpAngle(facingFromWire(255), facingFromWire(0), t), 0),
      ).toBeLessThanOrEqual((2 * Math.PI) / 256 + 1e-12);
    }
  });
});

describe("PoseBuffer", () => {
  it("is empty at first: sample returns false and leaves out untouched", () => {
    const buffer = new PoseBuffer();
    const out = pose(7, 8, 9);
    expect(buffer.sample(100, out)).toBe(false);
    expect(out).toEqual(pose(7, 8, 9));
    expect(buffer.latestTick()).toBeNull();
  });

  it("interpolates linearly between samples, holds the oldest before and the newest after", () => {
    const buffer = new PoseBuffer();
    buffer.push(100, pose(0));
    buffer.push(103, pose(0.3));
    expect(sampled(buffer, 101.5).x).toBeCloseTo(0.15, 12);
    expect(sampled(buffer, 99).x).toBe(0);
    expect(sampled(buffer, 110).x).toBe(0.3);
    expect(buffer.latestTick()).toBe(103);
  });

  it("returns an interior sample exactly at its tick", () => {
    const buffer = new PoseBuffer();
    buffer.push(100, pose(0, 0, 0.1));
    buffer.push(103, pose(0.4, 0.2, 0.2));
    buffer.push(106, pose(0.5, 0.9, 0.3));
    expect(sampled(buffer, 103)).toEqual(pose(0.4, 0.2, 0.2));
  });

  it("interpolates y and facing too, facing the short way", () => {
    const buffer = new PoseBuffer();
    buffer.push(100, pose(0, 1, 350 * DEG));
    buffer.push(102, pose(0, 2, 10 * DEG));
    const out = sampled(buffer, 101);
    expect(out.y).toBeCloseTo(1.5, 12);
    expect(out.facing).toBeCloseTo(0, 9);
  });

  it("returns facing in [−π, π) on every path, stored samples included", () => {
    const buffer = new PoseBuffer();
    buffer.push(100, pose(0, 0, 350 * DEG));
    buffer.push(103, pose(5, 0, 3 * Math.PI)); // a teleport: sampling copies stored samples
    expect(sampled(buffer, 90).facing).toBeCloseTo(-10 * DEG, 12);
    expect(sampled(buffer, 101).facing).toBeCloseTo(-10 * DEG, 12);
    expect(sampled(buffer, 103).facing).toBeCloseTo(-Math.PI, 12);
    expect(sampled(buffer, 200).facing).toBeCloseTo(-Math.PI, 12);
  });

  it("snaps instead of sliding across a teleport (respawn)", () => {
    const buffer = new PoseBuffer();
    buffer.push(100, pose(0, 0));
    buffer.push(103, pose(5, 0));
    expect(sampled(buffer, 102).x).toBe(0);
    expect(sampled(buffer, 103).x).toBe(5);
  });

  it("does not slide to a sample marked as a jump, however near it is", () => {
    const buffer = new PoseBuffer();
    buffer.push(100, pose(0));
    buffer.push(103, pose(1), true);
    buffer.push(103, pose(1)); // the same tick again (a resync keyframe) does not undo it
    buffer.push(106, pose(1.2));
    expect(sampled(buffer, 102.9).x).toBe(0);
    expect(sampled(buffer, 103).x).toBe(1);
    expect(sampled(buffer, 104.5).x).toBeCloseTo(1.1, 12);
  });

  it("forgets the jumps of samples it has dropped, and jumps at the end of a gap", () => {
    const buffer = new PoseBuffer(3);
    buffer.push(100, pose(0), true);
    for (let i = 1; i <= 3; i++) buffer.push(100 + 3 * i, pose(i));
    expect(sampled(buffer, 107.5).x).toBeCloseTo(2.5, 12);
    buffer.push(130, pose(4), true); // fills 127 with a copy of the newest first
    expect(sampled(buffer, 126).x).toBe(3);
    expect(sampled(buffer, 129).x).toBe(3);
    expect(sampled(buffer, 130).x).toBe(4);
  });

  it("measures the teleport distance in both axes, and slides at exactly TELEPORT_DIST", () => {
    const buffer = new PoseBuffer();
    buffer.push(100, pose(0, 0));
    buffer.push(103, pose(1.2, 1.2)); // 1.70 apart: more than TELEPORT_DIST, though each axis is less
    expect(sampled(buffer, 101.5).x).toBe(0);
    const near = new PoseBuffer();
    near.push(100, pose(0, 0));
    near.push(103, pose(TELEPORT_DIST, 0));
    expect(sampled(near, 101.5).x).toBeCloseTo(TELEPORT_DIST / 2, 12);
  });

  it("fills a gap: the entity holds still until one snapshot before the next sample, then slides", () => {
    const buffer = new PoseBuffer();
    buffer.push(100, pose(0, 0, 0.5));
    buffer.push(130, pose(0.6, 0, 0.8));
    for (const t of [100, 110, 120, 127]) expect(sampled(buffer, t)).toEqual(pose(0, 0, 0.5));
    expect(sampled(buffer, 128.5).x).toBeCloseTo(0.3, 12);
    expect(sampled(buffer, 128.5).facing).toBeCloseTo(0.65, 12);
    expect(sampled(buffer, 130).x).toBe(0.6);
  });

  it("fills a gap, then snaps when the new sample is far (8 tiles)", () => {
    const buffer = new PoseBuffer();
    buffer.push(100, pose(0));
    buffer.push(130, pose(8));
    expect(sampled(buffer, 129.9).x).toBe(0);
    expect(sampled(buffer, 130).x).toBe(8);
  });

  it("stays strictly increasing through a gap-fill when full", () => {
    const buffer = new PoseBuffer(4);
    for (let i = 0; i < 4; i++) buffer.push(100 + 3 * i, pose(0.1 * i)); // 100 … 109, full
    buffer.push(130, pose(1)); // adds 127 (copy of 109) and 130, dropping 100 and 103
    expect(buffer.latestTick()).toBe(130);
    expect(sampled(buffer, 0).x).toBeCloseTo(0.2, 12); // oldest kept: 106
    expect(sampled(buffer, 107.5).x).toBeCloseTo(0.25, 12);
    expect(sampled(buffer, 120).x).toBeCloseTo(0.3, 12); // held between 109 and 127
    expect(sampled(buffer, 128.5).x).toBeCloseTo(0.65, 12);
  });

  it("ignores a tick slightly older than the newest and replaces the same tick", () => {
    const buffer = new PoseBuffer();
    buffer.push(100, pose(0));
    buffer.push(103, pose(0.3));
    buffer.push(98, pose(-50));
    expect(sampled(buffer, 97).x).toBe(0);
    expect(buffer.latestTick()).toBe(103);
    buffer.push(103, pose(0.6));
    expect(sampled(buffer, 110).x).toBe(0.6);
    expect(sampled(buffer, 101.5).x).toBeCloseTo(0.3, 12);
  });

  it("starts a new timeline on a tick far below the newest (a new match)", () => {
    const buffer = new PoseBuffer();
    buffer.push(18_000, pose(5));
    buffer.push(18_003, pose(5.1));
    buffer.push(18_003 - 300, pose(-1)); // within a keyframe interval: still a duplicate
    expect(buffer.latestTick()).toBe(18_003);
    buffer.push(3, pose(1));
    expect(buffer.latestTick()).toBe(3);
    expect(sampled(buffer, 0).x).toBe(1);
    expect(sampled(buffer, 20_000).x).toBe(1);
  });

  it("a burst of 10 poses pushed at once, sampled 6 ticks behind the newest, interpolates", () => {
    const buffer = new PoseBuffer();
    for (let i = 0; i < 10; i++) buffer.push(100 + 3 * i, pose(0.2 * i, 0.02 * i * i, 0.05 * i));
    // newest = 127; 127 − 6 = 121 lies on sample 7; 121.75 lies between samples 7 (121) and 8 (124).
    const exact = sampled(buffer, buffer.latestTick()! - 6);
    expect(exact.x).toBeCloseTo(1.4, 12);
    expect(exact.y).toBeCloseTo(0.98, 12);
    const between = sampled(buffer, 121.75);
    expect(between.x).toBeCloseTo(1.4 + 0.25 * 0.2, 12);
    expect(between.y).toBeCloseTo(0.98 + 0.25 * (1.28 - 0.98), 12);
    expect(between.facing).toBeCloseTo(0.35 + 0.25 * 0.05, 12);
  });

  it("keeps at most `capacity` samples, dropping the oldest", () => {
    const buffer = new PoseBuffer(4);
    for (let i = 0; i < 10; i++) buffer.push(i * 3, pose(i * 0.5));
    // Kept: ticks 18, 21, 24, 27.
    expect(sampled(buffer, 0).x).toBe(3);
    expect(sampled(buffer, 19.5).x).toBeCloseTo(3.25, 12);
    expect(sampled(buffer, 100).x).toBe(4.5);
    const big = new PoseBuffer();
    for (let i = 0; i < 40; i++) big.push(i, pose(i * 0.01));
    expect(sampled(big, 0).x).toBeCloseTo(0.08, 12); // 32 kept: ticks 8 … 39
  });

  it("writes into the caller's object", () => {
    const buffer = new PoseBuffer();
    buffer.push(100, pose(1, 2, 3));
    const out = pose(0, 0, 0);
    buffer.sample(100, out);
    expect(out).toEqual(pose(1, 2, 3));
  });

  it("clear empties it, and then any tick is accepted again", () => {
    const buffer = new PoseBuffer();
    buffer.push(100, pose(1));
    buffer.clear();
    expect(buffer.latestTick()).toBeNull();
    expect(buffer.sample(100, pose(0))).toBe(false);
    buffer.push(5, pose(2));
    expect(sampled(buffer, 5).x).toBe(2);
  });

  it("property: an interpolated position lies within the box of its two bracketing samples", () => {
    const random = seeded(2026);
    const out = pose(0);
    for (let run = 0; run < 200; run++) {
      const buffer = new PoseBuffer();
      // The samples the buffer holds: what was pushed, plus the gap-fill copies.
      const samples: { tick: number; x: number; y: number }[] = [];
      let tick = Math.floor(random() * 1000);
      let x = random() * 20 - 10;
      let y = random() * 20 - 10;
      for (let i = 0; i < 12; i++) {
        const prev = samples[samples.length - 1];
        if (prev !== undefined && tick - prev.tick > 3) samples.push({ ...prev, tick: tick - 3 });
        samples.push({ tick, x, y });
        buffer.push(tick, pose(x, y, random() * 2 * Math.PI - Math.PI));
        tick += 1 + Math.floor(random() * 8);
        x += random() * 2.4 - 1.2; // some steps teleport, most slide
        y += random() * 2.4 - 1.2;
      }
      for (let probe = 0; probe < 20; probe++) {
        const first = samples[0]!.tick;
        const last = samples[samples.length - 1]!.tick;
        const t = first + random() * (last - first);
        expect(buffer.sample(t, out)).toBe(true);
        const b = samples.findIndex((s) => s.tick > t);
        const lo = samples[b - 1]!;
        const hi = samples[b]!;
        expect(out.x).toBeGreaterThanOrEqual(Math.min(lo.x, hi.x) - 1e-9);
        expect(out.x).toBeLessThanOrEqual(Math.max(lo.x, hi.x) + 1e-9);
        expect(out.y).toBeGreaterThanOrEqual(Math.min(lo.y, hi.y) - 1e-9);
        expect(out.y).toBeLessThanOrEqual(Math.max(lo.y, hi.y) + 1e-9);
      }
    }
  });
});

describe("PoseBufferSet", () => {
  it("keeps one buffer per key, and forgets a deleted key", () => {
    const set = new PoseBufferSet<number>();
    const out = pose(0);
    expect(set.sample(1, 100, out)).toBe(false);
    set.push(1, 100, pose(0));
    set.push(1, 103, pose(0.3));
    set.push(2, 100, pose(10));
    expect(set.sample(1, 101.5, out)).toBe(true);
    expect(out.x).toBeCloseTo(0.15, 12);
    expect(set.sample(2, 101.5, out)).toBe(true);
    expect(out.x).toBe(10);
    expect([...set.keys()].sort()).toEqual([1, 2]);
    set.delete(1);
    expect(set.sample(1, 101.5, out)).toBe(false);
    expect([...set.keys()]).toEqual([2]);
    set.push(1, 50, pose(4)); // a returning key starts from scratch
    expect(set.sample(1, 100, out)).toBe(true);
    expect(out.x).toBe(4);
  });

  it("a key reused after a long gap without delete holds its old pose, then snaps to the new", () => {
    const set = new PoseBufferSet<string>();
    const out = pose(0);
    set.push("item-7", 100, pose(2, 2));
    set.push("item-7", 4000, pose(9, 3)); // the id comes back far away, 65 s later
    expect(set.sample("item-7", 3994, out)).toBe(true); // render tick: 6 behind the newest
    expect(out).toEqual(pose(2, 2, 0));
    expect(set.sample("item-7", 4000, out)).toBe(true);
    expect(out).toEqual(pose(9, 3, 0));
  });

  it("clear forgets every key", () => {
    const set = new PoseBufferSet<number>();
    set.push(1, 100, pose(0));
    set.push(2, 100, pose(1));
    set.clear();
    expect([...set.keys()]).toEqual([]);
    expect(set.sample(1, 100, pose(0))).toBe(false);
  });
});
