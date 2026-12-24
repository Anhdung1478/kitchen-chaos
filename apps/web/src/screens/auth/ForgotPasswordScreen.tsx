import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { PATHS, safeNext, withNext } from "../../app/paths";
import { useT } from "../../i18n/useT";
import { cx } from "../../ui/cx";
import { AuthLayout } from "./AuthLayout";
import styles from "./AuthLayout.module.css";
import { EmailStep } from "./EmailStep";
import { ResetStep } from "./ResetStep";

/** The address the login screen handed over in the router state (never in the URL). */
function handedOverEmail(state: unknown): string {
  if (typeof state !== "object" || state === null || !("email" in state)) return "";
  return typeof state.email === "string" ? state.email : "";
}

/** `/forgot-password`: ask for a code by email, then set a new password with it. */
export function ForgotPasswordScreen() {
  const t = useT();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const location = useLocation();
  const [email, setEmail] = useState(() => handedOverEmail(location.state));
  const [step, setStep] = useState<"email" | "code">("email");
  const [returned, setReturned] = useState(false);
  // Counts the codes sent for this address: 0 before the first one.
  const [sent, setSent] = useState(0);
  // The last code sent has run out, so the line that announced it is hidden.
  const [expired, setExpired] = useState(false);
  const code = step === "code";
  const navigate = useNavigate();

  // Read once: left in the history entry, a reload or back/forward would bring an old address back.
  useEffect(() => {
    if (location.state === null) return;
    void navigate({ search: location.search }, { replace: true, state: null });
  }, [location.state, location.search, navigate]);

  const toLogin = (
    <p className={styles.switch}>
      <Link className={styles.link} to={withNext(PATHS.login, next)} data-testid="forgot-to-login">
        {t("auth.forgot.backToLogin")}
      </Link>
    </p>
  );

  return (
    <AuthLayout
      title={t(code ? "auth.reset.title" : "auth.forgot.title")}
      subtitle={t(code ? "auth.reset.subtitle" : "auth.forgot.subtitle")}
    >
      {/* Always mounted, so its text is announced; a new `span` announces a repeated text again. */}
      <p className={styles.notice} role="status" data-testid="forgot-status">
        {sent > 0 ? (
          // Hidden, not removed, so the line keeps its height and nothing below it moves.
          <span key={sent} className={cx(expired && styles.hidden)}>
            {t(sent === 1 ? "auth.forgot.sent" : "auth.reset.resent")}
          </span>
        ) : null}
      </p>
      {code ? (
        <ResetStep
          email={email}
          next={next}
          toLogin={toLogin}
          onResent={() => {
            setExpired(false);
            setSent((n) => n + 1);
          }}
          onExpired={() => setExpired(true)}
          onChangeEmail={() => {
            setSent(0);
            setExpired(false);
            setReturned(true);
            setStep("email");
          }}
        />
      ) : (
        <>
          <EmailStep
            email={email}
            onChange={setEmail}
            focusOnMount={returned}
            onSent={(address) => {
              setEmail(address);
              setSent(1);
              setStep("code");
            }}
          />
          {toLogin}
        </>
      )}
    </AuthLayout>
  );
}
