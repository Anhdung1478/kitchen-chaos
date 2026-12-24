import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "@kc/shared";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type CompositionEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { errorMessage } from "../../i18n/labels";
import { useT } from "../../i18n/useT";
import { roomClient } from "../../net/roomClient";
import { useRoom } from "../../state/room";
import { Button, Heading, Icon, Panel, TextField } from "../../ui";
import { useFocusFirstInvalid } from "../auth/formErrors";
import { useRequest } from "../lobby/useRequest";
import styles from "./PlayPanel.module.css";

/** Upper-case, drop everything outside the room-code alphabet, cut to the code length. */
function normaliseCode(raw: string): string {
  return [...raw.toUpperCase()]
    .filter((c) => ROOM_CODE_ALPHABET.includes(c))
    .join("")
    .slice(0, ROOM_CODE_LENGTH);
}

/**
 * Create a room or join one by code. A success puts the room in the room store, and the phase
 * router then opens the lobby; this panel never navigates. `children` stand at its head.
 *
 * The code field is a plain text field whose value is normalised here (not `kind="code"`), so that
 * text arriving through an input-method composition is left alone until the composition ends.
 */
export function PlayPanel({ children }: { children?: ReactNode }) {
  const t = useT();
  const [code, setCode] = useState("");
  const [showHint, setShowHint] = useState(false);
  const [joinCode, setJoinCode] = useState<string | null>(null);
  const [createCode, setCreateCode] = useState<string | null>(null);
  const create = useRequest();
  const join = useRequest();
  const { formRef, focusFirstInvalid } = useFocusFirstInvalid();
  const composing = useRef(false);
  const input = useRef<HTMLInputElement | null>(null);
  const caret = useRef<number | null>(null);
  const busy = create.pending || join.pending;
  const connected = useRoom((s) => s.status === "connected");

  // "You're offline" stops being true when the connection is (back) up.
  useEffect(() => {
    if (!connected) return;
    if (createCode === "offline") setCreateCode(null);
    if (joinCode === "offline") setJoinCode(null);
  }, [connected, createCode, joinCode]);
  const sendable = normaliseCode(code);
  const ready = code.length === ROOM_CODE_LENGTH && sendable === code;

  useLayoutEffect(() => {
    if (caret.current !== null && input.current) {
      input.current.setSelectionRange(caret.current, caret.current);
    }
    caret.current = null;
  }, [code]);

  const edit = (next: string, removed: boolean) => {
    setCode(next);
    setJoinCode(null);
    setShowHint(removed);
  };

  const change = (raw: string) => {
    if (composing.current) {
      setCode(raw);
      return;
    }
    const cleaned = normaliseCode(raw);
    edit(cleaned, cleaned.length < raw.length);
  };

  const paste = (e: ClipboardEvent<HTMLElement>) => {
    const el = e.target;
    if (!(el instanceof HTMLInputElement)) return;
    e.preventDefault();
    input.current = el;
    const text = e.clipboardData.getData("text");
    const pasted = normaliseCode(text);
    const removed = pasted.length < text.length;
    if (pasted === "") {
      setShowHint(removed);
      return;
    }
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? start;
    const merged = normaliseCode(el.value.slice(0, start) + pasted + el.value.slice(end));
    caret.current = Math.min(start + pasted.length, merged.length);
    edit(merged, removed || start + pasted.length + (el.value.length - end) > merged.length);
  };

  const endComposition = (e: CompositionEvent<HTMLElement>) => {
    composing.current = false;
    if (e.target instanceof HTMLInputElement) change(e.target.value);
  };

  const createRoom = () =>
    void create.run(async () => {
      useRoom.getState().setClosedNotice(null);
      setCreateCode(null);
      const r = await roomClient.create();
      if (!r.ok) setCreateCode(r.code);
    });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!ready) {
      setShowHint(true);
      return;
    }
    void join.run(async () => {
      useRoom.getState().setClosedNotice(null);
      setJoinCode(null);
      const r = await roomClient.join(code);
      if (!r.ok) {
        setJoinCode(r.code);
        focusFirstInvalid();
      }
    });
  };

  return (
    <Panel className={styles.panel} data-testid="menu-play">
      <h2 className="kc-visually-hidden">{t("menu.play")}</h2>
      {children}
      <div className={styles.create}>
        <Button
          className={styles.createRoom}
          size="lg"
          block
          loading={create.pending}
          disabled={join.pending}
          onClick={createRoom}
          data-testid="menu-create-room"
        >
          {t("menu.createRoom")}
        </Button>
        {/* One line under the button: what went wrong takes the hint's place. */}
        {createCode ? (
          <p className={styles.error} role="alert" data-testid="menu-create-error">
            <Icon name="cross" size={16} />
            <span>{errorMessage(t, createCode)}</span>
          </p>
        ) : (
          <p className={styles.hint}>{t("menu.createRoomHint")}</p>
        )}
      </div>
      <form
        ref={formRef}
        className={styles.join}
        onSubmit={submit}
        onPaste={paste}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={endComposition}
        noValidate
      >
        <Heading level={3} center>
          {t("menu.joinRoom")}
        </Heading>
        <div className={styles.joinRow}>
          <TextField
            className={styles.codeField}
            label={t("menu.joinCodeLabel")}
            placeholder={t("menu.joinCodePlaceholder")}
            value={code}
            onChange={change}
            onEnter={() => {
              if (!ready) setShowHint(true);
            }}
            hint={showHint ? t("menu.joinCodeHint", { length: ROOM_CODE_LENGTH }) : undefined}
            error={joinCode ? errorMessage(t, joinCode) : null}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            // No maxLength: a native limit would cut a pasted "ab c-2 34" before it is normalised.
            disabled={join.pending}
            inputTestId="menu-join-code"
            errorTestId="menu-join-error"
          />
          <Button
            type="submit"
            variant="secondary"
            loading={join.pending}
            disabled={!ready || create.pending}
            data-testid="menu-join-submit"
          >
            {t("menu.join")}
          </Button>
        </div>
      </form>
    </Panel>
  );
}
