import { useSyncExternalStore } from "react";
import titleUrl from "../assets/pictures/title.webp";
import { useEntry } from "./entry";
import styles from "./TitleArt.module.css";

/** The picture once the browser has it, or once it will not come: neither is waited for. */
let settled: HTMLImageElement | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Fetches and unpacks the title picture. Called once, when the app starts. */
export function loadTitleArt(): void {
  const image = new Image();
  image.src = titleUrl;
  const settle = () => {
    settled = image;
    for (const listener of [...listeners]) listener();
  };
  image.decode().then(settle, settle);
}

function Picture() {
  const animationDelay = `${useEntry("title-picture")}ms`;
  return <img className={styles.picture} src={titleUrl} alt="" style={{ animationDelay }} />;
}

/**
 * The title picture behind the sign-in screens and the main menu: chefs with their dishes at the
 * night market, sharp. Two gradients lie on it, under the column on the right and along the top and
 * bottom edges; until the picture is here, the lacquer ground shows.
 */
export function TitleArt() {
  const here = useSyncExternalStore(subscribe, () => settled !== null);
  return (
    <div
      className={styles.art}
      aria-hidden="true"
      data-testid="backdrop"
      data-picture="title"
      data-waiting={here ? undefined : ""}
    >
      {here ? <Picture /> : null}
      <div className={styles.scrims} />
    </div>
  );
}
