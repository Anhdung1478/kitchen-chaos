import { useCallback, useEffect, useRef, useState } from "react";
import { api, type ApiClient } from "../../net/api";
import type { MatchHistoryEntry } from "../../net/protocol";

export interface HistoryState {
  items: readonly MatchHistoryEntry[];
  /** "loading" covers the first page and every later page; "done" means the cursor ran out. */
  status: "loading" | "idle" | "error" | "done";
  loadMore(): void;
  retry(): void;
}

const DEFAULT_PAGE_SIZE = 20;

/** Pages of the player's match history, newest first. The cursor is opaque and passed back unchanged. */
export function useMatchHistory(
  pageSize: number = DEFAULT_PAGE_SIZE,
  client: Pick<ApiClient, "listMatches"> = api,
): HistoryState {
  const [items, setItems] = useState<readonly MatchHistoryEntry[]>([]);
  const [status, setStatus] = useState<HistoryState["status"]>("loading");
  /** The cursor of the next page (undefined = the first page; null = no more pages). */
  const next = useRef<string | null | undefined>(undefined);
  /** Bumped on every request and on unmount: a response of an older request is ignored. */
  const generation = useRef(0);
  /** The latest client, so a caller passing a fresh object every render does not restart the load. */
  const clientRef = useRef(client);

  const fetchPage = useCallback(
    async function fetchPage(cursor: string | undefined): Promise<void> {
      const mine = ++generation.current;
      const result = await clientRef.current.listMatches({
        limit: pageSize,
        ...(cursor === undefined ? {} : { cursor }),
      });
      if (mine !== generation.current) return;
      if (!result.ok) {
        if (cursor !== undefined && result.status === 400 && result.fields.cursor === "invalid") {
          // The cursor is no good any more: start again from the newest match.
          next.current = undefined;
          setItems([]);
          setStatus("loading");
          await fetchPage(undefined);
          return;
        }
        setStatus("error");
        return;
      }
      const { matches, nextCursor } = result.data;
      next.current = nextCursor;
      setItems((previous) => {
        if (cursor === undefined) return matches;
        const known = new Set(previous.map((m) => m.matchId));
        return [...previous, ...matches.filter((m) => !known.has(m.matchId))];
      });
      setStatus(nextCursor === null ? "done" : "idle");
    },
    [pageSize],
  );

  useEffect(() => {
    clientRef.current = client;
  }, [client]);

  useEffect(() => {
    void fetchPage(undefined);
    return () => {
      generation.current += 1;
    };
  }, [fetchPage]);

  const loadMore = useCallback(() => {
    if (status !== "idle" || typeof next.current !== "string") return;
    setStatus("loading");
    void fetchPage(next.current);
  }, [status, fetchPage]);

  const retry = useCallback(() => {
    if (status !== "error") return;
    setStatus("loading");
    void fetchPage(next.current ?? undefined);
  }, [status, fetchPage]);

  return { items, status, loadMore, retry };
}
