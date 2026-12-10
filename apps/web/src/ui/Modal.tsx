import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useT } from "../i18n/useT";
import { cx } from "./cx";
import { IconButton } from "./IconButton";
import styles from "./Modal.module.css";

const FOCUSABLE =
  'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.getAttribute("aria-hidden") !== "true" && el.getAttribute("tabindex") !== "-1",
  );
}

export function Modal({
  open,
  onClose,
  title,
  variant = "dialog",
  closeOnEscape = true,
  showClose = true,
  testId,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  variant?: "dialog" | "hudOverlay";
  closeOnEscape?: boolean;
  showClose?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  const t = useT();
  const titleId = useId();
  const scrimRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Focus into the dialog on open, make the rest of the page inert, and give focus back on close.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const scrim = scrimRef.current;
    if (dialog) (focusables(dialog)[0] ?? dialog).focus();
    const inerted: HTMLElement[] = [];
    for (const el of Array.from(document.body.children)) {
      if (el instanceof HTMLElement && el !== scrim && !el.hasAttribute("inert")) {
        el.setAttribute("inert", "");
        inerted.push(el);
      }
    }
    return () => {
      for (const el of inerted) el.removeAttribute("inert");
      if (opener?.isConnected) opener.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open || !closeOnEscape) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, closeOnEscape]);

  if (!open) return null;

  const trapTab = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab") return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const items = focusables(dialog);
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) {
      e.preventDefault();
      dialog.focus();
      return;
    }
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === dialog)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    } else if (!dialog.contains(active)) {
      e.preventDefault();
      first.focus();
    }
  };

  return createPortal(
    <div ref={scrimRef} className={cx(styles.scrim, variant === "hudOverlay" && styles.hudOverlay)}>
      <div
        ref={dialogRef}
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={trapTab}
        data-testid={testId}
      >
        <h2 id={titleId} className={styles.title}>
          {title}
        </h2>
        {showClose ? (
          <IconButton
            icon="cross"
            label={t("common.a11y.closeDialog")}
            className={styles.close}
            onClick={onClose}
          />
        ) : null}
        {children}
      </div>
    </div>,
    document.body,
  );
}
