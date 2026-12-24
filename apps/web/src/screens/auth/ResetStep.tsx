import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useNavigate } from "react-router";
import { checkPassword, checkResetCode, PASSWORD_MAX_LENGTH } from "@kc/shared";
import { PATHS, withNext } from "../../app/paths";
import { errorMessage, fieldErrorMessage } from "../../i18n/labels";
import type { T } from "../../i18n/types";
import { useT } from "../../i18n/useT";
import { api, type ApiResult } from "../../net/api";
import { useToasts } from "../../state/toasts";
import { Button, Icon, TextField } from "../../ui";
import { cx } from "../../ui/cx";
import styles from "./AuthLayout.module.css";
import { apiMessages, useFocusFirstInvalid, type Message } from "./formErrors";
import { useCountdown } from "./useCountdown";

const RESEND_SECONDS = 60;
/** How long after the code is accepted an Enter still counts as part of the press that sent it. */
const DOUBLE_PRESS_MS = 600;
/** Spaces and every kind of dash or minus: what a code copied from a mail may carry. */
const SEPARATORS = /[\s\p{Dash}\u2212]/gu;

type Errors = { code?: Message; password?: Message };
type Failure = Extract<ApiResult<unknown>, { ok: false }>;

/**
 * Step 2 of the password reset, in one growing form: first the mailed code alone, then, once the
 * server has accepted it, the new password below. Code, token and password live only in this
 * component's state: never in a store, the URL or storage.
 */
