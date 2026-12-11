import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api';
import { createFakeApi } from '../../test/fake-api';
import { FakeEventSource, installFakeEventSource } from '../timekeeping/test-fixtures';
import { SCOREBOARD_RELOAD_DEBOUNCE_MS, useScoreboardStream } from './use-scoreboard-stream';

function wrapper({ children }: { children: ReactNode }) {
  const fake = createFakeApi({});
  return <ApiProvider api={fake.api}>{children}</ApiProvider>;
}

beforeEach(() => {
  installFakeEventSource();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useScoreboardStream (roadmap 2.6)', () => {
  it('reports “lost” where EventSource does not exist, so the poll keeps the board current', () => {
    vi.stubGlobal('EventSource', undefined);
    const onResultsUpdated = vi.fn();
    const hook = renderHook(() => useScoreboardStream('e1', onResultsUpdated), { wrapper });
    expect(hook.result.current).toBe('lost');
    expect(FakeEventSource.instances).toHaveLength(0);
    hook.unmount();
  });

  it('goes from connecting to open, and to lost when the stream breaks', async () => {
    const hook = renderHook(() => useScoreboardStream('e1', vi.fn()), { wrapper });
    expect(hook.result.current).toBe('connecting');
    expect(FakeEventSource.last?.url).toBe('/api/events/e1/stream');

    await FakeEventSource.last?.emit('open');
    expect(hook.result.current).toBe('open');

    await FakeEventSource.last?.emit('error');
    expect(hook.result.current).toBe('lost');
    hook.unmount();
  });

  it('collapses a burst of results.updated events into one reload after the debounce', async () => {
    vi.useFakeTimers();
    const onResultsUpdated = vi.fn();
    const hook = renderHook(() => useScoreboardStream('e1', onResultsUpdated), { wrapper });

    await FakeEventSource.last?.emit('results.updated', { eventId: 'e1' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SCOREBOARD_RELOAD_DEBOUNCE_MS - 1);
    });
    expect(onResultsUpdated).not.toHaveBeenCalled();

    // A second event pushes the reload out; the burst still reloads only once.
    await FakeEventSource.last?.emit('results.updated', { eventId: 'e1' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SCOREBOARD_RELOAD_DEBOUNCE_MS - 1);
    });
    expect(onResultsUpdated).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(onResultsUpdated).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it('calls the latest callback after a rerender, not the one from mounting', async () => {
    vi.useFakeTimers();
    const first = vi.fn();
    const second = vi.fn();
    const hook = renderHook(
      ({ callback }: { callback: () => void }) => useScoreboardStream('e1', callback),
      { wrapper, initialProps: { callback: first } },
    );

    hook.rerender({ callback: second });
    await FakeEventSource.last?.emit('results.updated', { eventId: 'e1' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SCOREBOARD_RELOAD_DEBOUNCE_MS);
    });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    hook.unmount();
  });

  it('closes the stream and drops a pending reload on unmount', async () => {
    vi.useFakeTimers();
    const onResultsUpdated = vi.fn();
    const hook = renderHook(() => useScoreboardStream('e1', onResultsUpdated), { wrapper });

    await FakeEventSource.last?.emit('results.updated', { eventId: 'e1' });
    hook.unmount();
    expect(FakeEventSource.last?.closed).toBe(true);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * SCOREBOARD_RELOAD_DEBOUNCE_MS);
    });
    expect(onResultsUpdated).not.toHaveBeenCalled();
  });
});
