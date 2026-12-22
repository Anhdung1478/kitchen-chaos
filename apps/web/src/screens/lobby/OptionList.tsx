import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "../../ui/cx";
import styles from "./OptionList.module.css";

export interface OptionItem {
  id: string;
  testId: string;
  /** The accessible name of the option. */
  label: string;
  content: ReactNode;
  /** Cannot be picked; still focusable, so that its name can say why. */
  locked?: boolean;
}

/**
 * A listbox of buttons: one tab stop, arrow keys, Home and End move focus, Enter or Space picks.
 * A locked option can be reached but not picked. A disabled list stays focusable and readable
 * (`aria-disabled`) but picks nothing. When the focused option goes away, the chosen one gets the
 * focus; focus outside the list is never taken.
 */
export function OptionList({
  label,
  items,
  value,
  onPick,
  disabled = false,
  orientation = "horizontal",
  describedBy,
  className,
  "data-testid": testId,
}: {
  label: string;
  items: readonly OptionItem[];
  value: string;
  onPick(id: string): void;
  disabled?: boolean;
  orientation?: "horizontal" | "vertical";
  /** The id of an element that explains the list (why it is disabled, say). */
  describedBy?: string;
  className?: string;
  "data-testid"?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = items.findIndex((i) => i.id === value);
  const tabStop = selected >= 0 ? selected : 0;

  const list = useRef<HTMLDivElement>(null);
  // Whether the focus is on an option. Removing the focused option sends the page no blur event, so
  // this still says yes right after the options changed.
  const focused = useRef(false);
  useLayoutEffect(() => {
    if (!focused.current || list.current?.contains(document.activeElement)) return;
    refs.current[tabStop]?.focus();
  }, [items, tabStop]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const from = refs.current.findIndex((b) => b === document.activeElement);
    if (from < 0 || items.length === 0) return;
    const last = items.length - 1;
    let to: number;
    switch (e.key) {
      case "ArrowRight":
      case "ArrowDown":
        to = from === last ? 0 : from + 1;
        break;
      case "ArrowLeft":
      case "ArrowUp":
        to = from === 0 ? last : from - 1;
        break;
      case "Home":
        to = 0;
        break;
      case "End":
        to = last;
        break;
      default:
        return;
    }
    e.preventDefault();
    refs.current[to]?.focus();
  };

  return (
    <div
      ref={list}
      role="listbox"
      aria-label={label}
      aria-orientation={orientation}
      aria-disabled={disabled || undefined}
      aria-describedby={describedBy}
      className={cx(styles.list, styles[orientation], className)}
      onKeyDown={onKeyDown}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={(e) => {
        // Leaving the window blurs the option too, but it stays the page's active element.
        focused.current = e.currentTarget.contains(document.activeElement);
      }}
      data-testid={testId}
    >
      {items.map((item, i) => (
        <button
          key={item.id}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="button"
          role="option"
          aria-selected={item.id === value}
          aria-label={item.label}
          aria-disabled={disabled || item.locked || undefined}
          data-locked={item.locked || undefined}
          tabIndex={i === tabStop ? 0 : -1}
          className={styles.option}
          data-selected={item.id === value}
          onClick={() => {
            if (!disabled && !item.locked && item.id !== value) onPick(item.id);
          }}
          data-testid={item.testId}
        >
          {item.content}
        </button>
      ))}
    </div>
  );
}
