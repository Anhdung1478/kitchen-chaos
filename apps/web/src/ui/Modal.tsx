import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useT } from "../i18n/useT";
import { cx } from "./cx";
import { IconButton } from "./IconButton";
import styles from "./Modal.module.css";
import { fadeAway } from "./motion";

const FOCUSABLE =
  'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** Elements that must stay reachable while a modal is open (the toast host). */
const LIVE_MARKER = "[data-kc-live]";

function isShown(el: HTMLElement): boolean {
  if (el.matches(":disabled") || el.closest("[hidden]")) return false;
  if (el.getAttribute("aria-hidden") === "true") return false;
  // Focusable by script but not by Tab (any element type, so the selector alone cannot tell).
  if (el.getAttribute("tabindex") === "-1") return false;
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    if (getComputedStyle(node).display === "none") return false;
  }
  return true;
}

function focusables(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(isShown);
}

interface Entry {
  scrim: HTMLElement;
  dialog: HTMLElement;
}

// Every open modal, bottom to top. Only the top one handles Escape and Tab.
const stack: Entry[] = [];
// The elements this module made inert (and so is responsible for restoring).
const ours = new Set<HTMLElement>();

/** Makes everything except the top modal and the live toast container inert; lifts it when no modal is left. */
function syncInert(): void {
  const top = stack[stack.length - 1];
  const wanted = new Set<HTMLElement>();
  if (top) {
    for (const el of Array.from(document.body.children)) {
      if (el instanceof HTMLElement && el !== top.scrim && !el.matches(LIVE_MARKER)) wanted.add(el);
    }
  }
  for (const el of ours) {
    if (!wanted.has(el)) {
      el.removeAttribute("inert");
      ours.delete(el);
    }
  }
  for (const el of wanted) {
    if (!el.hasAttribute("inert")) {
      el.setAttribute("inert", "");
      ours.add(el);
    }
  }
}

function restoreFocus(opener: HTMLElement | null): void {
  if (opener?.isConnected) {
    opener.focus();
    return;
  }
  const root = document.getElementById("root");
  const first = root ? focusables(root)[0] : undefined;
  if (first) first.focus();
  else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

export function Modal({
  open,
  onClose,
  title,
  variant = "dialog",
  closeOnEscape = true,
  showClose = true,
  narrow = false,
  fill = false,
  testId,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  variant?: "dialog" | "hudOverlay";
  closeOnEscape?: boolean;
  showClose?: boolean;
  /** For a question asked over another dialog: narrow enough that the two frames never touch. */
  narrow?: boolean;
  /** One height whatever it shows: the last child takes the room that is left and scrolls inside itself. */
  fill?: boolean;
  testId?: string;
  children: ReactNode;
}) {
  const t = useT();
  const titleId = useId();
  const scrimRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const escapeRef = useRef(closeOnEscape);
  const scrolled = useRef(new Map<Element, number>());
  useEffect(() => {
    onCloseRef.current = onClose;
    escapeRef.current = closeOnEscape;
  });

  useEffect(() => {
    if (!open) return;
    const scrim = scrimRef.current;
    const dialog = dialogRef.current;
    if (!scrim || !dialog) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const entry: Entry = { scrim, dialog };
    stack.push(entry);
    syncInert();
    (focusables(dialog)[0] ?? dialog).focus();
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || stack[stack.length - 1] !== entry || !escapeRef.current) return;
      onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      const wasTop = stack[stack.length - 1] === entry;
      stack.splice(stack.indexOf(entry), 1);
      syncInert();
      if (wasTop) restoreFocus(opener);
    };
  }, [open]);

  // Closed is closed at once, for the keyboard, the pointer and screen readers; a picture of the
  // dialog fades out. After the commit, because an unmounted dialog is still in the page here.
  useLayoutEffect(() => {
    const scrim = scrimRef.current;
    if (!open || !scrim) return undefined;
    const tops = scrolled.current;
    tops.clear();
    return () =>
      queueMicrotask(() => {
        if (!scrim.isConnected) fadeAway(scrim, document.body, { scrolled: tops });
      });
  }, [open]);

  if (!open) return null;

  const trapTab = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab") return;
    const dialog = dialogRef.current;
    if (!dialog || stack[stack.length - 1]?.dialog !== dialog) return;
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
    <div
      ref={scrimRef}
      className={cx(styles.scrim, variant === "hudOverlay" && styles.hudOverlay)}
      onScrollCapture={(e) => {
        const el = e.target as Element;
        scrolled.current.set(el, el.scrollTop);
      }}
    >
      <div
        ref={dialogRef}
        className={cx(styles.dialog, narrow && styles.narrow, fill && styles.fill)}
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
        <div className={styles.body}>{children}</div>
      </div>
    </div>,
    document.body,
  );
}
