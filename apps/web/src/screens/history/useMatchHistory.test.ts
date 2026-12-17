import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ApiClient, ApiResult } from "../../net/api";
import type { MatchHistoryEntry, MatchHistoryResponse } from "../../net/protocol";
import { useMatchHistory } from "./useMatchHistory";

function entry(n: number): MatchHistoryEntry {
  return {
    matchId: `m-${n}`,
    levelId: "starter-kitchen",
    playerCount: 2,
    startedAt: "2026-12-01T10:00:00.000Z",
    endedAt: "2026-12-01T10:05:00.000Z",
    finalScore: n,
    stars: 1,
    ordersCompleted: 1,
    ordersFailed: 0,
    tipsTotal: 0,
    bestCombo: 1,
    slot: 0,
    chefId: "tomato",
    personalBest: false,
    stats: {} as MatchHistoryEntry["stats"],
    players: [],
  };
}

const page = (from: number, count: number, nextCursor: string | null): MatchHistoryResponse => ({
  matches: Array.from({ length: count }, (_, i) => entry(from + i)),
  nextCursor,
});
const ok = (data: MatchHistoryResponse): ApiResult<MatchHistoryResponse> => ({ ok: true, data });
const fail = (
  status: number,
  code: string,
  fields: Record<string, string> = {},
): ApiResult<MatchHistoryResponse> => ({ ok: false, status, code, fields });

function fake(...results: ApiResult<MatchHistoryResponse>[]) {
  const listMatches = vi.fn<ApiClient["listMatches"]>();
  for (const r of results) listMatches.mockResolvedValueOnce(r);
  return listMatches;
}

describe("useMatchHistory", () => {
  it("loads the first page (20 items and a cursor) and is idle", async () => {
    const listMatches = fake(ok(page(0, 20, "c1")));
    const { result } = renderHook(() => useMatchHistory(20, { listMatches }));
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("idle"));
    expect(result.current.items).toHaveLength(20);
    expect(listMatches).toHaveBeenCalledWith({ limit: 20 });
  });

  it("loadMore appends the next page by its cursor", async () => {
    const listMatches = fake(ok(page(0, 20, "c1")), ok(page(20, 20, "c2")));
    const { result } = renderHook(() => useMatchHistory(20, { listMatches }));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.loadMore());
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("idle"));
    expect(result.current.items).toHaveLength(40);
    expect(listMatches).toHaveBeenLastCalledWith({ limit: 20, cursor: "c1" });
  });

  it("drops a match id that two pages share", async () => {
    const listMatches = fake(ok(page(0, 20, "c1")), ok(page(19, 5, null)));
    const { result } = renderHook(() => useMatchHistory(20, { listMatches }));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.status).toBe("done"));
    expect(result.current.items).toHaveLength(24);
    expect(new Set(result.current.items.map((m) => m.matchId)).size).toBe(24);
  });

  it("is done when nextCursor is null, and loadMore then asks for nothing", async () => {
    const listMatches = fake(ok(page(0, 3, null)));
    const { result } = renderHook(() => useMatchHistory(20, { listMatches }));
    await waitFor(() => expect(result.current.status).toBe("done"));
    act(() => result.current.loadMore());
    expect(listMatches).toHaveBeenCalledTimes(1);
  });

  it("a failure is an error and retry asks for the same cursor again", async () => {
    const listMatches = fake(ok(page(0, 20, "c1")), fail(500, "internal"), ok(page(20, 20, null)));
    const { result } = renderHook(() => useMatchHistory(20, { listMatches }));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.items).toHaveLength(20);
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe("done"));
    expect(result.current.items).toHaveLength(40);
    expect(listMatches).toHaveBeenNthCalledWith(2, { limit: 20, cursor: "c1" });
    expect(listMatches).toHaveBeenNthCalledWith(3, { limit: 20, cursor: "c1" });
  });

  it("a failed first page can be retried", async () => {
    const listMatches = fake(fail(0, "network"), ok(page(0, 2, null)));
    const { result } = renderHook(() => useMatchHistory(20, { listMatches }));
    await waitFor(() => expect(result.current.status).toBe("error"));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe("done"));
    expect(result.current.items).toHaveLength(2);
    expect(listMatches).toHaveBeenNthCalledWith(2, { limit: 20 });
  });

  it("an invalid cursor reloads the first page", async () => {
    const listMatches = fake(
      ok(page(0, 20, "stale")),
      fail(400, "validation", { cursor: "invalid" }),
      ok(page(100, 4, null)),
    );
    const { result } = renderHook(() => useMatchHistory(20, { listMatches }));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.status).toBe("done"));
    expect(result.current.items.map((m) => m.matchId)).toEqual([
      "m-100",
      "m-101",
      "m-102",
      "m-103",
    ]);
    expect(listMatches).toHaveBeenLastCalledWith({ limit: 20 });
  });

  it("a response after unmount starts nothing and updates nothing", async () => {
    let resolve: (r: ApiResult<MatchHistoryResponse>) => void = () => undefined;
    const listMatches = vi
      .fn<ApiClient["listMatches"]>()
      .mockResolvedValueOnce(ok(page(0, 20, "c1")))
      .mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { result, unmount } = renderHook(() => useMatchHistory(20, { listMatches }));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.loadMore());
    unmount();
    // Without the guard an invalid cursor would restart from the first page (a third request).
    resolve(fail(400, "validation", { cursor: "invalid" }));
    await new Promise((r) => setTimeout(r, 0));
    expect(listMatches).toHaveBeenCalledTimes(2);
    expect(errors).not.toHaveBeenCalled();
  });

  it("an answer of a request that a newer one replaced is dropped", async () => {
    const resolvers: ((r: ApiResult<MatchHistoryResponse>) => void)[] = [];
    const listMatches = vi.fn<ApiClient["listMatches"]>(
      () => new Promise<ApiResult<MatchHistoryResponse>>((r) => resolvers.push(r)),
    );
    const { result, rerender } = renderHook(({ size }) => useMatchHistory(size, { listMatches }), {
      initialProps: { size: 20 },
    });
    rerender({ size: 10 });
    await waitFor(() => expect(resolvers).toHaveLength(2));
    resolvers[1]?.(ok(page(0, 2, null)));
    await waitFor(() => expect(result.current.status).toBe("done"));
    resolvers[0]?.(ok(page(50, 5, "late")));
    await new Promise((r) => setTimeout(r, 0));
    expect(result.current.items).toHaveLength(2);
    expect(result.current.status).toBe("done");
  });

  it("loadMore while a page is loading makes no second request and loses nothing", async () => {
    let resolve: (r: ApiResult<MatchHistoryResponse>) => void = () => undefined;
    const listMatches = vi
      .fn<ApiClient["listMatches"]>()
      .mockResolvedValueOnce(ok(page(0, 20, "c1")))
      .mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    const { result } = renderHook(() => useMatchHistory(20, { listMatches }));
    await waitFor(() => expect(result.current.status).toBe("idle"));
    act(() => result.current.loadMore());
    act(() => result.current.loadMore());
    act(() => result.current.loadMore());
    expect(listMatches).toHaveBeenCalledTimes(2);
    resolve(ok(page(20, 5, null)));
    await waitFor(() => expect(result.current.status).toBe("done"));
    expect(result.current.items).toHaveLength(25);
  });
});
