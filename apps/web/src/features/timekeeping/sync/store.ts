/**
 * A minimal observable state holder. `get()` returns the same object until `set` changes
 * something, which is what React's `useSyncExternalStore` needs.
 */
export interface Store<T extends object> {
  get(): T;
  /** Merges `patch`. Does nothing, and notifies nobody, when no value changes. */
  set(patch: Partial<T>): void;
  subscribe(listener: () => void): () => void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set(patch) {
      const keys = Object.keys(patch) as (keyof T)[];
      if (keys.every((key) => Object.is(state[key], patch[key]))) return;
      state = { ...state, ...patch };
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