export function ResetStep({
  email,
  next,
  toLogin,
  onResent,
  onExpired,
  onChangeEmail,
}: {
  email: string;
  /** Where the player wanted to go before logging in. */
  next: string;
  /** The way back: under the form, or in its last row once that has room. */
  toLogin: ReactNode;
  onResent(): void;
  /** The accepted code has run out: a new one is needed. */
  onExpired(): void;
  onChangeEmail(): void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  // What the right code was exchanged for; null while the code is being asked for.
  const [token, setToken] = useState<string | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<Message | null>(null);
  const [busy, setBusy] = useState<"verify" | "save" | "resend" | null>(null);
  const inFlight = useRef(false);
  // Grows when the step goes away, so a late answer is dropped.
  const run = useRef(0);
  const acceptedAt = useRef(0);
  const { left, restart, finish } = useCountdown(RESEND_SECONDS);
  const { formRef, focusFirstInvalid } = useFocusFirstInvalid();

  /** Focuses a field; the page scrolls only if the field is out of view. */
  const focusField = (testId: "reset-code" | "reset-password") => {
    const field = formRef.current?.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
    field?.focus({ preventScroll: true });
    field?.scrollIntoView?.({ block: "nearest" });
  };

  // On mount, when the code is accepted and when the token turns out to be spent.
  useEffect(() => {
    focusField(token === null ? "reset-code" : "reset-password");
  }, [token]);

  useEffect(() => {
    const current = run;
    return () => {
      current.current += 1;
    };
  }, []);

  const codeError = (value: string): Message | undefined => {
    const invalid = checkResetCode(value);
    if (invalid === null) return undefined;
    return invalid === "required"
      ? (t) => fieldErrorMessage(t, invalid, "password")
      : (t) => t("auth.reset.codeFormat");
  };

  // The username is unknown here: only the server can answer `same_as_username`.
  const passwordError = (value: string): Message | undefined => {
    const invalid = checkPassword(value, "");
    return invalid === null ? undefined : (t) => fieldErrorMessage(t, invalid, "password");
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
    const mapped = apiMessages(
      t,
      {
        code: failure.code,
        fields: newPassword === undefined ? rest : { ...rest, password: newPassword },
        retryAfterSeconds: failure.retryAfterSeconds,
      },
      ["password"],
    );
    const wrongCode = failure.code === "invalid_reset_code";
    setErrors({
      code: wrongCode
        ? (t) => errorMessage(t, failure.code)
        : codeField === undefined
          ? undefined
          : (t) => t("auth.reset.codeFormat"),
      password: mapped.fields.password,
    });
    // A message is a function, which the setter would otherwise call as an updater.
    setFormError(() => (wrongCode ? null : mapped.form));
    focusFirstInvalid();
  };

  /** One request at a time. `gone`: the step went away before the answer. */
  async function send<R>(
    kind: "verify" | "save" | "resend",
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

  const verify = async () => {
    const found: Errors = { code: codeError(code) };
    setFormError(null);
    setErrors(found);
    if (found.code !== undefined) {
      focusFirstInvalid();
      return;
    }
    const sentCode = code;
    const { result, gone } = await send("verify", () =>
      api.verifyPasswordReset({ email, code: sentCode }),
    );
    if (gone) return;
    if (!result.ok) {
      showFailure(result);
      return;
    }
    // The field locks on the code that was accepted, whatever was typed while it was checked.
    setCode(sentCode);
    setErrors({});
    acceptedAt.current = Date.now();
    setToken(result.data.resetToken);
  };

  const save = async (resetToken: string) => {
    const found: Errors = { password: passwordError(password) };
    setFormError(null);
    setErrors(found);
    if (found.password !== undefined) {
      focusFirstInvalid();
      return;
    }
    const { result, gone } = await send("save", () =>
      api.confirmPasswordReset({ resetToken, newPassword: password }),
    );
    if (result.ok) {
      // The password did change: say so even to a player who has moved on, but leave them there.
      useToasts.getState().push("success", t("auth.reset.done"));
      if (!gone) void navigate(withNext(PATHS.login, next), { replace: true });
      return;
    }
    if (gone) return;
    if (result.code !== "invalid_reset_code") {
      showFailure(result);
      return;
    }
    // The token is spent: back to the code, with a new one to be had at once.
    onExpired();
    setToken(null);
    setCode("");
    setPassword("");
    setErrors({});
    setFormError(() => (t: T) => t("auth.reset.expired"));
    finish();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (inFlight.current) return;
    void (token === null ? verify() : save(token));
  };

  // A held key or a double press of the Enter that sent the code must not also submit the empty
  // password field that has just taken the focus. With a password typed, Enter always saves.
  const ignoreStrayEnter = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== "Enter") return;
    const second =
      token !== null && password === "" && Date.now() - acceptedAt.current < DOUBLE_PRESS_MS;
    if (event.repeat || second) event.preventDefault();
  };

  const resend = async () => {
    if (inFlight.current || left > 0) return;
    const { result, gone } = await send("resend", () =>
      api.requestPasswordReset({ email, language: t.lang }),
    );
    if (gone) return;
    if (!result.ok) {
      // The fields were not sent: their errors stay as they are.
      const { code, retryAfterSeconds } = result;
      const { form } = apiMessages(t, { code, fields: {}, retryAfterSeconds }, []);
      setFormError(() => form);
      return;
    }
    // The new code replaces the old one.
    setCode("");
    setErrors((e) => ({ password: e.password }));
    restart();
    onResent();
    focusField("reset-code");
  };

  const formAlert = formError ? (
    <p
      className={styles.formError}
      role="alert"
      tabIndex={-1}
      data-form-error=""
      data-testid="reset-error"
    >
      <Icon name="cross" size={16} />
      <span>{formError(t)}</span>
    </p>
  ) : null;

  return (
    <form
      ref={formRef}
      className={styles.form}
      onSubmit={submit}
      onKeyDown={ignoreStrayEnter}
      noValidate
    >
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
      {/* Always mounted, so the change of the form is announced. */}
      <p className="kc-visually-hidden" role="status" data-testid="reset-announce">
        {token !== null ? t("auth.reset.codeAccepted") : ""}
      </p>
      <TextField
        className={styles.field}
        label={t("auth.reset.code")}
        value={code}
        onChange={changeCode}
        error={errors.code?.(t)}
        accepted={token !== null}
        autoComplete="one-time-code"
        inputMode="numeric"
        spellCheck={false}
        inputTestId="reset-code"
        errorTestId="reset-code-error"
      />
      {token === null ? (
        <>
          {formAlert}
          {/* As tall as a labelled field: the new password takes exactly this place. */}
          <Button
            key="verify"
            type="submit"
            size="lg"
            block
            className={cx(styles.action, styles.send)}
            loading={busy === "verify"}
            disabled={busy === "resend"}
            data-testid="reset-verify"
          >
            {t("auth.reset.verify")}
          </Button>
        </>
      ) : (
        <>
          <TextField
            className={styles.field}
            label={t("auth.reset.password")}
            hint={t("auth.register.passwordHint")}
            kind="password"
            value={password}
            onChange={changePassword}
            error={errors.password?.(t)}
            autoComplete="new-password"
            maxLength={PASSWORD_MAX_LENGTH}
            revealLabels={{ show: t("auth.showPassword"), hide: t("auth.hidePassword") }}
            inputTestId="reset-password"
            errorTestId="reset-password-error"
            revealTestId="reset-password-reveal"
          />
          <div className={styles.grow}>
            <div>
              {formAlert}
              <Button
                key="save"
                type="submit"
                size="lg"
                block
                className={styles.action}
                loading={busy === "save"}
                data-testid="reset-submit"
              >
                {t("auth.reset.submit")}
              </Button>
            </div>
          </div>
        </>
      )}
      <div className={styles.actions}>
        {token === null ? (
          <Button
            variant="ghost"
            size="sm"
            loading={busy === "resend"}
            disabled={left > 0 || busy === "verify"}
            onClick={() => void resend()}
            data-testid="reset-resend"
          >
            {left > 0 ? t("auth.reset.resendIn", { n: left }) : t("auth.reset.resend")}
          </Button>
        ) : (
          toLogin
        )}
        <Button variant="ghost" size="sm" onClick={onChangeEmail} data-testid="reset-change-email">
          {t("auth.reset.changeEmail")}
        </Button>
      </div>
      {token === null ? toLogin : null}
    </form>
  );
}
