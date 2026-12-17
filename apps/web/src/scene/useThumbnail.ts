import { useCallback, useEffect, useSyncExternalStore } from "react";
import { thumbnails } from "./thumbnails";

const subscribe = (cb: () => void): (() => void) => thumbnails.subscribe(cb);

/**
 * The rendered icon for a model key at a pixel size: null until it is ready (or for good when the
 * browser cannot render it). Asking happens after mount, so nothing renders during a frame.
 */
export function useThumbnail(key: string, size: number): string | null {
  const read = useCallback(() => thumbnails.get(key, size), [key, size]);
  const url = useSyncExternalStore(subscribe, read, () => null);
  useEffect(() => {
    thumbnails.request(key, size);
  }, [key, size]);
  return url;
}
