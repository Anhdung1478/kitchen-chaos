import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { checkPassword, checkResetCode, PASSWORD_MAX_LENGTH } from "@kc/shared";
import { PATHS, withNext } from "../../app/paths";
import { errorMessage, fieldErrorMessage } from "../../i18n/labels";
import { useT } from "../../i18n/useT";
import { api, type ApiResult } from "../../net/api";
import { useToasts } from "../../state/toasts";
import { Button, Icon, TextField } from "../../ui";
import styles from "./AuthLayout.module.css";
import { formErrorText, mapApiError, useFocusFirstInvalid } from "./formErrors";
import { useCountdown } from "./useCountdown";

const RESEND_SECONDS = 60;
/** Spaces and every kind of dash or minus: what a code copied from a mail may carry. */
const SEPARATORS = /[\s\p{Dash}\u2212]/gu;

type Errors = { code?: string; password?: string };
type Failure = Extract<ApiResult<unknown>, { ok: false }>;

/**
 * Step 2 of the password reset: the mailed code and the new password. Both live only in this
 * component's state: never in a store, the URL or storage.
 */
export function ResetStep({
  email,
  next,
  onResent,
  onChangeEmail,
}: {
  email: string;
  /** Where the player wanted to go before logging in. */
  next: string;
  onResent(): void;
  onChangeEmail(): void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "resend" | null>(null);
  const inFlight = useRef(false);
  // Grows when the step goes away, so a late answer is dropped.
  const run = useRef(0);
  const { left, restart } = useCountdown(RESEND_SECONDS);
  const { formRef, focusFirstInvalid } = useFocusFirstInvalid();

  const focusCode = () =>
    formRef.current?.querySelector<HTMLElement>('[data-testid="reset-code"]')?.focus();

  useEffect(() => {
    const current = run;
    focusCode();
    return () => {
      current.current += 1;
    };
    // Once, on mount.
  }, []);

  const codeError = (value: string): string | undefined => {
    const invalid = checkResetCode(value);
    if (invalid === null) return undefined;
    return invalid === "required"
      ? fieldErrorMessage(t, invalid, "password")
      : t("auth.reset.codeFormat");
  };

  // The username is unknown here: only the server can answer `same_as_username`.
  const passwordError = (value: string): string | undefined => {
    const invalid = checkPassword(value, "");
    return invalid === null ? undefined : fieldErrorMessage(t, invalid, "password");
  };

  const changeCode = (value: string) => {
    const cleaned = value.replace(SEPARATORS, "");
    setCode(cleaned);
    setErrors((e) => (e.code === undefined ? e : { ...e, code: codeError(cleaned) }));
  };

  const changePassword = (value: string) => {
    setPassword(value);
    setErrors((e) => (e.password === undefined ? e : { ...e, password: passwordError(value) }));
  };

  const showFailure = (failure: Failure) => {
    const { code: codeField, newPassword, ...rest } = failure.fields;
    const mapped = mapApiError(
      t,
      {
        code: failure.code,
        fields: newPassword === undefined ? rest : { ...rest, password: newPassword },
      },
      ["password"],
    );
    const wrongCode = failure.code === "invalid_reset_code";
    setErrors({
      code: wrongCode
        ? errorMessage(t, failure.code)
        : codeField === undefined
          ? undefined
          : t("auth.reset.codeFormat"),
      password: mapped.fields.password,
    });
    setFormError(wrongCode ? null : formErrorText(t, mapped.form, failure.retryAfterSeconds));
    focusFirstInvalid();
  };

  /** One request at a time. `gone`: the step went away before the answer. */
  async function send<R>(
    kind: "save" | "resend",
    request: () => Promise<R>,
  ): Promise<{ result: R; gone: boolean }> {
    inFlight.current = true;
    setBusy(kind);
    setFormError(null);
    const sentAt = run.current;
    const result = await request();
    const gone = run.current !== sentAt;
    if (!gone) {
      inFlight.current = false;
      setBusy(null);
    }
    return { result, gone };
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (inFlight.current) return;
    const found: Errors = { code: codeError(code), password: passwordError(password) };
    setFormError(null);
    setErrors(found);
    if (found.code !== undefined || found.password !== undefined) {
      focusFirstInvalid();
      return;
    }
    const { result, gone } = await send("save", () =>
      api.confirmPasswordReset({ email, code, newPassword: password }),
    );
    if (!result.ok) {
      if (!gone) showFailure(result);
      return;
    }
    // The password did change: say so even to a player who has moved on, but leave them there.
    useToasts.getState().push("success", t("auth.reset.done"));
    if (gone) return;
    void navigate(withNext(PATHS.login, next), { replace: true });
  };

  const resend = async () => {
    if (inFlight.current || left > 0) return;
    const { result, gone } = await send("resend", () =>
      api.requestPasswordReset({ email, language: t.lang }),
    );
    if (gone) return;
    if (!result.ok) {
      // The fields were not sent: their errors stay as they are.
      const form = errorMessage(t, result.code);
      setFormError(formErrorText(t, form, result.retryAfterSeconds));
      return;
    }
    // The new code replaces the old one.
    setCode("");
    setErrors((e) => ({ password: e.password }));
    restart();
    onResent();
    focusCode();
  };

  return (
    <form ref={formRef} className={styles.form} onSubmit={(e) => void submit(e)} noValidate>
      <p className={styles.address} data-testid="reset-email">
        {t("auth.reset.email", { email })}
      </p>
      {/* For password managers, which save the new password under it. */}
      <input
        className="kc-visually-hidden"
        type="text"
        name="username"
        autoComplete="username"
        value={email}
        readOnly
        tabIndex={-1}
        aria-hidden="true"
        data-testid="reset-username"
      />
      <TextField
        label={t("auth.reset.code")}
        value={code}
        onChange={changeCode}
        error={errors.code}
        autoComplete="one-time-code"
        inputMode="numeric"
        spellCheck={false}
        inputTestId="reset-code"
        errorTestId="reset-code-error"
      />
      <TextField
        label={t("auth.reset.password")}
        hint={t("auth.register.passwordHint")}
        kind="password"
        value={password}
        onChange={changePassword}
        error={errors.password}
        autoComplete="new-password"
        maxLength={PASSWORD_MAX_LENGTH}
        revealLabels={{ show: t("auth.showPassword"), hide: t("auth.hidePassword") }}
        inputTestId="reset-password"
        errorTestId="reset-password-error"
        revealTestId="reset-password-reveal"
      />
      {formError ? (
        <p
          className={styles.formError}
          role="alert"
          tabIndex={-1}
          data-form-error=""
          data-testid="reset-error"
        >
          <Icon name="cross" size={16} />
          <span>{formError}</span>
        </p>
      ) : null}
      <Button
        type="submit"
        size="lg"
        block
        loading={busy === "save"}
        disabled={busy === "resend"}
        data-testid="reset-submit"
      >
        {t("auth.reset.submit")}
      </Button>
      <div className={styles.actions}>
        <Button
          variant="ghost"
          size="sm"
          loading={busy === "resend"}
          disabled={left > 0 || busy === "save"}
          onClick={() => void resend()}
          data-testid="reset-resend"
        >
          {left > 0 ? t("auth.reset.resendIn", { n: left }) : t("auth.reset.resend")}
        </Button>
        <Button variant="ghost" size="sm" onClick={onChangeEmail} data-testid="reset-change-email">
          {t("auth.reset.changeEmail")}
        </Button>
      </div>
    </form>
  );
}
