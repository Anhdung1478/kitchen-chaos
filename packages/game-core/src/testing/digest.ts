// A canonical text form of a whole MatchState, for the determinism guard. Never imported by non-test source.
import type { MatchState } from "../match";
import type { Rng } from "../rng";

/** The draw count of each rng wrapped by countRngDraws. */
const drawCounts = new WeakMap<Rng, { n: number }>();

/**
 * Replaces state.rng with a wrapper that gives the same values and counts every next() and int() call
 * (one each). stateDigest and stateHash then include the count as `rngDraws`, so a run that draws a
 * different number of times differs in the digest on the tick it happens. Idempotent.
 */
export function countRngDraws(state: MatchState): void {
  const inner = state.rng;
  if (drawCounts.has(inner)) return;
  const count = { n: 0 };
  const counted: Rng = {
    next: () => {
      count.n += 1;
      return inner.next();
    },
    int: (n) => {
      count.n += 1;
      return inner.int(n);
    },
  };
  drawCounts.set(counted, count);
  state.rng = counted;
}

/** The draws counted on state.rng since countRngDraws, or null when it is not counted. */
export function rngDraws(state: MatchState): number | null {
  return drawCounts.get(state.rng)?.n ?? null;
}

/** What the digest writes: the state with the rng as "rng" and its draw count (null when not counted). */
function digestable(state: MatchState): Record<string, unknown> {
  return { ...state, rng: "rng", rngDraws: rngDraws(state) };
}

/** Receives the canonical JSON piece by piece. */
interface Sink {
  push(...pieces: string[]): void;
}

/** Appends the canonical JSON of `value` to `out`; `path` names it in error messages. */
function write(value: unknown, path: string, out: Sink): void {
  if (value === null) {
    out.push("null");
    return;
  }
  switch (typeof value) {
    case "number":
      if (!Number.isFinite(value)) {
        throw new Error(`stateDigest: ${String(value)} at ${path} (rule: every number is finite)`);
      }
      // -0 and 0 are different doubles; keep them apart so "bit-identical" means what it says.
      out.push(Object.is(value, -0) ? "-0" : JSON.stringify(value));
      return;
    case "string":
    case "boolean":
      out.push(JSON.stringify(value));
      return;
    case "undefined":
    case "function":
      out.push("null"); // only reached inside arrays: object fields of these kinds are dropped
      return;
    case "object":
      break;
    default:
      throw new Error(`stateDigest: unsupported ${typeof value} at ${path}`);
  }
  if (value instanceof Map) {
    out.push("[");
    let i = 0;
    for (const [k, v] of value) {
      if (i > 0) out.push(",");
      out.push("[");
      write(k, `${path}<key ${i}>`, out);
      out.push(",");
      write(v, `${path}.get(${String(k)})`, out);
      out.push("]");
      i += 1;
    }
    out.push("]");
    return;
  }
  if (value instanceof Set) throw new Error(`stateDigest: unsupported Set at ${path}`);
  if (Array.isArray(value) || value instanceof Uint8Array) {
    const items: ArrayLike<unknown> = value;
    out.push("[");
    for (let i = 0; i < items.length; i++) {
      if (i > 0) out.push(",");
      write(items[i], `${path}[${i}]`, out);
    }
    out.push("]");
    return;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((k) => record[k] !== undefined && typeof record[k] !== "function")
    .sort();
  out.push("{");
  keys.forEach((k, i) => {
    if (i > 0) out.push(",");
    out.push(JSON.stringify(k), ":");
    write(record[k], `${path}.${k}`, out);
  });
  out.push("}");
}

/**
 * Canonical JSON of the whole state: Maps as [key, value] arrays in insertion order, Uint8Array as
 * a plain array, `rng` replaced by "rng" plus `rngDraws` (see countRngDraws), functions dropped. Object keys are sorted, so only the
 * values count. Throws, naming the path, on a non-finite number anywhere in the state (a NaN
 * position must fail the determinism guard loudly, not compare equal as "null").
 */
export function stateDigest(state: MatchState): string {
  const out: string[] = [];
  write(digestable(state), "state", out);
  return out.join("");
}

/** FNV-1a offset basis and prime (32-bit). */
const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

/**
 * A 32-bit FNV-1a hash of exactly the text stateDigest would return (UTF-16 code units), computed
 * without building the string. Same checks, same errors. For storing one number per tick; recompute
 * stateDigest to show a difference.
 */
export function stateHash(state: MatchState): number {
  let h = FNV_OFFSET;
  const sink: Sink = {
    push(...pieces: string[]): void {
      for (const piece of pieces) {
        for (let i = 0; i < piece.length; i++) h = Math.imul(h ^ piece.charCodeAt(i), FNV_PRIME);
      }
    },
  };
  write(digestable(state), "state", sink);
  return h >>> 0;
}
