import { useEffect, useRef, useState, type FormEvent } from "react";
import { checkEmail, EMAIL_MAX_LENGTH } from "@kc/shared";
import { fieldErrorMessage } from "../../i18n/labels";
import type { T } from "../../i18n/types";
import { useT } from "../../i18n/useT";
import { api } from "../../net/api";
import { Button, Icon, TextField } from "../../ui";
import styles from "./AuthLayout.module.css";
import { apiMessages, useFocusFirstInvalid, type Message } from "./formErrors";

/** Step 1 of the password reset: the address to mail a code to. */
export function EmailStep({
  email,
  onChange,
  onSent,
  focusOnMount,
}: {
  email: string;
  onChange(email: string): void;
  /** The server accepted the request for this address. */
  onSent(email: string): void;
  focusOnMount: boolean;
}) {
  const t = useT();
  const [error, setError] = useState<Message | undefined>(undefined);
  const [formError, setFormError] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  // An answer counts only while this number is the one its request was sent with.
  const run = useRef(0);
  const { formRef, focusFirstInvalid } = useFocusFirstInvalid();

  useEffect(() => {
    const current = run;
    return () => {
      current.current += 1;
    };
  }, []);

  useEffect(() => {
    if (focusOnMount) formRef.current?.querySelector("input")?.focus();
  }, [focusOnMount, formRef]);

  const change = (value: string) => {
    run.current += 1;
    inFlight.current = false;
    setBusy(false);
    setError(undefined);
    setFormError(null);
    onChange(value);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (inFlight.current) return;
    const invalid = checkEmail(email);
    setFormError(null);
    // A message is a function, which the setters would otherwise call as an updater.
    setError(() =>
      invalid === null ? undefined : (t: T) => fieldErrorMessage(t, invalid, "email"),
    );
    if (invalid !== null) {
      focusFirstInvalid();
      return;
    }

    inFlight.current = true;
    setBusy(true);
    const sentAt = run.current;
    const address = email.trim();
    const result = await api.requestPasswordReset({ email: address, language: t.lang });
    if (run.current !== sentAt) return;
    inFlight.current = false;
    setBusy(false);
    if (result.ok) {
      onSent(address);
      return;
    }
    const mapped = apiMessages(t, result, ["email"]);
    setError(() => mapped.fields.email);
    setFormError(() => mapped.form);
    focusFirstInvalid();
  };

  return (
    <form ref={formRef} className={styles.form} onSubmit={(e) => void submit(e)} noValidate>
      <TextField
        className={styles.field}
        label={t("auth.register.email")}
        value={email}
        onChange={change}
        error={error?.(t)}
        autoComplete="email"
        inputMode="email"
        spellCheck={false}
        maxLength={EMAIL_MAX_LENGTH}
        inputTestId="forgot-email"
        errorTestId="forgot-email-error"
      />
      {formError ? (
        <p
          className={styles.formError}
          role="alert"
          tabIndex={-1}
          data-form-error=""
          data-testid="forgot-error"
        >
          <Icon name="cross" size={16} />
          <span>{formError(t)}</span>
        </p>
      ) : null}
      <Button
        className={styles.action}
        type="submit"
        size="lg"
        block
        loading={busy}
        data-testid="forgot-submit"
      >
        {t("auth.forgot.submit")}
      </Button>
    </form>
  );
}
