import { z } from "zod";

/**
 * Turns on zod's jitless mode: schemas built afterwards parse without generated code (same
 * results) and zod skips its `new Function("")` eval probe. The browser needs it because the
 * server's content security policy has no 'unsafe-eval': the probe's throw is caught, but the
 * browser still reports a `script-src` violation.
 *
 * zod runs the probe when a `z.object` is built, and the package index builds its schemas at
 * import, so this lives in its own entry point (`@kc/shared/zod-config`), imports nothing but zod,
 * and is called by the web app before anything imports the index. Importing it changes nothing;
 * the server never calls it and keeps zod's JIT.
 */
export function disableZodJit(): void {
  z.config({ jitless: true });
}
