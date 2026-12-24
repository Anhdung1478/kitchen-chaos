import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { checkEmail, LOGIN_FIELD_MAX } from "@kc/shared";
import { PATHS, safeNext, withNext } from "../../app/paths";
import { fieldErrorMessage } from "../../i18n/labels";
import { useT } from "../../i18n/useT";
import { useSession } from "../../state/session";
import { useToasts } from "../../state/toasts";
import { Button, Icon, TextField } from "../../ui";
import { AuthLayout } from "./AuthLayout";
import styles from "./AuthLayout.module.css";
import { apiMessages, useFocusFirstInvalid, type Message } from "./formErrors";

type Field = "identifier" | "password";
const FIELDS: readonly Field[] = ["identifier", "password"];

export function LoginScreen() {
  const t = useT();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Partial<Record<Field, Message>>>({});
  const [formError, setFormError] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const { formRef, focusFirstInvalid } = useFocusFirstInvalid();
  const notice = useSession((s) => s.notice);

  // A session notice (expired, replaced, logged out) becomes a toast once and is cleared.
  useEffect(() => {
    const current = useSession.getState().notice;
    if (current === null) return;
    const text =
      current === "loggedOut"
        ? t("auth.loggedOut")
        : current === "expired"
          ? t("auth.sessionExpired")
          : t("auth.sessionReplaced");
    useToasts.getState().push(current === "loggedOut" ? "info" : "warning", text);
    useSession.getState().clearNotice();
  }, [notice, t]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (inFlight.current) return;
    const found: Partial<Record<Field, Message>> = {};
    if (identifier.trim() === "") {
      found.identifier = (t) => fieldErrorMessage(t, "required", "username");
    }
    if (password === "") found.password = (t) => fieldErrorMessage(t, "required", "password");
    setFormError(null);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      focusFirstInvalid();
      return;
    }

    inFlight.current = true;
    setBusy(true);
    const result = await useSession.getState().login(identifier.trim(), password);
    inFlight.current = false;
    setBusy(false);
    if (result.ok) {
      setPassword("");
      void navigate(next, { replace: true });
      return;
    }
    const mapped = apiMessages(t, result, FIELDS);
    setErrors(mapped.fields);
    // A message is a function, which the setter would otherwise call as an updater.
    setFormError(() => mapped.form);
    focusFirstInvalid();
  };

  return (
    <AuthLayout title={t("auth.login.title")} subtitle={t("auth.login.subtitle")}>
      <form ref={formRef} className={styles.form} onSubmit={(e) => void submit(e)} noValidate>
        <TextField
          className={styles.field}
          label={t("auth.login.identifier")}
          value={identifier}
          onChange={setIdentifier}
          error={errors.identifier?.(t)}
          autoComplete="username"
          maxLength={LOGIN_FIELD_MAX}
          inputTestId="login-identifier"
          errorTestId="login-identifier-error"
        />
        <TextField
          className={styles.field}
          label={t("auth.login.password")}
          kind="password"
          value={password}
          onChange={setPassword}
          error={errors.password?.(t)}
          autoComplete="current-password"
          maxLength={LOGIN_FIELD_MAX}
          revealLabels={{ show: t("auth.showPassword"), hide: t("auth.hidePassword") }}
          inputTestId="login-password"
          errorTestId="login-password-error"
          revealTestId="login-password-reveal"
        />
        {formError ? (
          <p
            className={styles.formError}
            role="alert"
            tabIndex={-1}
            data-form-error=""
            data-testid="login-error"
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
          data-testid="login-submit"
        >
          {t("auth.login.submit")}
        </Button>
      </form>
      <p className={styles.switch}>
        <Link
          className={styles.link}
          to={withNext(PATHS.forgotPassword, next)}
          state={checkEmail(identifier) === null ? { email: identifier.trim() } : null}
          data-testid="login-to-forgot"
        >
          {t("auth.login.forgot")}
        </Link>
      </p>
      <p className={styles.switch}>
        {t("auth.login.noAccount")}{" "}
        <Link
          className={styles.link}
          to={withNext(PATHS.register, next)}
          data-testid="login-to-register"
        >
          {t("auth.login.toRegister")}
        </Link>
      </p>
    </AuthLayout>
  );
}
