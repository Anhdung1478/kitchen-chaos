export interface HostConsole {
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
  log(...args: unknown[]): void;
}

/** The host's console. This package's TypeScript config has no DOM or Node typings, so it is reached through globalThis. */
export const hostConsole: HostConsole = (globalThis as unknown as { console: HostConsole }).console;
