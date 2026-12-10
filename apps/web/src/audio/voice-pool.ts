export interface VoicePool<T> {
  /** Adds (or replaces, as the newest) an entry; over the cap, the oldest is removed and released first. */
  add(id: string, t: T): void;
  /** Removes an entry without releasing it. Unknown ids are ignored. */
  remove(id: string): void;
  size(): number;
  /** Ids, oldest first. */
  ids(): string[];
}

export function createVoicePool<T>(max: number, release: (t: T) => void): VoicePool<T> {
  if (!(max >= 1)) throw new RangeError(`voice pool cap must be at least 1, got ${max}`);
  const entries = new Map<string, T>();

  return {
    add(id, t) {
      entries.delete(id);
      while (entries.size >= max) {
        const oldest = entries.entries().next().value;
        if (!oldest) break;
        entries.delete(oldest[0]);
        release(oldest[1]);
      }
      entries.set(id, t);
    },
    remove(id) {
      entries.delete(id);
    },
    size: () => entries.size,
    ids: () => [...entries.keys()],
  };
}
