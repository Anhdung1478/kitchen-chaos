import { disableZodJit } from "@kc/shared/zod-config";

// zod's jitless mode for the browser (see disableZodJit): without it, building @kc/shared's schemas
// probes for eval support and the content security policy reports a script-src violation on every
// page load. zod probes when a schema is built, and @kc/shared builds its schemas at import, so this
// must run before anything imports @kc/shared: main.tsx imports this module first.
disableZodJit();
