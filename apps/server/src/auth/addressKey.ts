import { isIPv4, isIPv6 } from "node:net";

/** The most characters of a non-address kept in its key. */
const INVALID_KEY_MAX = 64;

/**
 * The rate-limit key for a client address (`req.ip`): an IPv4 address as itself, an IPv4-mapped
 * IPv6 address as its IPv4 form, any other IPv6 address as its /64 prefix (one subscriber usually
 * holds a whole /64, so per-address keys would let them rotate through it). A zone id is ignored.
 * Anything else is keyed `invalid:` plus its first 64 characters, lowercased, so it can never share
 * a key with a real address.
 */
export function addressKey(ip: string): string {
  if (isIPv4(ip)) return ip;
  const zone = ip.indexOf("%");
  const address = zone === -1 ? ip : ip.slice(0, zone);
  const groups = isIPv6(address) ? ipv6Groups(address) : undefined;
  if (groups === undefined) return `invalid:${ip.toLowerCase().slice(0, INVALID_KEY_MAX)}`;
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, g = 0, h = 0] = groups;
  if (a === 0 && b === 0 && c === 0 && d === 0 && e === 0 && f === 0xffff) {
    return [g >> 8, g & 0xff, h >> 8, h & 0xff].join(".");
  }
  return `${[a, b, c, d].map((group) => group.toString(16)).join(":")}::/64`;
}

/** The eight 16-bit groups of an address that `isIPv6` accepted (without a zone id). */
function ipv6Groups(address: string): number[] | undefined {
  let text = address;
  const lastColon = text.lastIndexOf(":");
  const tail = text.slice(lastColon + 1);
  if (tail.includes(".")) {
    if (!isIPv4(tail)) return undefined;
    const [p = 0, q = 0, r = 0, s = 0] = tail.split(".").map(Number);
    text = `${text.slice(0, lastColon + 1)}${((p << 8) | q).toString(16)}:${((r << 8) | s).toString(16)}`;
  }
  const halves = text.split("::");
  const parse = (part: string | undefined): number[] =>
    part === undefined || part === "" ? [] : part.split(":").map((group) => parseInt(group, 16));
  const head = parse(halves[0]);
  if (halves.length === 1) return head.length === 8 ? head : undefined;
  const rest = parse(halves[1]);
  const missing = 8 - head.length - rest.length;
  if (halves.length !== 2 || missing < 1) return undefined;
  return [...head, ...new Array<number>(missing).fill(0), ...rest];
}
