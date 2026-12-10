import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "@kc/shared";
import { useState, type ClipboardEvent, type FormEvent } from "react";
import { errorMessage } from "../../i18n/labels";
import { useT } from "../../i18n/useT";
import { roomClient } from "../../net/roomClient";
import { Button, Icon, Panel, TextField } from "../../ui";
import { useFocusFirstInvalid } from "../auth/formErrors";
import { useRequest } from "../lobby/useRequest";
import styles from "./PlayPanel.module.css";

/** A pasted code with spaces or lower case: the input's own length limit would cut it short. */
function normalisePaste(raw: string): string {
  return [...raw.toUpperCase()]
    .filter((c) => ROOM_CODE_ALPHABET.includes(c))
    .join("")
    .slice(0, ROOM_CODE_LENGTH);
}

/**
 * Create a room or join one by code. A success puts the room in the room store, and the phase
 * router then opens the lobby; this panel never navigates.
 */
export function PlayPanel() {
  const t = useT();
  const [code, setCode] = useState("");
  const [joinCode, setJoinCode] = useState<string | null>(null);
  const [createCode, setCreateCode] = useState<string | null>(null);
  const create = useRequest();
  const join = useRequest();
  const { formRef, focusFirstInvalid } = useFocusFirstInvalid();
  const busy = create.pending || join.pending;
  const ready = code.length === ROOM_CODE_LENGTH;

  const createRoom = () =>
    void create.run(async () => {
      setCreateCode(null);
      const r = await roomClient.create();
      if (!r.ok) setCreateCode(r.code);
    });

  const paste = (e: ClipboardEvent) => {
    e.preventDefault();
    setCode(normalisePaste(e.clipboardData.getData("text")));
    setJoinCode(null);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    void join.run(async () => {
      setJoinCode(null);
      const r = await roomClient.join(code);
      if (!r.ok) {
        setJoinCode(r.code);
        focusFirstInvalid();
      }
    });
  };

  return (
    <Panel title={t("menu.play")} className={styles.panel} data-testid="menu-play">
      <div className={styles.create}>
        <Button
          size="lg"
          block
          loading={create.pending}
          disabled={join.pending}
          onClick={createRoom}
          data-testid="menu-create-room"
        >
          {t("menu.createRoom")}
        </Button>
        <p className={styles.hint}>{t("menu.createRoomHint")}</p>
        {createCode ? (
          <p className={styles.error} role="alert" data-testid="menu-create-error">
            <Icon name="cross" size={16} />
            <span>{errorMessage(t, createCode)}</span>
          </p>
        ) : null}
      </div>
      <form ref={formRef} className={styles.join} onSubmit={submit} onPaste={paste} noValidate>
        <h3 className={styles.joinTitle}>{t("menu.joinRoom")}</h3>
        <div className={styles.joinRow}>
          <TextField
            className={styles.codeField}
            label={t("menu.joinCodeLabel")}
            kind="code"
            value={code}
            onChange={(v) => {
              setCode(v);
              setJoinCode(null);
            }}
            error={joinCode ? errorMessage(t, joinCode) : null}
            autoComplete="off"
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
