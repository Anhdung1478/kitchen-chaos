import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(0).max(65535).default(122),
  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, "DATABASE_URL must be a postgresql:// connection URL"),
});

/** The server's validated configuration. */
export type Env = z.infer<typeof EnvSchema>;

/**
 * Validates environment variables. Throws one error listing every problem.
 * Pass `process.env` in production code and a plain object in tests.
 */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment: ${problems}`);
  }
  return result.data;
}

/** What the rest of the server reads. Built once by `loadConfig`; nothing else touches `process.env`. */
export interface AppConfig {
  nodeEnv: "development" | "test" | "production";
  port: number;
  databaseUrl: string;
  /** Number of reverse proxies in front of the server (`trust proxy` hop count). */
  trustProxyHops: number;
  /** Extra allowed browser origins, normalised with `new URL(x).origin`. */
  extraOrigins: readonly string[];
  cookieSecure: boolean;
}

/**
 * TRUST_PROXY is a hop count, not `true`: `trust proxy = true` would let any client pick
 * `req.ip` with `X-Forwarded-For` and dodge the per-IP limits.
 */
function parseTrustProxy(value: string | undefined): number {
  if (value === undefined || value === "" || value === "0" || value === "false") return 0;
  if (value === "true") return 1;
  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    if (hops >= 1 && hops <= 10) return hops;
  }
  throw new Error(
    `Invalid environment: TRUST_PROXY: expected "true", "false" or a hop count from 1 to 10, got "${value}"`,
  );
}

function parseExtraOrigins(value: string | undefined): string[] {
  if (value === undefined || value.trim() === "") return [];
  return value.split(",").map((entry) => {
    const text = entry.trim();
    let url: URL;
    try {
      url = new URL(text);
    } catch {
      throw new Error(`Invalid environment: EXTRA_ORIGINS: "${text}" is not a URL`);
    }
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.pathname !== "/") {
      throw new Error(
        `Invalid environment: EXTRA_ORIGINS: "${text}" must be an http(s) origin without a path`,
      );
    }
    if (url.search !== "" || url.hash !== "") {
      throw new Error(`Invalid environment: EXTRA_ORIGINS: "${text}" must be an origin only`);
    }
    return url.origin;
  });
}

/** Validates environment variables and returns the server's configuration. Throws on any problem. */
export function loadConfig(source: Record<string, string | undefined>): AppConfig {
  const env = parseEnv(source);
  return {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    databaseUrl: env.DATABASE_URL,
    trustProxyHops: parseTrustProxy(source.TRUST_PROXY),
    extraOrigins: parseExtraOrigins(source.EXTRA_ORIGINS),
    cookieSecure: env.NODE_ENV === "production",
  };
}
