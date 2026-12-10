export interface Logger {
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
}

type Level = "info" | "warn" | "error";

export interface ConsoleLoggerOptions {
  /** Include `Error.stack` in logged errors (leave it out in production). */
  includeStack: boolean;
  /** Where finished lines go. Defaults to console.log / warn / error. */
  sink?: (level: Level, line: string) => void;
}

function consoleSink(level: Level, line: string): void {
  if (level === "info") console.log(line);
  else if (level === "warn") console.warn(line);
  else console.error(line);
}

/** A JSON.stringify replacer that never throws: Errors, BigInts and circular references. */
function makeReplacer(includeStack: boolean): (key: string, value: unknown) => unknown {
  const seen = new WeakSet<object>();
  return (_key, value) => {
    if (typeof value === "bigint") return value.toString();
    if (typeof value !== "object" || value === null) return value;
    if (seen.has(value)) return "[Circular]";
    seen.add(value);
    if (value instanceof Error) {
      return {
        name: value.name,
        message: value.message,
        ...(includeStack && value.stack !== undefined ? { stack: value.stack } : {}),
      };
    }
    return value;
  };
}

export function createConsoleLogger(options: ConsoleLoggerOptions): Logger {
  const sink = options.sink ?? consoleSink;
  const write = (level: Level, msg: string, fields?: Record<string, unknown>): void => {
    let line: string;
    try {
      // The real level and msg come last so a caller's fields cannot overwrite them.
      line = JSON.stringify({ ...fields, level, msg }, makeReplacer(options.includeStack));
    } catch {
      line = JSON.stringify({ level, msg, logError: "fields could not be serialised" });
    }
    sink(level, line);
  };
  return {
    info: (msg, fields) => write("info", msg, fields),
    warn: (msg, fields) => write("warn", msg, fields),
    error: (msg, fields) => write("error", msg, fields),
  };
}

/** Console logger without stack traces: the safe default. */
export const consoleLogger: Logger = createConsoleLogger({ includeStack: false });

export const silentLogger: Logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};
