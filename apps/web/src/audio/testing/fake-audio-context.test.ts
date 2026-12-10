import { describe, expect, it } from "vitest";
import { createFakeContext, FakeAudioContext } from "./fake-audio-context";

describe("FakeAudioContext", () => {
  it("counts the contexts it creates", () => {
    const before = FakeAudioContext.contextsCreated;
    new FakeAudioContext();
    expect(FakeAudioContext.contextsCreated).toBe(before + 1);
  });

  it("records every created node with its kind", () => {
    const fake = new FakeAudioContext();
    fake.createOscillator();
    fake.createBufferSource();
    fake.createGain();
    fake.createBiquadFilter();
    fake.createStereoPanner();
    fake.createDynamicsCompressor();
    expect(fake.nodes.map((n) => n.kind)).toEqual([
      "oscillator",
      "buffersource",
      "gain",
      "biquad",
      "panner",
      "compressor",
    ]);
  });

  it("records connections and disconnection", () => {
    const fake = new FakeAudioContext();
    const osc = fake.createOscillator();
    const gain = fake.createGain();
    expect(osc.connect(gain)).toBe(gain);
    gain.connect(fake.destination);
    osc.connect(gain.gain);
    expect(osc.connections).toEqual([gain, gain.gain]);
    expect(gain.connections).toEqual([fake.destination]);
    expect(osc.disconnected).toBe(false);
    osc.disconnect();
    expect(osc.disconnected).toBe(true);
  });

  it("logs param automation calls in order", () => {
    const fake = new FakeAudioContext();
    const g = fake.createGain().gain;
    g.setValueAtTime(0.0001, 0);
    g.linearRampToValueAtTime(1, 0.01);
    g.exponentialRampToValueAtTime(0.0001, 0.2);
    g.setTargetAtTime(0, 0.3, 0.02);
    g.cancelScheduledValues(0.25);
    expect(g.events).toEqual([
      { type: "setValueAtTime", value: 0.0001, time: 0 },
      { type: "linearRampToValueAtTime", value: 1, time: 0.01 },
      { type: "exponentialRampToValueAtTime", value: 0.0001, time: 0.2 },
      { type: "setTargetAtTime", value: 0, time: 0.3, timeConstant: 0.02 },
      { type: "cancelScheduledValues", time: 0.25 },
    ]);
  });

  it("logs cancelAndHoldAtTime, and lacks it when built with cancelAndHold: false", () => {
    const g = new FakeAudioContext().createGain().gain;
    g.cancelAndHoldAtTime?.(0.4);
    expect(g.events).toEqual([{ type: "cancelAndHoldAtTime", time: 0.4 }]);
    const without = new FakeAudioContext({ cancelAndHold: false });
    expect(without.createGain().gain.cancelAndHoldAtTime).toBeUndefined();
    expect(without.createOscillator().frequency.cancelAndHoldAtTime).toBeUndefined();
  });

  it("rejects automation the real API rejects", () => {
    const g = new FakeAudioContext().createGain().gain;
    expect(() => g.exponentialRampToValueAtTime(0, 1)).toThrow(RangeError);
    expect(() => g.setValueAtTime(1, -1)).toThrow(RangeError);
    expect(() => g.setValueAtTime(Number.NaN, 0)).toThrow(TypeError);
    expect(() => g.setTargetAtTime(0, 0, -1)).toThrow(RangeError);
  });

  it("enforces start-once and no stop before start", () => {
    const fake = new FakeAudioContext();
    const osc = fake.createOscillator();
    expect(() => osc.stop(1)).toThrow();
    osc.start(0);
    expect(() => osc.start(0)).toThrow();
    osc.stop(1);
    osc.stop(0.5);
    expect(osc.stoppedAt).toBe(0.5);
  });

  it("advance fires onended for stopped sources in time order and not for unstopped ones", async () => {
    const fake = new FakeAudioContext();
    await fake.resume();
    const order: string[] = [];
    const a = fake.createOscillator();
    const b = fake.createBufferSource();
    const c = fake.createOscillator();
    const late = fake.createOscillator();
    for (const [name, node] of [
      ["a", a],
      ["b", b],
      ["c", c],
      ["late", late],
    ] as const) {
      node.onended = () => order.push(`${name}@${fake.currentTime}`);
    }
    a.start(0);
    b.start(0);
    c.start(0); // never stopped
    late.start(0);
    a.stop(0.3);
    b.stop(0.1);
    late.stop(5);
    fake.advance(0.5);
    expect(order).toEqual(["b@0.1", "a@0.3"]);
    expect(fake.currentTime).toBe(0.5);
    fake.advance(1);
    expect(order).toEqual(["b@0.1", "a@0.3"]);
    fake.advance(4);
    expect(order).toEqual(["b@0.1", "a@0.3", "late@5"]);
  });

  it("fires onended only once, also for sources stopped from inside a callback", async () => {
    const fake = new FakeAudioContext();
    await fake.resume();
    const order: string[] = [];
    const a = fake.createOscillator();
    const b = fake.createOscillator();
    a.start(0);
    b.start(0);
    a.onended = () => {
      order.push("a");
      b.stop(fake.currentTime);
    };
    b.onended = () => order.push("b");
    a.stop(0.1);
    fake.advance(0.2);
    fake.advance(0.2);
    expect(order).toEqual(["a", "b"]);
  });

  it("does not advance a context that is not running", () => {
    const fake = new FakeAudioContext();
    expect(fake.state).toBe("suspended");
    expect(() => fake.advance(0.1)).toThrow();
  });

  it("updates state on resume, suspend and close", async () => {
    const fake = new FakeAudioContext();
    await fake.resume();
    expect(fake.state).toBe("running");
    await fake.suspend();
    expect(fake.state).toBe("suspended");
    await fake.close();
    expect(fake.state).toBe("closed");
    expect(fake.closeCalls).toBe(1);
    await expect(fake.resume()).rejects.toThrow();
  });

  it("creates buffers with writable channel data", () => {
    const fake = new FakeAudioContext({ sampleRate: 8000 });
    const buffer = fake.createBuffer(1, 16000, fake.sampleRate);
    expect(buffer.numberOfChannels).toBe(1);
    expect(buffer.length).toBe(16000);
    expect(buffer.duration).toBe(2);
    buffer.getChannelData(0)[3] = 0.5;
    expect(buffer.getChannelData(0)[3]).toBe(0.5);
  });

  it("createFakeContext builds a context lazily, once per call", () => {
    const harness = createFakeContext();
    expect(harness.calls).toBe(0);
    expect(() => harness.fake).toThrow();
    const ctx = harness.createContext();
    expect(harness.calls).toBe(1);
    expect(ctx).toBe(harness.fake as unknown as AudioContext);
  });
});

