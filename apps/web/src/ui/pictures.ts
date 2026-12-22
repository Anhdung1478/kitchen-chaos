import { useSyncExternalStore } from "react";
import chefsUrl from "../assets/pictures/chefs.webp";
import foodUrl from "../assets/pictures/food.webp";
import sheets from "../assets/pictures/sheets.json";

/**
 * The pictures of dishes, ingredients and chefs: sheets drawn beforehand from the game's own models
 * (`pnpm pictures:build`, see apps/web/pictures) and shipped as files, so no player's browser draws
 * them. Where one lies on its sheet:
 */
export interface Picture {
  readonly url: string;
  readonly column: number;
  readonly row: number;
  readonly columns: number;
  readonly rows: number;
}

const URLS: Readonly<Record<string, string>> = { food: foodUrl, chefs: chefsUrl };

const PICTURES: ReadonlyMap<string, Picture> = new Map(
  sheets.flatMap(({ name, columns, keys }) => {
    const url = URLS[name];
    if (url === undefined) return [];
    const rows = Math.ceil(keys.length / columns);
    return keys.map((key, i): [string, Picture] => [
      key,
      { url, column: i % columns, row: Math.floor(i / columns), columns, rows },
    ]);
  }),
);

/** A sheet that fails to load is fetched again this often, this far apart; the fallbacks show meanwhile. */
export const MAX_RETRIES = 5;
export const RETRY_AFTER_MS = 10_000;

/** The loaded sheets by URL. Holding the images keeps them in the browser's memory. */
const loaded = new Map<string, HTMLImageElement>();
const listeners = new Set<() => void>();

function load(url: string, retries: number): void {
  const image = new Image();
  image.onload = () => {
    loaded.set(url, image);
    for (const listener of [...listeners]) listener();
  };
  image.onerror = () => {
    if (retries > 0) setTimeout(() => load(url, retries - 1), RETRY_AFTER_MS);
  };
  image.src = url;
}

/** Fetches every sheet. Called once, when the app starts: long before a lobby or a match shows one. */
export function loadPictures(): void {
  for (const url of Object.values(URLS)) load(url, MAX_RETRIES);
}

/** The picture of a model key (`dish:<id>`, `ingredient:<id>:<state>[:<method>]`, `chef:<id>`). */
export function pictureOf(key: string): Picture | null {
  return PICTURES.get(key) ?? null;
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** The picture of a model key once its file has loaded; null until then, and for an unknown key. */
export function usePicture(key: string): Picture | null {
  const picture = pictureOf(key);
  const ready = useSyncExternalStore(
    subscribe,
    () => picture !== null && loaded.has(picture.url),
    () => false,
  );
  return ready ? picture : null;
}
