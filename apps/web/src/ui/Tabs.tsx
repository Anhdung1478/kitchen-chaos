import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "./cx";
import { uiClick } from "./uiSound";
import styles from "./Tabs.module.css";

export function Tabs<K extends string>({
  tabs,
  active,
  onChange,
  children,
  className,
  panelFocusable = true,
  "data-testid": testId,
}: {
  /** `content` is what the tab shows instead of its label, which then is its accessible name. */
  tabs: readonly { key: K; label: string; content?: ReactNode; testId?: string }[];
  active: K;
  onChange(k: K): void;
  children: ReactNode;
  className?: string;
  /** False when the panel starts with a control, which then is the next tab stop. */
  panelFocusable?: boolean;
  "data-testid"?: string;
}) {
  const id = useId();
  const refs = useRef(new Map<K, HTMLButtonElement>());
  const tabId = (k: K) => `${id}-tab-${k}`;
  const panelId = `${id}-panel`;

  const select = (index: number) => {
    const tab = tabs[(index + tabs.length) % tabs.length];
    if (!tab) return;
    refs.current.get(tab.key)?.focus();
    if (tab.key !== active) {
      uiClick();
      onChange(tab.key);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const current = tabs.findIndex((t) => t.key === active);
    if (e.key === "ArrowRight") select(current + 1);
    else if (e.key === "ArrowLeft") select(current - 1);
    else if (e.key === "Home") select(0);
    else if (e.key === "End") select(tabs.length - 1);
    else return;
    e.preventDefault();
  };

  return (
    <div className={cx(styles.tabs, className)} data-testid={testId}>
      <div className={styles.list} role="tablist" onKeyDown={handleKeyDown}>
        {tabs.map((t) => {
          const selected = t.key === active;
          return (
            <button
              key={t.key}
              ref={(el) => {
                if (el) refs.current.set(t.key, el);
                else refs.current.delete(t.key);
              }}
              type="button"
              role="tab"
              id={tabId(t.key)}
              aria-selected={selected}
              aria-controls={panelId}
              aria-label={t.content === undefined ? undefined : t.label}
              tabIndex={selected ? 0 : -1}
              className={cx(styles.tab, selected && styles.active)}
              onClick={() => {
                if (!selected) {
                  uiClick();
                  onChange(t.key);
                }
              }}
              data-testid={t.testId}
            >
              {selected ? <span className={styles.highlight} aria-hidden="true" /> : null}
              {t.content ?? t.label}
            </button>
          );
        })}
      </div>
      <div
        className={styles.panel}
        role="tabpanel"
        tabIndex={panelFocusable ? 0 : undefined}
        id={panelId}
        aria-labelledby={tabId(active)}
      >
        {children}
      </div>
    </div>
  );
}