describe("FakeParam value assignments", () => {
  it("logs direct assignments separately from automation and keeps reads working", () => {
    const gain = new FakeAudioContext().createGain();
    expect(gain.gain.value).toBe(1);
    expect(gain.gain.assignments).toEqual([]);
    gain.gain.value = 0.25;
    expect(gain.gain.value).toBe(0.25);
    expect(gain.gain.assignments).toEqual([0.25]);
    expect(gain.gain.events).toEqual([]);
  });
});

describe("periodic waves and the pending-source clock", () => {
  it("records a periodic wave's coefficients and makes the oscillator custom", () => {
    const ctx = new FakeAudioContext();
    const wave = ctx.createPeriodicWave([0, 0.5], [0, 0.25], { disableNormalization: true });
    expect(wave.real).toEqual([0, 0.5]);
    expect(wave.imag).toEqual([0, 0.25]);
    expect(wave.disableNormalization).toBe(true);
    expect(ctx.createPeriodicWave([0, 1], [0, 0]).disableNormalization).toBe(false);
    expect(() => ctx.createPeriodicWave([0, 1], [0])).toThrow("IndexSizeError");
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave);
    expect(osc.type).toBe("custom");
    expect(osc.periodicWave).toBe(wave);
  });

  it("ends equal stop times in creation order, even when started in the other order", async () => {
    const ctx = new FakeAudioContext();
    await ctx.resume();
    const order: string[] = [];
    const a = ctx.createOscillator();
    const b = ctx.createOscillator();
    a.onended = () => order.push("a");
    b.onended = () => order.push("b");
    b.start(0);
    a.start(0);
    b.stop(0.1);
    a.stop(0.1);
    ctx.advance(0.2);
    expect(order).toEqual(["a", "b"]);
  });

  it("fires onended once and ignores sources that never started", async () => {
    const ctx = new FakeAudioContext();
    await ctx.resume();
    let ended = 0;
    const never = ctx.createOscillator();
    never.onended = () => ended++;
    const once = ctx.createOscillator();
    once.onended = () => ended++;
    once.start(0);
    once.stop(0.05);
    ctx.advance(0.1);
    ctx.advance(0.1);
    expect(ended).toBe(1);
  });
});
