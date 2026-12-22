import * as msgpackParser from "socket.io-msgpack-parser";
import { describe, expect, it, vi } from "vitest";
import { LIMITS } from "../config/limits";
import { MAX_PACKET_DEPTH, packetParser, readPacket } from "./packetParser";

const MAX = LIMITS.socketMaxPayloadBytes;

/** The packet as the web client's own encoder writes it. */
function encoded(packet: unknown): Buffer {
  const [bytes] = new msgpackParser.Encoder().encode(packet) as unknown as [Uint8Array];
  return Buffer.from(bytes);
}

const event = (...data: unknown[]) => ({ type: 2, nsp: "/", options: { compress: true }, data });

/** One of every packet the client sends, and the numbers and lengths of every encoded size. */
const REAL_PACKETS: readonly object[] = [
  { type: 0, nsp: "/", data: undefined },
  { type: 1, nsp: "/" },
  event("match:input", { seq: 1, mx: 0, my: 0, prep: false }),
  event("match:input", { seq: 70_000, mx: -0.7071067811865476, my: 1, prep: true, dash: true }),
  event("match:input", { seq: 300, mx: 1, my: -1, prep: false, interact: true, throw: true }),
  { ...event("room:create", {}), id: 0 },
  { ...event("room:join", { code: "ABC234" }), id: 200 },
  { ...event("room:setReady", { ready: true }), id: 65_536 },
  { ...event("room:setChef", { chefId: "basil" }), id: 5_000_000_000 },
  { ...event("room:setLevel", { levelId: "starter-kitchen" }), id: 7 },
  event("x", [null, undefined, true, false, "", "Ph\u1edf b\u00f2 \ud83c\udf5c", "a".repeat(300)]),
  event("x", [0, 127, 128, 255, 256, 65_535, 65_536, 2 ** 32, Number.MAX_SAFE_INTEGER]),
  event("x", [-1, -32, -33, -128, -129, -32_768, -32_769, -(2 ** 31) - 1, -(2 ** 40)]),
  event("x", [0.1, -0.0015, Infinity, "b".repeat(40), Array.from({ length: 20 }, (_, i) => i)]),
  event("x", Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`key${i}`, i]))),
];

/** Park-Miller: the same bytes in every run. */
function createRandom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % below;
  };
}

function nested(depth: number): unknown {
  let value: unknown = 1;
  for (let i = 0; i < depth; i++) value = [value];
  return value;
}

describe("readPacket", () => {
  it.each(REAL_PACKETS.map((packet) => [JSON.stringify(packet).slice(0, 80), packet] as const))(
    "reads %s as it was written",
    (_name, packet) => {
      expect(readPacket(encoded(packet))).toEqual(packet);
    },
  );

  it("keeps an undefined field, as the client's encoder writes one", () => {
    const packet = readPacket(encoded({ type: 0, nsp: "/", data: undefined })) as object;
    expect(Object.keys(packet)).toEqual(["type", "nsp", "data"]);
  });

  it("refuses every real packet that is cut short or has a byte too many", () => {
    for (const packet of REAL_PACKETS) {
      const bytes = encoded(packet);
      for (let end = 0; end < bytes.length; end++) {
        expect(() => readPacket(bytes.subarray(0, end))).toThrow("ends too early");
      }
      expect(() => readPacket(Buffer.concat([bytes, Buffer.from([0])]))).toThrow("trailing bytes");
    }
  });

  it.each([
    ["map 16", [0xde, 0xff, 0xff]],
    ["array 16", [0xdc, 0xff, 0xff]],
    ["str 8", [0xd9, 0xff]],
    ["str 16", [0xda, 0xff, 0xff]],
    ["fixmap", [0x8f]],
    ["fixarray", [0x9f]],
    ["fixstr", [0xbf]],
  ])("refuses a %s longer than the message", (_name, head) => {
    expect(() => readPacket(Buffer.from(head))).toThrow("ends too early");
    expect(() => readPacket(Buffer.from([...head, 0xc0, 0xc0]))).toThrow("ends too early");
  });

  it.each([
    ["bin 8", 0xc4],
    ["bin 16", 0xc5],
    ["bin 32", 0xc6],
    ["ext 8", 0xc7],
    ["ext 16", 0xc8],
    ["ext 32", 0xc9],
    ["float 32", 0xca],
    ["fixext 2", 0xd5],
    ["fixext 4", 0xd6],
    ["fixext 8 (a date)", 0xd7],
    ["fixext 16", 0xd8],
    ["str 32", 0xdb],
    ["array 32", 0xdd],
    ["map 32", 0xdf],
    ["the unused type", 0xc1],
  ])("refuses %s, whatever follows", (_name, type) => {
    for (const fill of [0x00, 0x01, 0x12, 0xff]) {
      expect(() =>
        readPacket(Buffer.concat([Buffer.from([type]), Buffer.alloc(40, fill)])),
      ).toThrow("unknown type");
    }
  });

  it("takes extension type 0 with a zero byte, undefined, and no other of that size", () => {
    expect(readPacket(Buffer.from([0xd4, 0, 0]))).toBeUndefined();
    expect(() => readPacket(Buffer.from([0xd4, 0, 1]))).toThrow("unknown type");
    expect(() => readPacket(Buffer.from([0xd4, 5, 0]))).toThrow("unknown type");
  });

  it("refuses values nested deeper than the limit, up to a whole message of them", () => {
    expect(readPacket(encoded(nested(MAX_PACKET_DEPTH)))).toEqual(nested(MAX_PACKET_DEPTH));
    expect(() => readPacket(encoded(nested(MAX_PACKET_DEPTH + 1)))).toThrow("nested too deep");
    expect(() => readPacket(Buffer.alloc(MAX, 0x91))).toThrow("nested too deep");
    expect(() => readPacket(Buffer.alloc(MAX, 0x81))).toThrow("nested too deep");
  });

  it("refuses a key that is not text, and the key __proto__", () => {
    const key = (...bytes: number[]) => Buffer.from([0x81, ...bytes, 0x01]);
    expect(() => readPacket(key(0x05))).toThrow("bad key");
    expect(() => readPacket(key(0xc0))).toThrow("bad key");
    expect(() => readPacket(key(0x91, 0x01))).toThrow("bad key");
    expect(() => readPacket(key(0xa9, ...Buffer.from("__proto__")))).toThrow("bad key");
  });

  it("makes a key such as constructor or toString a plain field", () => {
    const names = { constructor: 1, toString: 2, hasOwnProperty: 3 };
    const read = readPacket(encoded(names)) as object;
    expect(Object.entries(read)).toEqual(Object.entries(names));
    expect(Object.getPrototypeOf(read)).toBe(Object.prototype);
  });

  it.each([["text"], [""], [undefined], [null], [new ArrayBuffer(4)], [[1, 2]]])(
    "refuses %j, which is not a binary message",
    (message) => {
      expect(() => readPacket(message)).toThrow("not binary");
    },
  );
});

