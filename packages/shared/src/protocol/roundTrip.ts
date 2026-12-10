import type { z } from "zod";

/**
 * Sends `value` through JSON (as the wire does) and parses the result with `schema`.
 * Used by the protocol tests: a valid payload must come back unchanged.
 */
export function roundTrip(schema: z.ZodType, value: unknown): unknown {
  return schema.parse(JSON.parse(JSON.stringify(value)));
}
