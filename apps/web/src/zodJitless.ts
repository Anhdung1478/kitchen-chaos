/**
 * Turns on zod's `jitless` mode for the browser, equivalent to `z.config({ jitless: true })`. It
 * must be imported before anything that imports zod (main.tsx imports it first).
 *
 * Why: zod's first object parse probes for eval support with `new Function("")` in a try/catch.
 * Under the server's content security policy (no 'unsafe-eval') the throw is caught, but the
 * browser still reports a `script-src` violation on every page load. With `jitless` zod skips the
 * probe and parses without generated code, with the same results. The server keeps zod's JIT.
 *
 * How: @kc/web does not depend on zod itself (its schemas come from @kc/shared), so it cannot call
 * `z.config`. zod keeps that configuration on `globalThis.__zod_globalConfig` and adopts an object
 * already there (zod 4.6.7, v4/core/core.js: `globalThis.__zod_globalConfig ??= {}`), so the flag
 * is set on that object.
 */
interface ZodGlobalConfigHolder {
  __zod_globalConfig?: { jitless?: boolean };
}

const holder = globalThis as typeof globalThis & ZodGlobalConfigHolder;
holder.__zod_globalConfig ??= {};
holder.__zod_globalConfig.jitless = true;
