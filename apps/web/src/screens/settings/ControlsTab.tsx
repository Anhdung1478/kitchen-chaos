import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
import { KeyCap } from "../../ui/KeyCap";
import { captureReducer, type CaptureEvent, type CaptureState } from "./bindingCapture";
import styles from "./SettingsPanel.module.css";

const IDLE: CaptureState = { t: "idle" };
const testId = (action: BindingAction, index: 0 | 1) => `settings-bind-${action}-${index}`;

export function ControlsTab() {
  const t = useT();
  const stored = useSettings((s) => s.value.keyBindings);
  const bindings = useMemo(() => resolveBindings(stored), [stored]);
  const [capture, setCaptureState] = useState<CaptureState>(IDLE);
  const [lastKey, setLastKey] = useState("");
  const [layout, setLayout] = useState<ReadonlyMap<string, string> | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);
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
    // The capture phase on window runs before the game's and the dialog's listeners; stopping
    // the event here keeps the key (Escape included) from reaching them.
    const onKey = (e: KeyboardEvent) => {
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

  const label = (code: string) => keyLabel(code, t("keys.space"), layout);

  // KeyCap has no way to carry `data-code`, so it is set on the rendered button.
  useLayoutEffect(() => {
    for (const action of BINDING_ACTIONS) {
      for (const index of [0, 1] as const) {
        const el = tableRef.current?.querySelector(`[data-testid="${testId(action, index)}"]`);
        const code = bindings[action][index];
        if (code === null) el?.removeAttribute("data-code");
        else el?.setAttribute("data-code", code);
      }
    }
  });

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

  return (
    <div className={styles.controls}>
      <div className={styles.captureNote} role="status" aria-live="polite">
        {capture.t === "capturing" ? (
          <>
            <strong>{t("settings.bindings.press")}</strong> {t("settings.bindings.pressHint")}
            {capture.error ? (
              <span className={styles.captureError} role="alert">
                {" "}
                {t("settings.bindings.reserved", { key: label(lastKey) })}
              </span>
            ) : null}
          </>
        ) : null}
        {capture.t === "conflict" ? (
          <span data-testid="settings-bind-conflict">
            {t("settings.bindings.conflict", {
              key: label(capture.code),
              action: t(`bindings.${capture.with.action}`),
            })}{" "}
            <Button
              size="sm"
              variant="accent"
              onClick={() => dispatch({ t: "swap" })}
              data-testid="settings-bind-swap"
            >
              {t("settings.bindings.swap")}
            </Button>{" "}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => dispatch({ t: "cancel" })}
              data-testid="settings-bind-cancel"
            >
              {t("common.cancel")}
            </Button>
          </span>
        ) : null}
      </div>
      <table ref={tableRef} className={styles.bindTable}>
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
                return (
                  <td key={index}>
                    <span className={styles.slot}>
                      <KeyCap
                        label={code === null ? "" : label(code)}
                        state={slotState(action, index)}
                        onClick={() => dispatch({ t: "start", action, index })}
                        data-testid={testId(action, index)}
                      />
                      {index === 1 && code !== null ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => save(clearSecondary(bindings, action))}
                          data-testid={`settings-bind-clear-${action}`}
                        >
                          {t("settings.bindings.clear")}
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
      <Button
        variant="secondary"
        onClick={() => {
          dispatch({ t: "cancel" });
          save(DEFAULT_BINDINGS);
        }}
        data-testid="settings-bind-reset"
      >
        {t("settings.bindings.reset")}
      </Button>
    </div>
  );
}
