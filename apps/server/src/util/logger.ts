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

/**
 * A JSON.stringify replacer that never throws: Errors, BigInts and circular references. Only a real
 * cycle (a value inside itself) becomes "[Circular]"; an object referenced twice is logged twice.
 */
function makeReplacer(
  includeStack: boolean,
): (this: unknown, key: string, value: unknown) => unknown {
  // The objects from the root down to the one being serialised.
  const ancestors: object[] = [];
  // The plain object that stands in for each serialised Error, mapped to that Error.
  const replaced = new WeakMap<object, Error>();
  return function (this: unknown, _key, value) {
    if (typeof value === "bigint") return value.toString();
    if (typeof value !== "object" || value === null) return value;
    // `this` is the object holding this value: leave the finished branches behind it.
    while (ancestors.length > 0 && ancestors[ancestors.length - 1] !== this) ancestors.pop();
    if (ancestors.some((a) => a === value || replaced.get(a) === value)) return "[Circular]";
    if (value instanceof Error) {
      const replacement = {
        name: value.name,
        message: value.message,
        ...(includeStack && value.stack !== undefined ? { stack: value.stack } : {}),
      };
      // Its fields are serialised next, with `this` set to the replacement: it is their ancestor.
      replaced.set(replacement, value);
      ancestors.push(replacement);
      return replacement;
    }
    ancestors.push(value);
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
