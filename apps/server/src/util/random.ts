import { randomBytes, randomInt, randomUUID } from "node:crypto";

export interface RandomSource {
  int(maxExclusive: number): number;
  bytes(n: number): Buffer;
  uuid(): string;
}

export const systemRandom: RandomSource = {
  int: (maxExclusive) => randomInt(maxExclusive),
  bytes: (n) => randomBytes(n),
  uuid: () => randomUUID(),
};

export function scriptedRandom(script: { ints?: number[]; uuids?: string[] }): RandomSource {
  const ints = [...(script.ints ?? [])];
  const uuids = [...(script.uuids ?? [])];
  return {
    int(maxExclusive) {
      const next = ints.shift();
      return next === undefined ? randomInt(maxExclusive) : next % maxExclusive;
    },
    bytes: (n) => randomBytes(n),
    uuid: () => uuids.shift() ?? randomUUID(),
  };
}
