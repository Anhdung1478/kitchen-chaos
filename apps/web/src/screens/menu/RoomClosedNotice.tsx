import { useT } from "../../i18n/useT";
import { useRoom } from "../../state/room";
import { IconButton } from "../../ui";
import styles from "./RoomClosedNotice.module.css";

/** Tells the player why the room they were in is gone; dismissing clears the store's notice. */
export function RoomClosedNotice() {
  const t = useT();
  const notice = useRoom((s) => s.closedNotice);
  if (notice === null) return null;
  return (
    <div
      className={styles.notice}
      role="status"
      data-testid="menu-room-closed"
      data-reason={notice}
    >
      <span>{notice === "idle" ? t("menu.roomClosedIdle") : t("menu.roomClosed")}</span>
      <IconButton
        icon="cross"
        label={t("common.close")}
        size="md"
        onClick={() => useRoom.getState().setClosedNotice(null)}
        data-testid="menu-room-closed-dismiss"
      />
    </div>
  );
}
