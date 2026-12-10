import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, roomCodeSchema } from "@kc/shared";
import type { RandomSource } from "../util/random";

/** How many candidate codes `generateRoomCode` tries before it gives up. */
export const ROOM_CODE_MAX_ATTEMPTS = 50;

/** Thrown by `generateRoomCode` when every candidate it drew was taken: a fault, not bad luck. */
export class RoomCodeExhaustedError extends Error {
  override readonly name = "RoomCodeExhaustedError";
  constructor() {
    super(`Could not find a free room code in ${ROOM_CODE_MAX_ATTEMPTS} attempts.`);
  }
}

/**
 * A random room code: `ROOM_CODE_LENGTH` characters, each `ROOM_CODE_ALPHABET[random.int(32)]`.
 * `random.int` draws uniformly below its bound (crypto.randomInt), so there is no modulo bias.
 * A candidate for which `isTaken` returns true is discarded and another drawn; after
 * `ROOM_CODE_MAX_ATTEMPTS` taken candidates this throws `RoomCodeExhaustedError`.
 */
export function generateRoomCode(random: RandomSource, isTaken: (code: string) => boolean): string {
  for (let attempt = 0; attempt < ROOM_CODE_MAX_ATTEMPTS; attempt++) {
    let code = "";
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET.charAt(random.int(ROOM_CODE_ALPHABET.length));
    }
    if (!isTaken(code)) return code;
  }
  throw new RoomCodeExhaustedError();
}

/** A typed room code, trimmed and uppercased; null if it is not 6 characters of the alphabet. */
export function normalizeRoomCode(input: string): string | null {
  const parsed = roomCodeSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}
