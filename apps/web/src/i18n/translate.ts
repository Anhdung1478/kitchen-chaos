import { en } from "./en";
import type { Lang, Messages, Params, T } from "./types";
import { vi } from "./vi";

export const CATALOGUES: Readonly<Record<Lang, Messages>> = { en, vi };

function lookup(messages: unknown, key: string): string | undefined {
  let node: unknown = messages;
  for (const part of key.split(".")) {
    if (typeof node !== "object" || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string" ? node : undefined;
}

export function formatNumber(n: number, lang: Lang): string {
  return new Intl.NumberFormat(lang).format(n);
}

/** "10 Dec 2026, 21:30" in English, "10/12/2026 21:30" in Vietnamese (local time). */
export function formatDate(iso: string, lang: Lang): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const parts = new Intl.DateTimeFormat(lang, {
    day: lang === "en" ? "numeric" : "2-digit",
    month: lang === "en" ? "short" : "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const part = (type: string): string => parts.find((p) => p.type === type)?.value ?? "";
  const time = `${part("hour")}:${part("minute")}`;
  return lang === "en"
    ? `${part("day")} ${part("month")} ${part("year")}, ${time}`
    : `${part("day")}/${part("month")}/${part("year")} ${time}`;
}

/** Seconds as "m:ss". */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const s = total % 60;
  return `${Math.floor(total / 60)}:${s < 10 ? "0" : ""}${s}`;
}

function fill(text: string, params: Params | undefined, lang: Lang): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = params[name];
    if (value === undefined) return whole;
    return typeof value === "number" ? formatNumber(value, lang) : value;
  });
}

/** Builds a translator over any catalogue (tests pass fixtures). */
export function createTFrom(messages: Messages, lang: Lang): T {
  const t = ((key, params) => fill(lookup(messages, key) ?? key, params, lang)) as T;
  t.has = (key): key is Parameters<T>[0] => lookup(messages, key) !== undefined;
  t.plural = (base, count, params) => {
    const form = lang === "en" && count === 1 ? "one" : "other";
    const text = lookup(messages, `${base}.${form}`) ?? `${base}.${form}`;
    return fill(text, { count, ...params }, lang);
  };
  t.lang = lang;
  return t;
}

const cache = new Map<Lang, T>();

export function createT(lang: Lang): T {
  let t = cache.get(lang);
  if (!t) {
    t = createTFrom(CATALOGUES[lang], lang);
    cache.set(lang, t);
  }
  return t;
}
