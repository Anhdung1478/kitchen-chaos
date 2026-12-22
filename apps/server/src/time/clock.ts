export interface TimerHandle {
  readonly id: number;
}

export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
  setInterval(fn: () => void, ms: number): TimerHandle;
  clearInterval(handle: TimerHandle): void;
}

const nodeTimers = new Map<number, NodeJS.Timeout>();
let nextId = 1;

function track(timer: NodeJS.Timeout): TimerHandle {
  const id = nextId++;
  nodeTimers.set(id, timer);
  return { id };
}

function untrack(handle: TimerHandle): void {
  const timer = nodeTimers.get(handle.id);
  if (timer !== undefined) {
    clearTimeout(timer);
    nodeTimers.delete(handle.id);
  }
}

export const systemClock: Clock = {
  now: () => Date.now(),
  setTimeout(fn, ms) {
    const handle = track(
      setTimeout(() => {
        nodeTimers.delete(handle.id);
        fn();
      }, ms),
    );
    return handle;
  },
  clearTimeout: untrack,
  setInterval: (fn, ms) => track(setInterval(fn, ms)),
  clearInterval: untrack,
};

/**
 * Runs `fn` when the event loop has gone round once: after the input that has already arrived. This
 * is an order, not a time, so it is no part of `Clock` and runs for real under a `ManualClock` too.
 */
export function onNextTurn(fn: () => void): void {
  setImmediate(fn);
}
