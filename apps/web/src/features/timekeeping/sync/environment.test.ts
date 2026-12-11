import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserEnvironment, createTimers } from './environment';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('createTimers', () => {
  it('fires callbacks after their delay and only once', () => {
    vi.useFakeTimers();
    const timers = createTimers();
    const fired = vi.fn();
    const id = timers.setTimeout(fired, 100);

    vi.advanceTimersByTime(99);
    expect(fired).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fired).toHaveBeenCalledTimes(1);
    // A fired timer forgets itself: clearing it afterwards changes nothing.
    timers.clearTimeout(id);
    vi.advanceTimersByTime(1_000);
    expect(fired).toHaveBeenCalledTimes(1);
  });

  it('never fires a cleared timer, and ignores unknown ids', () => {
    vi.useFakeTimers();
    const timers = createTimers();
    const fired = vi.fn();
    const id = timers.setTimeout(fired, 50);
    timers.clearTimeout(id);
    timers.clearTimeout(9999);
    vi.advanceTimersByTime(500);
    expect(fired).not.toHaveBeenCalled();
  });

  it('treats a negative delay as zero instead of scheduling in the past', () => {
    vi.useFakeTimers();
    const timers = createTimers();
    const fired = vi.fn();
    timers.setTimeout(fired, -250);
    vi.advanceTimersByTime(0);
    expect(fired).toHaveBeenCalledTimes(1);
  });

  it('gives every timer its own id, so clearing one keeps the other', () => {
    vi.useFakeTimers();
    const timers = createTimers();
    const first = vi.fn();
    const second = vi.fn();
    const firstId = timers.setTimeout(first, 10);
    const secondId = timers.setTimeout(second, 10);
    expect(firstId).not.toBe(secondId);
    timers.clearTimeout(firstId);
    vi.advanceTimersByTime(10);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('browserEnvironment', () => {
  it('reads the wall clock, the monotonic clock, random and record identifiers', () => {
    const env = browserEnvironment();
    expect(env.now()).toBeGreaterThan(0);
    const mono = env.monotonicNow();
    expect(typeof mono).toBe('number');
    expect(env.monotonicNow()).toBeGreaterThanOrEqual(mono);
    for (let i = 0; i < 20; i += 1) {
      const value = env.random();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
    expect(env.newId()).not.toBe(env.newId());
  });

  it('reports the online state of the browser and follows its events until unsubscribed', () => {
    const env = browserEnvironment();
    const onlineNow = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(env.online.isOnline()).toBe(false);
    onlineNow.mockReturnValue(true);
    expect(env.online.isOnline()).toBe(true);

    let calls = 0;
    const unsubscribe = env.online.subscribe(() => {
      calls += 1;
    });
    window.dispatchEvent(new Event('offline'));
    window.dispatchEvent(new Event('online'));
    expect(calls).toBe(2);

    unsubscribe();
    window.dispatchEvent(new Event('online'));
    expect(calls).toBe(2);
  });

  it('wakes on pageshow and on becoming visible again, but not while hidden', () => {
    const env = browserEnvironment();
    const wake = vi.fn();
    const unsubscribe = env.onWake(wake);

    window.dispatchEvent(new Event('pageshow'));
    expect(wake).toHaveBeenCalledTimes(1);

    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(wake).toHaveBeenCalledTimes(1);

    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(wake).toHaveBeenCalledTimes(2);

    unsubscribe();
    window.dispatchEvent(new Event('pageshow'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(wake).toHaveBeenCalledTimes(2);
  });
});
