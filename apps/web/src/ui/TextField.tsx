import { useId, useState, type KeyboardEvent } from "react";
import { cx } from "./cx";
import { Icon } from "./icons";
import { IconButton } from "./IconButton";
import styles from "./TextField.module.css";

const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;

function normaliseCode(raw: string): string {
  let out = "";
  for (const ch of raw.toUpperCase()) {
    if (ROOM_ALPHABET.includes(ch)) out += ch;
  }
  return out.slice(0, CODE_LENGTH);
}

export function TextField({
  label,
  value,
  onChange,
  kind = "text",
  hint,
  placeholder,
  error,
  autoComplete,
  autoCapitalize,
  inputMode,
  spellCheck,
  disabled = false,
  accepted = false,
  maxLength,
  inputTestId,
  errorTestId,
  revealTestId,
  revealLabels,
  onEnter,
  className,
  "data-testid": testId,
}: {
  label: string;
  value: string;
  onChange(v: string): void;
  kind?: "text" | "password" | "code";
  hint?: string;
  /** What a value looks like; the label still says what it is. */
  placeholder?: string;
  error?: string | null;
  autoComplete?: string;
  /** Overrides the kind's default (`characters` for a code). */
  autoCapitalize?: string;
  /** The on-screen keyboard to ask for. */
  inputMode?: "email" | "numeric";
  /** Overrides the kind's default (off for a code and a password). */
  spellCheck?: boolean;
  disabled?: boolean;
  /** A value the server has accepted: read-only, marked with a tick; the field keeps its size. */
  accepted?: boolean;
  maxLength?: number;
  inputTestId?: string;
  errorTestId?: string;
  revealTestId?: string;
  /** Names of the reveal button for a password field (already translated); without it no button is shown. */
  revealLabels?: { show: string; hide: string };
  onEnter?: () => void;
  className?: string;
  "data-testid"?: string;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const [revealed, setRevealed] = useState(false);
  // One line under the field, never two: an error takes the hint's place.
  const shownHint = error ? undefined : hint;
  const describedBy = error ? errorId : shownHint ? hintId : undefined;
  const reveal = kind === "password" && revealLabels !== undefined;
  const type = kind === "password" && !revealed ? "password" : "text";

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && onEnter) onEnter();
  };

  return (
    <div className={cx(styles.field, className)} data-testid={testId}>
      <label className={styles.label} htmlFor={id}>
        {label}
      </label>
      <div className={styles.row}>
        <input
          id={id}
          className={cx(
            styles.input,
            kind === "code" && styles.code,
            error && styles.invalid,
            accepted && styles.accepted,
            (accepted || reveal) && styles.withEnd,
          )}
          type={type}
          value={value}
          placeholder={placeholder}
          onChange={(e) =>
            onChange(kind === "code" ? normaliseCode(e.target.value) : e.target.value)
          }
          onKeyDown={handleKeyDown}
          autoComplete={autoComplete}
          autoCapitalize={autoCapitalize ?? (kind === "code" ? "characters" : undefined)}
          inputMode={inputMode}
          spellCheck={spellCheck ?? (kind === "text" ? undefined : false)}
          disabled={disabled}
          readOnly={accepted}
          maxLength={kind === "code" ? CODE_LENGTH : maxLength}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={describedBy}
          data-testid={inputTestId}
        />
        {accepted ? (
          <span className={styles.tick}>
            <Icon name="check" size={20} />
          </span>
        ) : null}
        {reveal ? (
          <IconButton
            icon={revealed ? "eyeOff" : "eye"}
            label={revealed ? revealLabels.hide : revealLabels.show}
            disabled={disabled}
            className={styles.reveal}
            onClick={() => setRevealed((r) => !r)}
            data-testid={revealTestId}
          />
        ) : null}
      </div>
      {/* Always mounted, so the text inserted into it on blur is announced (politely). */}
      <div id={errorId} className={styles.errorRegion} role="status" aria-live="polite">
        {error ? (
          <p className={styles.error} data-testid={errorTestId}>
            <Icon name="cross" size={14} />
            <span>{error}</span>
          </p>
        ) : null}
      </div>
      {shownHint ? (
        <p id={hintId} className={styles.hint}>
          {shownHint}
        </p>
      ) : null}
    </div>
  );
}
