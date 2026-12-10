import { SESSION_COOKIE_NAME } from "@kc/shared";
import { parseCookie, stringifySetCookie, type SetCookie } from "cookie";
import type { Response } from "express";
import type { AppConfig } from "../config/env";
import { LIMITS } from "../config/limits";

/** The session cookie's lifetime in seconds (14 days, as the session's). */
const SESSION_MAX_AGE_SECONDS = LIMITS.sessionTtlMs / 1000;

/** The `kc_session` value of a `Cookie` header, or undefined when there is none. */
export function readSessionToken(cookieHeader: string | undefined): string | undefined {
  if (cookieHeader === undefined) return undefined;
  const value = parseCookie(cookieHeader)[SESSION_COOKIE_NAME];
  return typeof value === "string" ? value : undefined;
}

function sessionCookie(value: string, maxAge: number, config: AppConfig): string {
  const cookie: SetCookie = {
    name: SESSION_COOKIE_NAME,
    value,
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge,
    secure: config.cookieSecure,
  };
  return stringifySetCookie(cookie);
}

/** Sets the session cookie: HttpOnly, SameSite=Lax, Path=/, 14 days, Secure from the config. */
export function setSessionCookie(res: Response, token: string, config: AppConfig): void {
  res.append("Set-Cookie", sessionCookie(token, SESSION_MAX_AGE_SECONDS, config));
}

/** Tells the browser to drop the session cookie: an empty value, the same attributes, Max-Age=0. */
export function clearSessionCookie(res: Response, config: AppConfig): void {
  res.append("Set-Cookie", sessionCookie("", 0, config));
}
