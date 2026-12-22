import type { ErrorRequestHandler, Request, Response } from "express";
import {
  issuesToFieldErrors,
  type API_ERROR_CODES,
  type ApiError as ApiErrorBody,
  type FieldErrorCode,
} from "@kc/shared";
import type { z } from "zod";
import type { Logger } from "../util/logger";

/** One list of codes, owned by `@kc/shared`. */
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];
export type ApiFieldCode = FieldErrorCode | "username_taken" | "email_taken";

const MESSAGES: Record<ApiErrorCode, string> = {
  validation: "Check the highlighted fields.",
  username_taken: "That username is already taken.",
  email_taken: "That email is already registered.",
  invalid_credentials: "Wrong username, email or password.",
  too_many_attempts: "Too many attempts. Try again later.",
  invalid_reset_code: "That code is wrong or no longer valid.",
  email_not_found: "No account uses this email.",
  mail_unavailable: "This server cannot send mail.",
  mail_busy: "Mail cannot be sent right now. Try again later.",
  unauthorized: "Sign in to continue.",
  forbidden_origin: "Request origin is not allowed.",
  payload_too_large: "Request body is too large.",
  not_found: "Not found.",
  internal_error: "Internal error",
};

/** An error the API answers with its own status and the shared `{ error: { code, message } }` body. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly fields: Record<string, ApiFieldCode> | undefined;
  readonly retryAfterMs: number | undefined;

  constructor(
    status: number,
    code: ApiErrorCode,
    message?: string,
    fields?: Record<string, ApiFieldCode>,
    retryAfterMs?: number,
  ) {
    super(message ?? MESSAGES[code]);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.retryAfterMs = retryAfterMs;
  }
}

/** Whether a text, or any text in a list or object, holds a control character (NUL, tab, ...). */
function hasControlCharacter(value: unknown): boolean {
  if (typeof value === "string") return /\p{Cc}/u.test(value);
  if (typeof value !== "object" || value === null) return false;
  return Object.values(value).some(hasControlCharacter);
}

/**
 * Parses `value` with `schema`; a failure becomes a 400 `validation` ApiError with field codes. No
 * text the schema returns may hold a control character: PostgreSQL cannot store NUL, and none
 * belongs in a name or an address. The fields named in `anyText` are left to the caller.
 */
export function parseOrThrow<T extends object>(
  schema: z.ZodType<T>,
  value: unknown,
  { anyText = [] }: { anyText?: readonly (keyof T & string)[] } = {},
): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, "validation", undefined, issuesToFieldErrors(result.error.issues));
  }
  const allowed: ReadonlySet<string> = new Set(anyText);
  const fields = Object.entries(result.data)
    .filter(([name, field]) => !allowed.has(name) && hasControlCharacter(field))
    .map(([name]): [string, ApiFieldCode] => [name, "invalid_chars"]);
  if (fields.length > 0) {
    throw new ApiError(400, "validation", undefined, Object.fromEntries(fields));
  }
  return result.data;
}

function body(error: ApiError): ApiErrorBody {
  return {
    error: {
      code: error.code,
      message: error.message,
      ...(error.fields === undefined ? {} : { fields: error.fields }),
    },
  };
}

function send(res: Response, error: ApiError): void {
  if (error.retryAfterMs !== undefined) {
    // Whole seconds, rounded up, and never below 1: zero would invite an immediate retry.
    const seconds = Number.isFinite(error.retryAfterMs) ? Math.ceil(error.retryAfterMs / 1000) : 1;
    res.set("Retry-After", String(Math.max(1, seconds)));
  }
  res.status(error.status).json(body(error));
}

/** Answers any unmatched `/api` request with 404 `not_found`. */
export function notFound(_req: Request, res: Response): void {
  send(res, new ApiError(404, "not_found"));
}

interface BodyParserFailure {
  type: string | undefined;
  status: number | undefined;
}

/**
 * body-parser and raw-body errors: a string `type` such as "entity.too.large", or the http-errors
 * shape `{ status, expose: true }` (a corrupt gzip body has a status but no type).
 */
function asBodyParserFailure(error: unknown): BodyParserFailure | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const { type, status, expose } = error as { type?: unknown; status?: unknown; expose?: unknown };
  if (typeof type !== "string" && expose !== true) return undefined;
  return {
    type: typeof type === "string" ? type : undefined,
    // Only a real HTTP error status: anything else would make `res.status` throw.
    status:
      typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 599
        ? status
        : undefined,
  };
}

/** The last middleware: turns every thrown error into the shared error body. */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  return (error: unknown, req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    if (error instanceof ApiError) {
      send(res, error);
      return;
    }
    const failure = asBodyParserFailure(error);
    if (failure?.type === "entity.too.large") {
      send(res, new ApiError(413, "payload_too_large"));
      return;
    }
    if (failure?.type === "entity.parse.failed") {
      send(res, new ApiError(400, "validation"));
      return;
    }
    // Any other client-side body problem (unsupported charset or encoding, aborted request, ...).
    if (failure?.status !== undefined && failure.status >= 400 && failure.status < 500) {
      send(res, new ApiError(failure.status, "validation"));
      return;
    }
    // Method and path only: never the body, headers or query string.
    logger.error("unhandled request error", { method: req.method, path: req.path, err: error });
    send(res, new ApiError(500, "internal_error"));
  };
}
