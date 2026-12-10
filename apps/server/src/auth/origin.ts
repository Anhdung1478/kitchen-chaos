import type { RequestHandler } from "express";
import type { AppConfig } from "../config/env";
import { ApiError } from "../http/errors";

export interface OriginCheckInput {
  /** The `Origin` header. */
  origin: string | undefined;
  /** The `Host` header. */
  host: string | undefined;
  /** The `X-Forwarded-Host` header (only read when `trustProxyHops` is above 0). */
  forwardedHost: string | undefined;
  trustProxyHops: number;
  /** Extra allowed origins, from `EXTRA_ORIGINS`. */
  extraOrigins: readonly string[];
}

const DEFAULT_PORTS: Readonly<Record<string, string>> = { "http:": "80", "https:": "443" };

// A host (domain name or IPv4) or a bracketed IPv6 address, then an optional :port. No path,
// userinfo, spaces or anything else that could make two different strings mean the same host.
const AUTHORITY = /^([a-z0-9._-]+|\[[0-9a-f:.]+\])(?::([0-9]{1,5}))?$/i;

function parseHttpUrl(text: string): URL | undefined {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return undefined;
  }
  return url.protocol === "http:" || url.protocol === "https:" ? url : undefined;
}

/** Host name plus a port with the scheme's default elided, or undefined for a malformed authority. */
function hostAndPort(
  hostname: string,
  port: string | undefined,
  protocol: string,
): string | undefined {
  let normalisedPort = "";
  if (port !== undefined && port !== "") {
    const number = Number(port);
    if (number < 1 || number > 65535) return undefined;
    normalisedPort = String(number);
  }
  if (normalisedPort === DEFAULT_PORTS[protocol]) normalisedPort = "";
  return `${hostname.toLowerCase()}:${normalisedPort}`;
}

function normaliseOrigin(text: string): string | undefined {
  const url = parseHttpUrl(text);
  return url?.origin;
}

/**
 * The same-origin rule of architecture.md §4. The `Origin` must be a real http(s) origin whose host
 * and port equal the host the request arrived on (the first `X-Forwarded-Host` value when proxies are
 * trusted), or be one of `extraOrigins`. A missing Origin and the literal `null` never pass.
 */
export function isAllowedOrigin(input: OriginCheckInput): boolean {
  const { origin } = input;
  if (origin === undefined || origin === "" || origin === "null") return false;
  const url = parseHttpUrl(origin);
  if (url === undefined) return false;
  // A real Origin header is scheme, host and port only.
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") return false;
  if (url.username !== "" || url.password !== "") return false;

  if (input.extraOrigins.some((extra) => normaliseOrigin(extra) === url.origin)) return true;

  let expectedHost = input.host;
  if (input.trustProxyHops > 0 && input.forwardedHost !== undefined) {
    const first = input.forwardedHost.split(",")[0]?.trim() ?? "";
    if (first !== "") expectedHost = first;
  }
  if (expectedHost === undefined) return false;
  const match = AUTHORITY.exec(expectedHost);
  if (match === null) return false;

  const expected = hostAndPort(match[1] ?? "", match[2], url.protocol);
  const actual = hostAndPort(url.hostname, url.port, url.protocol);
  return expected !== undefined && expected === actual;
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Refuses, with 403 `forbidden_origin`, every request that is not GET, HEAD or OPTIONS unless its
 * Origin passes `isAllowedOrigin`. Mount it before the body parser.
 */
export function createSameOriginMiddleware(config: AppConfig): RequestHandler {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }
    const allowed = isAllowedOrigin({
      origin: req.get("origin"),
      host: req.get("host"),
      forwardedHost: req.get("x-forwarded-host"),
      trustProxyHops: config.trustProxyHops,
      extraOrigins: config.extraOrigins,
    });
    next(allowed ? undefined : new ApiError(403, "forbidden_origin"));
  };
}
