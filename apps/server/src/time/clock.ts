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
