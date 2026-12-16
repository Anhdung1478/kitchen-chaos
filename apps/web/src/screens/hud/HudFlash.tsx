import { useEffect, useState } from "react";
import styles from "./Hud.module.css";

/** How long the red flash stays up. */
export const FLASH_MS = 600;

/** A full-screen red flash (kc-flash-red) each time `trigger` changes to a new non-zero value. */
export function HudFlash({ trigger }: { trigger: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (trigger === 0) return;
    setShown(trigger);
    const timer = setTimeout(() => setShown(0), FLASH_MS);
    return () => clearTimeout(timer);
  }, [trigger]);
  if (shown === 0) return null;
  return <div key={shown} className={styles.flash} data-testid="hud-flash" aria-hidden="true" />;
}
