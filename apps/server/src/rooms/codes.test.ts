import { describe, expect, it } from "vitest";
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "@kc/shared";
import { scriptedRandom, systemRandom, type RandomSource } from "../util/random";
import {
  ROOM_CODE_MAX_ATTEMPTS,
  RoomCodeExhaustedError,
  generateRoomCode,
  normalizeRoomCode,
} from "./codes";

const CODE_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ2-9]{6}$/;
const nothingTaken = (): boolean => false;

/** A random source that records every `int` bound it is asked for. */
function recordingRandom(inner: RandomSource): { random: RandomSource; bounds: number[] } {
  const bounds: number[] = [];
  return {
    bounds,
    random: {
      int(maxExclusive) {
        bounds.push(maxExclusive);
        return inner.int(maxExclusive);
      },
      bytes: (n) => inner.bytes(n),
      uuid: () => inner.uuid(),
    },
  };
}

describe("generateRoomCode", () => {
  it("maps each scripted int to the shared alphabet", () => {
    expect(generateRoomCode(scriptedRandom({ ints: [0, 1, 2, 3, 30, 31] }), nothingTaken)).toBe(
      "ABCD89",
    );
  });

  it("produces 1000 codes that all match the room code pattern", () => {
    for (let i = 0; i < 1000; i++) {
      expect(generateRoomCode(systemRandom, nothingTaken)).toMatch(CODE_PATTERN);
    }
  });

  it("draws one int per character with the alphabet size as the bound (no modulo step)", () => {
    const { random, bounds } = recordingRandom(systemRandom);
    generateRoomCode(random, nothingTaken);
    expect(bounds).toEqual(
      Array.from({ length: ROOM_CODE_LENGTH }, () => ROOM_CODE_ALPHABET.length),
    );
  });

  it("retries while the code is taken and returns the first free one", () => {
    const random = scriptedRandom({ ints: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1] });
    const seen: string[] = [];
    const code = generateRoomCode(random, (candidate) => {
      seen.push(candidate);
      return candidate === "AAAAAA";
    });
    expect(code).toBe("BBBBBB");
    expect(seen).toEqual(["AAAAAA", "BBBBBB"]);
  });

  it("gives up with RoomCodeExhaustedError after a bounded number of tries", () => {
    let checks = 0;
    let thrown: unknown;
    try {
      generateRoomCode(systemRandom, () => {
        checks++;
        return true;
      });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(RoomCodeExhaustedError);
    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).name).toBe("RoomCodeExhaustedError");
    expect((thrown as Error).message).toMatch(/free room code/);
    expect(checks).toBe(ROOM_CODE_MAX_ATTEMPTS);
  });
});

describe("normalizeRoomCode", () => {
  it("trims and uppercases a valid code", () => {
    expect(normalizeRoomCode("abcd23")).toBe("ABCD23");
    expect(normalizeRoomCode(" abc234 ")).toBe("ABC234");
  });

  it.each(["ABCD0O", "ABCD1I", "ABC23", "ABCD234", "", "ABC-23"])("rejects %j", (input) => {
    expect(normalizeRoomCode(input)).toBeNull();
  });

  it("accepts every generated code unchanged", () => {
    const code = generateRoomCode(systemRandom, nothingTaken);
    expect(normalizeRoomCode(code)).toBe(code);
  });
});
