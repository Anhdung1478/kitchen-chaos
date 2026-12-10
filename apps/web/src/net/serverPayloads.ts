/** What the shared zod schemas offer, without importing zod here. */
export interface PayloadSchema<T> {
  safeParse(data: unknown): { success: true; data: T } | { success: false };
}

/** Development builds only (Vite's `import.meta.env.DEV`); the player sees nothing. */
function reportInDevelopment(event: string): void {
  if (import.meta.env.DEV)
    console.warn(`[kc] dropped a malformed "${event}" payload from the server`);
}

/**
 * Checks a server payload against its shared schema. A payload that fails is dropped (null) and
 * reported once per event name.
 */
export function createPayloadCheck(
  report: (event: string) => void = reportInDevelopment,
): <T>(event: string, schema: PayloadSchema<T>, raw: unknown) => T | null {
  const reported = new Set<string>();
  return (event, schema, raw) => {
    const parsed = schema.safeParse(raw);
    if (parsed.success) return parsed.data;
    if (!reported.has(event)) {
      reported.add(event);
      report(event);
    }
    return null;
  };
}
