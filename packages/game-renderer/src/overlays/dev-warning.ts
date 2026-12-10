import { hostConsole } from "../host-console";

function isDevelopment(): boolean {
  const env = (globalThis as { process?: { env?: { NODE_ENV?: string } } }).process?.env;
  if (env?.NODE_ENV !== undefined) return env.NODE_ENV !== "production";
  // Written literally: Vite only injects import.meta.env where the source contains exactly this.
  return import.meta.env?.DEV === true;
}

/** A warning in development builds only. The caller makes sure it is sent once. */
export function warnInDevelopment(message: string): void {
  if (isDevelopment()) hostConsole.warn(`[game-renderer] ${message}`);
}
