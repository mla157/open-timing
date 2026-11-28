import { newRecordIdentifier } from './ids';
import type { OnlineSource, SyncEnvironment, Timers } from './types';

/** `setTimeout` with plain numeric ids, so fakes and the browser share one type. */
export function createTimers(): Timers {
  let next = 1;
  const handles = new Map<number, ReturnType<typeof setTimeout>>();
  return {
    setTimeout(callback, delayMs) {
      const id = next;
      next += 1;
      handles.set(
        id,
        setTimeout(
          () => {
            handles.delete(id);
            callback();
          },
          Math.max(0, delayMs),
        ),
      );
      return id;
    },
    clearTimeout(id) {
      const handle = handles.get(id);
      if (handle === undefined) return;
      clearTimeout(handle);
      handles.delete(id);
    },
  };
}

function browserOnlineSource(): OnlineSource {
  return {
    isOnline: () => (typeof navigator === 'undefined' ? true : navigator.onLine),
    subscribe(listener) {
      window.addEventListener('online', listener);
      window.addEventListener('offline', listener);
      return () => {
        window.removeEventListener('online', listener);
        window.removeEventListener('offline', listener);
      };
    },
  };
}

function browserWake(listener: () => void): () => void {
  const onVisibility = () => {
    if (document.visibilityState === 'visible') listener();
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pageshow', listener);
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pageshow', listener);
  };
}

/** The environment of the running app: `Date.now`, `performance.now`, DOM events. */
export function browserEnvironment(): SyncEnvironment {
  return {
    now: () => Date.now(),
    monotonicNow: () => performance.now(),
    timers: createTimers(),
    online: browserOnlineSource(),
    onWake: browserWake,
    newId: newRecordIdentifier,
    random: () => Math.random(),
  };
}
