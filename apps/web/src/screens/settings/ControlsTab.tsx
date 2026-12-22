import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  BINDING_ACTIONS,
  clearSecondary,
  DEFAULT_BINDINGS,
  resolveBindings,
  toStored,
  type BindingAction,
  type ResolvedBindings,
} from "../../game/bindings";
import { keyLabel, loadLayoutMap } from "../../game/keyLabels";
import { useT } from "../../i18n/useT";
import { useMatchHud } from "../../state/matchHud";
import { useSettings } from "../../state/settings";
import { Button } from "../../ui/Button";
import { cx } from "../../ui/cx";
import { KeyCap } from "../../ui/KeyCap";
import { captureReducer, type CaptureEvent, type CaptureState } from "./bindingCapture";
import styles from "./SettingsPanel.module.css";

const IDLE: CaptureState = { t: "idle" };
const testId = (action: BindingAction, index: 0 | 1) => `settings-bind-${action}-${index}`;

/** The keys of every action. The button for the default keys goes into `foot`, where it never scrolls. */
export function ControlsTab({ foot = null }: { foot?: HTMLElement | null }) {
  const t = useT();
  const stored = useSettings((s) => s.value.keyBindings);
  const bindings = useMemo(() => resolveBindings(stored), [stored]);
  const [capture, setCaptureState] = useState<CaptureState>(IDLE);
  const [lastKey, setLastKey] = useState("");
  const [layout, setLayout] = useState<ReadonlyMap<string, string> | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  /** The slot to give the focus back to when a capture ends; null when something else ended it. */
  const slotRef = useRef<{ action: BindingAction; index: 0 | 1 } | null>(null);
  const captureRef = useRef<CaptureState>(IDLE);
  const bindingsRef = useRef<ResolvedBindings>(bindings);
  bindingsRef.current = bindings;

  useEffect(() => {
    let live = true;
    void loadLayoutMap().then((m) => {
      if (live) setLayout(m);
    });
    return () => {
      live = false;
    };
  }, []);

  const save = useCallback((b: ResolvedBindings) => {
    useSettings.getState().update((v) => ({ ...v, keyBindings: toStored(b) }));
  }, []);

  const dispatch = useCallback(
    (e: CaptureEvent) => {
      if (e.t === "start") slotRef.current = { action: e.action, index: e.index };
      const r = captureReducer(captureRef.current, e, bindingsRef.current);
      captureRef.current = r.state;
      setCaptureState(r.state);
      if (r.bindings) save(r.bindings);
    },
    [save],
  );

  const capturing = capture.t !== "idle";
  useEffect(() => {
    if (!capturing) return;
    useMatchHud.getState().set({ captureActive: true });
    // The capture phase on window runs before the game's and the dialog's listeners. While a key is
    // awaited it takes every key (so none reaches them); while Swap / Cancel wait it takes only
    // Escape, and Tab, Enter and Space reach the buttons.
    const onKey = (e: KeyboardEvent) => {
      const waiting = captureRef.current.t === "capturing";
      if (!waiting && e.code !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      setLastKey(e.code);
      dispatch({ t: "key", code: e.code });
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      useMatchHud.getState().set({ captureActive: false });
    };
  }, [capturing, dispatch]);

  // Focus follows the flow: the Swap button when a conflict asks, the key cap when it is over.
  const wasCapturing = useRef(false);
  const wasConflict = useRef(false);
  useEffect(() => {
    const focus = (selector: string) =>
      rootRef.current?.querySelector<HTMLElement>(`[data-testid="${selector}"]`)?.focus();
    if (capture.t === "conflict") focus("settings-bind-swap");
    // A refused swap unmounts the Swap button the focus was on: back to the slot being captured.
    else if (capture.t === "capturing" && capture.error === "refused" && wasConflict.current) {
      focus(testId(capture.action, capture.index));
    } else if (capture.t === "idle" && wasCapturing.current && slotRef.current) {
      focus(testId(slotRef.current.action, slotRef.current.index));
    }
    wasCapturing.current = capture.t !== "idle";
    wasConflict.current = capture.t === "conflict";
  }, [capture]);

  const label = (code: string) => keyLabel(code, t("keys.space"), layout);

  const slotState = (action: BindingAction, index: 0 | 1) => {
    if (capture.t === "capturing" && capture.action === action && capture.index === index) {
      return "capturing" as const;
    }
    if (capture.t === "conflict") {
      if (capture.action === action && capture.index === index) return "capturing" as const;
      if (capture.with.action === action && capture.with.index === index)
        return "conflict" as const;
    }
    return bindings[action][index] === null ? ("empty" as const) : ("normal" as const);
  };

  const reset = (
    <Button
      variant="secondary"
      onClick={() => {
        slotRef.current = null;
        dispatch({ t: "cancel" });
        save(DEFAULT_BINDINGS);
      }}
      data-testid="settings-bind-reset"
    >
      {t("settings.bindings.reset")}
    </Button>
  );

  return (
    <div ref={rootRef} className={styles.controls}>
      <div className={cx(capturing && styles.ask, capture.t === "conflict" && styles.conflict)}>
        <div className={styles.captureNote} role="status" aria-live="polite">
          {capture.t === "capturing" ? (
            <>
              <strong>{t("settings.bindings.press")}</strong> {t("settings.bindings.pressHint")}
              {capture.error === "reserved" ? (
                <span className={styles.captureError}>
                  {" "}
                  {t("settings.bindings.reserved", { key: label(lastKey) })}
                </span>
              ) : null}
              {capture.error === "refused" ? (
                <span className={styles.captureError}> {t("settings.bindings.refused")}</span>
              ) : null}
            </>
          ) : null}
          {capture.t === "conflict" ? (
            <span data-testid="settings-bind-conflict">
              {t("settings.bindings.conflict", {
                key: label(capture.code),
                action: t(`bindings.${capture.with.action}`),
              })}
            </span>
          ) : null}
        </div>
        {capture.t === "conflict" ? (
          <div className={styles.askActions}>
            <Button
              size="sm"
              variant="accent"
              onClick={() => dispatch({ t: "swap" })}
              data-testid="settings-bind-swap"
            >
              {t("settings.bindings.swap")}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => dispatch({ t: "cancel" })}
              data-testid="settings-bind-cancel"
            >
              {t("common.cancel")}
            </Button>
          </div>
        ) : null}
      </div>
      <table className={styles.bindTable}>
        <caption className={styles.srOnly}>{t("settings.bindings.title")}</caption>
        <thead>
          <tr>
            <th scope="col">{t("settings.bindings.action")}</th>
            <th scope="col">{t("settings.bindings.primary")}</th>
            <th scope="col">{t("settings.bindings.secondary")}</th>
          </tr>
        </thead>
        <tbody>
          {BINDING_ACTIONS.map((action) => (
            <tr key={action}>
              <th scope="row">{t(`bindings.${action}`)}</th>
              {([0, 1] as const).map((index) => {
                const code = bindings[action][index];
                const name = t(`bindings.${action}`);
                const ariaLabel =
                  code === null
                    ? t("settings.bindings.slotEmpty", { action: name })
                    : t(
                        index === 0
                          ? "settings.bindings.slotPrimary"
                          : "settings.bindings.slotSecondary",
                        { action: name, key: label(code) },
                      );
                return (
                  <td key={index}>
                    <span className={styles.slot}>
                      <KeyCap
                        label={code === null ? "" : label(code)}
                        state={slotState(action, index)}
                        onClick={() => dispatch({ t: "start", action, index })}
                        data-testid={testId(action, index)}
                        {...(code === null ? {} : { dataCode: code })}
                        ariaLabel={ariaLabel}
                      />
                      {index === 1 && code !== null ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => save(clearSecondary(bindings, action))}
                          data-testid={`settings-bind-clear-${action}`}
                        >
                          <span aria-hidden="true">{t("settings.bindings.clear")}</span>
                          <span className={styles.srOnly}>
                            {t("settings.bindings.clearFor", { action: name })}
                          </span>
                        </Button>
                      ) : null}
                    </span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {foot === null ? reset : createPortal(reset, foot)}
    </div>
  );
}