/** What the client's parser makes of a message (only for one the server's parser has accepted). */
function decodedByClient(message: Buffer): unknown {
  const decoder = new msgpackParser.Decoder();
  let result: unknown;
  decoder.on("decoded", (packet: unknown) => (result = packet));
  decoder.add(message);
  return result;
}

/** Decodes the message; true when it was a packet. A refusal must be an ordinary error. */
function decodes(message: Buffer): boolean {
  const decoder = new packetParser.Decoder();
  const decoded = vi.fn();
  decoder.on("decoded", decoded);
  try {
    decoder.add(message);
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(RangeError);
    expect(decoded).not.toHaveBeenCalled();
    return false;
  }
  expect(decoded.mock.calls).toEqual([[decodedByClient(message)]]);
  return true;
}

describe("the server's parser", () => {
  it("decodes the client's packets and refuses values that are no packet", () => {
    for (const packet of REAL_PACKETS) expect(decodes(encoded(packet))).toBe(true);
    for (const value of [null, 1, "x", [], {}, { type: 9, nsp: "/" }, { type: 2, nsp: 1 }]) {
      expect(decodes(encoded(value))).toBe(false);
    }
  });

  it("encodes as the client's parser does", () => {
    const packet = event("room:none", {});
    expect(new packetParser.Encoder().encode(packet)).toEqual(
      new msgpackParser.Encoder().encode(packet),
    );
  });

  it("answers random bytes and changed real packets quickly, with a packet or an ordinary error", () => {
    const random = createRandom(7);
    const real = REAL_PACKETS.map(encoded);
    let slowest = 0;
    let accepted = 0;
    const run = (message: Buffer) => {
      const started = performance.now();
      if (decodes(message)) accepted += 1;
      slowest = Math.max(slowest, performance.now() - started);
    };
    for (let i = 0; i < 5000; i++) {
      run(Buffer.from(Array.from({ length: random(60) }, () => random(256))));
    }
    for (let i = 0; i < 20_000; i++) {
      const bytes = Buffer.from(real[random(real.length)] as Buffer);
      for (let n = random(3); n >= 0; n--) bytes[random(bytes.length)] = random(256);
      run(random(4) === 0 ? bytes.subarray(0, random(bytes.length + 1)) : bytes);
    }
    for (let type = 0; type < 256; type++) run(Buffer.alloc(MAX, type));
    for (let i = 0; i < 40; i++) {
      run(Buffer.from(Array.from({ length: MAX }, () => random(256))));
    }
    expect(accepted).toBeGreaterThan(0);
    // The largest message is 16 kB: a few milliseconds at most. The room is for a busy PC.
    expect(slowest).toBeLessThan(500);
  });

  it("reads as many values as the largest message can hold", () => {
    // 4 lists of 4,000 empty maps, one byte each.
    const lists = Array.from({ length: 4 }, () => [0xdc, 0x0f, 0xa0, ...Buffer.alloc(4000, 0x80)]);
    const message = Buffer.from([0x94, ...lists.flat()]);
    expect(message.length).toBeLessThanOrEqual(MAX);
    const value = readPacket(message) as object[][];
    expect(value.map((list) => list.length)).toEqual([4000, 4000, 4000, 4000]);
  });
});
