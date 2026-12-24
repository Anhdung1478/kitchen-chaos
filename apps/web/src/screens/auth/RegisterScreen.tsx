import { useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import {
  checkEmail,
  checkPassword,
  checkUsername,
  EMAIL_MAX_LENGTH,
  PASSWORD_MAX_LENGTH,
  USERNAME_MAX_LENGTH,
  type FieldErrorCode,
} from "@kc/shared";
import { PATHS, safeNext, withNext } from "../../app/paths";
import { fieldErrorMessage } from "../../i18n/labels";
import { useT } from "../../i18n/useT";
import { useSession } from "../../state/session";
import { Button, Icon, TextField } from "../../ui";
import { AuthLayout } from "./AuthLayout";
import styles from "./AuthLayout.module.css";
import { apiMessages, useFocusFirstInvalid, type Message } from "./formErrors";

type Field = "username" | "email" | "password";
const FIELDS: readonly Field[] = ["username", "email", "password"];

function check(field: Field, values: Record<Field, string>): FieldErrorCode | null {
  if (field === "username") return checkUsername(values.username);
  if (field === "email") return checkEmail(values.email);
  return checkPassword(values.password, values.username);
}

function messageFor(field: Field, code: FieldErrorCode): Message {
  return (t) => fieldErrorMessage(t, code, field);
}

export function RegisterScreen() {
  const t = useT();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const [values, setValues] = useState<Record<Field, string>>({
    username: "",
    email: "",
    password: "",
  });
  const [errors, setErrors] = useState<Partial<Record<Field, Message>>>({});
  const [formError, setFormError] = useState<Message | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const { formRef, focusFirstInvalid } = useFocusFirstInvalid();

  // Editing a field re-checks an error it shows; the password error depends on the username too.
  const setValue = (field: Field) => (value: string) => {
    const nextValues = { ...values, [field]: value };
    setValues(nextValues);
    setErrors((e) => {
      const out = { ...e };
      const recheck: Field[] = field === "username" ? ["username", "password"] : [field];
      for (const f of recheck) {
        if (e[f] === undefined) continue;
        const code = check(f, nextValues);
        out[f] = code === null ? undefined : messageFor(f, code);
      }
      return out;
    });
  };

  const validateOnBlur = (field: Field) => () => {
    const code = check(field, values);
    setErrors((e) => ({ ...e, [field]: code === null ? undefined : messageFor(field, code) }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (inFlight.current) return;
    const found: Partial<Record<Field, Message>> = {};
    for (const field of FIELDS) {
      const code = check(field, values);
      if (code !== null) found[field] = messageFor(field, code);
    }
    setFormError(null);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      focusFirstInvalid();
      return;
    }

    inFlight.current = true;
    setBusy(true);
    const result = await useSession
      .getState()
      .register(values.username, values.email.trim(), values.password);
    inFlight.current = false;
    setBusy(false);
    if (result.ok) {
      setValues((v) => ({ ...v, password: "" }));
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
    <AuthLayout title={t("auth.register.title")} subtitle={t("auth.register.subtitle")}>
      <form ref={formRef} className={styles.form} onSubmit={(e) => void submit(e)} noValidate>
        <div onBlur={validateOnBlur("username")}>
          <TextField
            className={styles.field}
            label={t("auth.register.username")}
            hint={t("auth.register.usernameHint")}
            value={values.username}
            onChange={setValue("username")}
            error={errors.username?.(t)}
            autoComplete="username"
            maxLength={USERNAME_MAX_LENGTH}
            inputTestId="register-username"
            errorTestId="register-username-error"
          />
        </div>
        <div onBlur={validateOnBlur("email")}>
          <TextField
            className={styles.field}
            label={t("auth.register.email")}
            hint={t("auth.register.emailHint")}
            value={values.email}
            onChange={setValue("email")}
            error={errors.email?.(t)}
            autoComplete="email"
            maxLength={EMAIL_MAX_LENGTH}
            inputTestId="register-email"
            errorTestId="register-email-error"
          />
        </div>
        <div onBlur={validateOnBlur("password")}>
          <TextField
            className={styles.field}
            label={t("auth.register.password")}
            hint={t("auth.register.passwordHint")}
            kind="password"
            value={values.password}
            onChange={setValue("password")}
            error={errors.password?.(t)}
            autoComplete="new-password"
            maxLength={PASSWORD_MAX_LENGTH}
            revealLabels={{ show: t("auth.showPassword"), hide: t("auth.hidePassword") }}
            inputTestId="register-password"
            errorTestId="register-password-error"
            revealTestId="register-password-reveal"
          />
        </div>
        {formError ? (
          <p
            className={styles.formError}
            role="alert"
            tabIndex={-1}
            data-form-error=""
            data-testid="register-error"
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
          data-testid="register-submit"
        >
          {t("auth.register.submit")}
        </Button>
      </form>
      <p className={styles.switch}>
        {t("auth.register.haveAccount")}{" "}
        <Link
          className={styles.link}
          to={withNext(PATHS.login, next)}
          data-testid="register-to-login"
        >
          {t("auth.register.toLogin")}
        </Link>
      </p>
    </AuthLayout>
  );
}
