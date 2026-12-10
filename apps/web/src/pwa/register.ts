import { Workbox } from 'workbox-window';

export interface PwaState {
  /** A new version is installed and waits for the user's consent. */
  updateReady: boolean;
  /** The app shell is cached for the first time: the app now starts without a network. */
  offlineReady: boolean;
}

let state: PwaState = { updateReady: false, offlineReady: false };
let applyUpdate: (() => void) | undefined;
const listeners = new Set<() => void>();

/**
 * "Offline ready" is remembered per device, so the banner shows once and not on every visit.
 * Storage can be unavailable (private mode): then the banner shows again, which is fine.
 */
const OFFLINE_SEEN_KEY = 'open-timing.offlineReadySeen';

function offlineReadySeen(): boolean {
  try {
    return globalThis.localStorage?.getItem(OFFLINE_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

function markOfflineReadySeen(): void {
  try {
    globalThis.localStorage?.setItem(OFFLINE_SEEN_KEY, '1');
  } catch {
    // Without storage the banner simply shows again next time.
  }
}

function setState(next: Partial<PwaState>): void {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

/** For `useSyncExternalStore`. */
export function subscribePwa(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getPwaState(): PwaState {
  return state;
}

/** Activates the waiting version; the page reloads once it has taken control. */
export function updateApp(): void {
  applyUpdate?.();
}

export function dismissOfflineReady(): void {
  markOfflineReadySeen();
  setState({ offlineReady: false });
}

/** Reports a waiting version (used by the registration and by tests). */
export function notifyUpdateReady(apply: () => void): void {
  applyUpdate = apply;
  setState({ updateReady: true });
}

export function notifyOfflineReady(): void {
  if (!offlineReadySeen()) setState({ offlineReady: true });
}

/** Forgets any pending notice. For tests, which share the module state. */
export function resetPwaState(): void {
  applyUpdate = undefined;
  setState({ updateReady: false, offlineReady: false });
}

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Registers the service worker that caches the app shell (see workbox-options.ts). A new version
 * is installed in the background and only activated when the user accepts it, so an update cannot
 * reload a timekeeping view in the middle of an event. A tab that stays open for a long time
 * looks for a new version every hour.
 */
export function registerServiceWorker(url = '/sw.js'): void {
  if (!('serviceWorker' in navigator)) return;
  const workbox = new Workbox(url);
  workbox.addEventListener('waiting', () => {
    notifyUpdateReady(() => {
      workbox.addEventListener('controlling', () => {
        window.location.reload();
      });
      workbox.messageSkipWaiting();
    });
  });
  workbox.addEventListener('installed', (event) => {
    if (event.isUpdate !== true) notifyOfflineReady();
  });
  void workbox.register().then((registration) => {
    if (registration === undefined) return;
    window.setInterval(() => {
      void registration.update();
    }, UPDATE_CHECK_INTERVAL_MS);
  });
}
