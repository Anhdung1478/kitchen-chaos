import { uuidSchema } from "@kc/shared";

/** "<ISO time>|<uuid>" is 24 + 1 + 36 = 61 bytes, 82 characters of base64url; anything longer is not ours. */
const MAX_CURSOR_LENGTH = 100;
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const ISO_MILLIS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Opaque page marker: the finish time and id of the last match of a page. */
export function encodeCursor(endedAt: Date, matchId: string): string {
  return Buffer.from(`${endedAt.toISOString()}|${matchId}`, "utf8").toString("base64url");
}

/** The marker's parts, or null for anything that is not exactly what `encodeCursor` makes. */
export function decodeCursor(cursor: string): { endedAt: Date; matchId: string } | null {
  if (cursor.length === 0 || cursor.length > MAX_CURSOR_LENGTH || !BASE64URL.test(cursor)) {
    return null;
  }
  const text = Buffer.from(cursor, "base64url").toString("utf8");
  const parts = text.split("|");
  if (parts.length !== 2) return null;
  const [iso, matchId] = parts as [string, string];
  if (!ISO_MILLIS.test(iso) || !uuidSchema.safeParse(matchId).success) return null;
  const endedAt = new Date(iso);
  if (Number.isNaN(endedAt.getTime()) || endedAt.toISOString() !== iso) return null;
  // Rejects padding or stray bits that decode to the same text.
  if (encodeCursor(endedAt, matchId) !== cursor) return null;
  return { endedAt, matchId };
}
