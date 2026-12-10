import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Runs one request at a time: while it is pending `pending` is true and a second `run` does
 * nothing (it returns `undefined`), so a double click sends once.
 */
export function useRequest(): {
  pending: boolean;
  run<T>(fn: () => Promise<T>): Promise<T | undefined>;
} {
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const run = useCallback(async <T>(fn: () => Promise<T>): Promise<T | undefined> => {
    // Defence against two events in one tick, before React has re-rendered the pending state.
    if (locked.current) return undefined;
    locked.current = true;
    setPending(true);
    try {
      return await fn();
    } finally {
      locked.current = false;
      if (alive.current) setPending(false);
    }
  }, []);
  return { pending, run };
}
