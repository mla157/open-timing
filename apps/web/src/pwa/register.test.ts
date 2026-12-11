import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  dismissOfflineReady,
  getPwaState,
  notifyOfflineReady,
  notifyUpdateReady,
  registerServiceWorker,
  resetPwaState,
  subscribePwa,
  updateApp,
} from './register';

/** A stand-in for `workbox-window`: records listeners and lets the test fire its events. */
const fake = vi.hoisted(() => {
  interface FakeWorkboxInstance {
    url: string;
    handlers: Map<string, (event?: { isUpdate?: boolean }) => void>;
    messageSkipWaiting: ReturnType<typeof vi.fn>;
    register: ReturnType<typeof vi.fn>;
    emit(event: string, payload?: { isUpdate?: boolean }): void;
  }
  const instances: FakeWorkboxInstance[] = [];
  let registration: { update: () => void } | undefined;
  class FakeWorkbox {
    readonly handlers = new Map<string, (event?: { isUpdate?: boolean }) => void>();
    readonly messageSkipWaiting = vi.fn(() => undefined);
    readonly register = vi.fn(() => Promise.resolve(registration));
    constructor(readonly url: string) {
      instances.push(this as unknown as FakeWorkboxInstance);
    }
    addEventListener(event: string, handler: (e?: { isUpdate?: boolean }) => void): void {
      this.handlers.set(event, handler);
    }
    emit(event: string, payload?: { isUpdate?: boolean }): void {
      this.handlers.get(event)?.(payload);
    }
  }
  return {
    instances,
    FakeWorkbox,
    setRegistration(value: { update: () => void } | undefined): void {
      registration = value;
    },
    reset(): void {
      instances.length = 0;
      registration = undefined;
    },
  };
});

vi.mock('workbox-window', () => ({ Workbox: fake.FakeWorkbox }));

const OFFLINE_SEEN_KEY = 'open-timing.offlineReadySeen';
const HOUR_MS = 60 * 60 * 1000;

function stubServiceWorkerSupported(): void {
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {},
  });
}

beforeEach(() => {
  resetPwaState();
  fake.reset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetPwaState();
});

describe('pwa state notices', () => {
  it('notifies subscribers, applies an update only on request and resets cleanly', () => {
    const seen: boolean[] = [];
    const unsubscribe = subscribePwa(() => {
      seen.push(getPwaState().updateReady);
    });
    const apply = vi.fn();
    notifyUpdateReady(apply);
    expect(getPwaState()).toEqual({ updateReady: true, offlineReady: false });
    expect(seen).toEqual([true]);
    expect(apply).not.toHaveBeenCalled();

    updateApp();
    expect(apply).toHaveBeenCalledTimes(1);

    unsubscribe();
    resetPwaState();
    expect(getPwaState()).toEqual({ updateReady: false, offlineReady: false });
    expect(seen).toEqual([true]);
    updateApp();
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('shows "offline ready" once per device and remembers the dismissal', () => {
    notifyOfflineReady();
    expect(getPwaState().offlineReady).toBe(true);

    dismissOfflineReady();
    expect(getPwaState().offlineReady).toBe(false);
    expect(localStorage.getItem(OFFLINE_SEEN_KEY)).toBe('1');

    resetPwaState();
    notifyOfflineReady();
    expect(getPwaState().offlineReady).toBe(false);
  });

  it('still shows the notices when storage is unavailable (private mode)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    notifyOfflineReady();
    expect(getPwaState().offlineReady).toBe(true);
    expect(() => dismissOfflineReady()).not.toThrow();
    expect(getPwaState().offlineReady).toBe(false);
  });
});

describe('registerServiceWorker', () => {
  it('does nothing where service workers are not supported', () => {
    // jsdom has no `navigator.serviceWorker`.
    expect('serviceWorker' in navigator).toBe(false);
    registerServiceWorker();
    expect(fake.instances).toHaveLength(0);
  });

  it('asks workbox for the given URL and announces a waiting version, applying it only on request', () => {
    stubServiceWorkerSupported();
    registerServiceWorker('/custom-sw.js');
    const workbox = fake.instances[0];
    expect(workbox?.url).toBe('/custom-sw.js');
    expect(workbox?.register).toHaveBeenCalledTimes(1);
    expect(getPwaState().updateReady).toBe(false);

    const reload = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { ...originalLocation, reload },
    });
    try {
      workbox?.emit('waiting');
      expect(getPwaState().updateReady).toBe(true);
      expect(workbox?.messageSkipWaiting).not.toHaveBeenCalled();

      updateApp();
      expect(workbox?.messageSkipWaiting).toHaveBeenCalledTimes(1);
      expect(reload).not.toHaveBeenCalled();

      workbox?.emit('controlling');
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        writable: true,
        value: originalLocation,
      });
    }
  });

  it('announces "offline ready" after a first install, but not after an update install', () => {
    stubServiceWorkerSupported();
    registerServiceWorker();
    fake.instances[0]?.emit('installed', { isUpdate: true });
    expect(getPwaState().offlineReady).toBe(false);

    fake.instances[0]?.emit('installed', { isUpdate: false });
    expect(getPwaState().offlineReady).toBe(true);
  });

  it('checks for a new version every hour once registered', async () => {
    vi.useFakeTimers();
    stubServiceWorkerSupported();
    const update = vi.fn(() => undefined);
    fake.setRegistration({ update: update as () => void });
    registerServiceWorker();
    await vi.advanceTimersByTimeAsync(0);

    expect(update).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(update).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(HOUR_MS);
    expect(update).toHaveBeenCalledTimes(2);
  });

  it('schedules no update check when the registration comes back empty', async () => {
    vi.useFakeTimers();
    stubServiceWorkerSupported();
    registerServiceWorker();
    await vi.advanceTimersByTimeAsync(2 * HOUR_MS);
    expect(fake.instances[0]?.register).toHaveBeenCalledTimes(1);
  });
});
