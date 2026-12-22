import { useEffect, useRef, useState, type RefObject } from "react";
import { errorMessage, fieldErrorMessage } from "../../i18n/labels";
import type { T } from "../../i18n/types";

export type FormErrors<F extends string> = {
  form: string | null;
  fields: Partial<Record<F, string>>;
};

type LabelledField = Parameters<typeof fieldErrorMessage>[2];
const LABELLED_FIELDS: readonly string[] = ["username", "email", "password", "displayName"];

/**
 * Turns a failed request into texts: `username_taken`, `email_taken` and `email_not_found` belong to their field,
 * `validation` puts each server code on its field, everything else is a form-level error.
 */
export function mapApiError<F extends string>(
  t: T,
  r: { code: string; fields: Readonly<Record<string, string>> },
  fields: readonly F[],
): FormErrors<F> {
  const has = (name: string): name is F => (fields as readonly string[]).includes(name);
  const found: Record<string, string> = {};
  let form: string | null = null;

  if (r.code === "username_taken" && has("username")) {
    found.username = errorMessage(t, r.code);
  } else if ((r.code === "email_taken" || r.code === "email_not_found") && has("email")) {
    found.email = errorMessage(t, r.code);
  } else if (r.code === "validation") {
    form = errorMessage(t, r.code);
    for (const [name, code] of Object.entries(r.fields)) {
      if (!has(name)) continue;
      found[name] = LABELLED_FIELDS.includes(name)
        ? fieldErrorMessage(t, code, name as LabelledField)
        : t("error.unknown");
    }
  } else {
    form = errorMessage(t, r.code);
  }
  return { form, fields: found as Partial<Record<F, string>> };
}

/** The form-level text of a failure, with the wait time of a 429 added. */
export function formErrorText(
  t: T,
  form: string | null,
  retryAfterSeconds: number | undefined,
): string | null {
  if (form === null) return null;
  return retryAfterSeconds === undefined ? form : `${form} ${waitText(t, retryAfterSeconds)}`;
}

/** An error as it is stored: translated when it is shown, so that it follows the language. */
export type Message = (t: T) => string;

/** `mapApiError` and `formErrorText` for a failed request, as messages. */
export function apiMessages<F extends string>(
  t: T,
  r: { code: string; fields: Readonly<Record<string, string>>; retryAfterSeconds?: number },
  fields: readonly F[],
): { form: Message | null; fields: Partial<Record<F, Message>> } {
  const now = mapApiError(t, r, fields);
  const found: Partial<Record<F, Message>> = {};
  for (const name of fields) {
    if (now.fields[name] === undefined) continue;
    found[name] = (later) => mapApiError(later, r, fields).fields[name] ?? "";
  }
  const form: Message | null =
    now.form === null
      ? null
      : (later) =>
          formErrorText(later, mapApiError(later, r, fields).form, r.retryAfterSeconds) ?? "";
  return { form, fields: found };
}

/** "Try again in …": seconds, then minutes, then hours, rounded up so it is never too early. */
function waitText(t: T, seconds: number): string {
  if (seconds < 60) return t("error.retryAfter", { n: seconds });
  const minutes = Math.ceil(seconds / 60);
  return minutes < 60
    ? t.plural("error.retryAfterMinutes", minutes)
    : t.plural("error.retryAfterHours", Math.ceil(seconds / 3600));
}

/** `focusFirstInvalid()` moves focus to the first invalid field (else the form error) once errors are rendered. */
export function useFocusFirstInvalid(): {
  formRef: RefObject<HTMLFormElement | null>;
  focusFirstInvalid(): void;
} {
  const formRef = useRef<HTMLFormElement | null>(null);
  const [request, setRequest] = useState(0);
  useEffect(() => {
    if (request === 0) return;
    const form = formRef.current;
    const target =
      form?.querySelector<HTMLElement>('[aria-invalid="true"]') ??
      form?.querySelector<HTMLElement>("[data-form-error]");
    target?.focus();
  }, [request]);
  return { formRef, focusFirstInvalid: () => setRequest((n) => n + 1) };
}
