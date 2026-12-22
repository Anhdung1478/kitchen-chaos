// Test-only: a real MatchRuntime (starter kitchen by default), a scripted clock and no socket.
import { DEFAULT_BINDINGS } from "../../game/bindings";
import { InputSampler } from "../../game/inputSampler";
import { MatchRuntime } from "../../game/runtime";
import { makeMatchStart, TEST_USER_IDS } from "../../game/testing/snapshots";
import type { PlayerCount } from "../../net/protocol";

export interface TestRuntime {
  runtime: MatchRuntime;
  /** The clock the runtime reads, in milliseconds. */
  now: { t: number };
  dispose(): void;
}

export function makeTestRuntime(
  opts: { playerCount?: PlayerCount; matchId?: string; levelId?: string } = {},
): TestRuntime {
  const now = { t: 1000 };
  const start = makeMatchStart({
    playerCount: opts.playerCount ?? 2,
    ...(opts.levelId === undefined ? {} : { levelId: opts.levelId }),
  });
  const sampler = new InputSampler({ target: window, doc: document, bindings: DEFAULT_BINDINGS });
  const runtime = new MatchRuntime({
    start: { ...start, matchId: opts.matchId ?? start.matchId },
    myUserId: TEST_USER_IDS[0],
    sampler,
    send: () => undefined,
    isConnected: () => true,
    requestResync: () => undefined,
    nowMs: () => now.t,
  });
  return {
    runtime,
    now,
    dispose() {
      runtime.dispose();
      sampler.detach();
    },
  };
}
