import { describe, expect, it, vi } from 'vitest';
import { ApiError, type ClockOffsetSample } from '../../../api';
import {
  createClockSync,
  DEFAULT_MEASURE_INTERVAL_MS,
  MAX_MEASURE_INTERVAL_MS,
  type ClockOffsetApi,
  type ClockSyncOptions,
} from './clock-sync-client';
import { createTestEnvironment, FakeServer, settle } from './test-support';

function setup(
  options: Partial<Pick<ClockSyncOptions, 'syncThresholdMs' | 'intervalMs' | 'onAttempt'>> & {
    serverOffsetMs?: number;
    latencyMs?: number;
    api?: (server: FakeServer, env: ReturnType<typeof createTestEnvironment>) => ClockOffsetApi;
  } = {},
) {
  const env = createTestEnvironment();
  const server = new FakeServer({
    env,
    ...(options.serverOffsetMs !== undefined ? { serverOffsetMs: options.serverOffsetMs } : {}),
    ...(options.latencyMs !== undefined ? { latencyMs: options.latencyMs } : {}),
  });
  /** Device time of every request, to check the spacing of the measurements. */
  const requestTimes: number[] = [];
  const api: ClockOffsetApi = options.api?.(server, env) ?? {
    clockOffset: () => {
      requestTimes.push(env.monotonicMs);
      return server.clockOffset();
    },
  };
  const clock = createClockSync({
    eventId: 'e1',
    api,
    env,
    ...(options.syncThresholdMs !== undefined ? { syncThresholdMs: options.syncThresholdMs } : {}),
    ...(options.intervalMs !== undefined ? { intervalMs: options.intervalMs } : {}),
    ...(options.onAttempt !== undefined ? { onAttempt: options.onAttempt } : {}),
  });
  return { env, server, clock, requestTimes };
}

describe('measuring the offset (Req 18.4)', () => {
  it('has no measurement and warns "not synchronized" until one succeeds (Req 18.9)', () => {
    const { clock } = setup();
    expect(clock.current()).toBeNull();
    expect(clock.getState()).toMatchObject({
      measurement: null,
      lastSuccessAtMs: null,
      warnings: ['not-synchronized'],
      syncThresholdMs: 100,
    });
  });

  it('measures at the start: offset = server minus device, uncertainty = half the network time', async () => {
    const { clock, env, server } = setup({ serverOffsetMs: 250, latencyMs: 20 });
    server.processingMs = 7; // time on the server is not network time
    clock.start();
    await settle();
    expect(clock.current()).toEqual({ offsetMs: 250, uncertaintyMs: 20 });
    expect(clock.getState()).toMatchObject({
      measuring: false,
      failure: null,
      lastSuccessAtMs: env.wallMs,
    });
    clock.stop();
  });

  it('rounds like the domain function for an odd round trip', async () => {
    const { clock, server } = setup({ serverOffsetMs: -1000, latencyMs: 5 });
    server.processingMs = 1;
    clock.start();
    await settle();
    expect(clock.current()).toEqual({ offsetMs: -1000, uncertaintyMs: 5 });
    clock.stop();
  });

  it('times the round trip with the monotonic timer, so a clock adjustment in flight does not matter', async () => {
    const { clock, env } = setup({
      api: (_server, e) => ({
        clockOffset: () => {
          e.tick(10); // 10 ms pass; the server answers with its time
          const serverReceivedMs = e.wallMs + 5;
          e.setWall(e.wallMs + 3_600_000); // the device clock is set forward by an hour
          return Promise.resolve({ serverReceivedMs, serverSentMs: serverReceivedMs });
        },
      }),
    });
    clock.start();
    await settle();
    // The round trip lasted 10 ms by the monotonic timer: uncertainty 5.
    expect(clock.current()?.uncertaintyMs).toBe(5);
    expect(env.wallMs).toBeGreaterThan(3_600_000);
    clock.stop();
  });

  it('measures again every interval, never more than 60 seconds apart', async () => {
    const { clock, env, requestTimes } = setup();
    clock.start();
    await env.advance(10 * 60_000);
    clock.stop();
    expect(requestTimes.length).toBeGreaterThanOrEqual((10 * 60_000) / MAX_MEASURE_INTERVAL_MS);
    const gaps = requestTimes.slice(1).map((t, i) => t - (requestTimes[i] ?? 0));
    expect(Math.max(...gaps)).toBeLessThanOrEqual(MAX_MEASURE_INTERVAL_MS);
    expect(gaps.every((g) => g === DEFAULT_MEASURE_INTERVAL_MS)).toBe(true);
  });

  it('counts the interval from the start of a measurement, also when the answer is slow', async () => {
    const { clock, env, requestTimes } = setup({ latencyMs: 1000 });
    clock.start();
    await env.advance(5 * DEFAULT_MEASURE_INTERVAL_MS);
    clock.stop();
    const gaps = requestTimes.slice(1).map((t, i) => t - (requestTimes[i] ?? 0));
    expect(gaps.length).toBeGreaterThan(3);
    expect(gaps.every((g) => g === DEFAULT_MEASURE_INTERVAL_MS)).toBe(true);
  });

  it('never waits longer than 60 seconds, whatever interval is configured', async () => {
    const { clock, env, requestTimes } = setup({ intervalMs: 600_000 });
    clock.start();
    await env.advance(5 * 60_000);
    clock.stop();
    const gaps = requestTimes.slice(1).map((t, i) => t - (requestTimes[i] ?? 0));
    expect(gaps.length).toBeGreaterThanOrEqual(4);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(MAX_MEASURE_INTERVAL_MS);
  });

  it('applies the latest successful measurement, even when it is less precise', async () => {
    const { clock, env, server } = setup({ serverOffsetMs: 40, latencyMs: 4 });
    clock.start();
    await settle();
    expect(clock.current()).toEqual({ offsetMs: 40, uncertaintyMs: 4 });

    server.serverOffsetMs = 55;
    server.latencyMs = 30;
    await env.advance(DEFAULT_MEASURE_INTERVAL_MS);
    expect(clock.current()).toEqual({ offsetMs: 55, uncertaintyMs: 30 });
    clock.stop();
  });

  it('measureNow measures at once, and a second call shares the running measurement', async () => {
    const { clock, server } = setup({ serverOffsetMs: 10, latencyMs: 2 });
    const first = clock.measureNow();
    const second = clock.measureNow();
    expect(second).toBe(first);
    const attempt = await first;
    expect(attempt).toEqual({ ok: true, measurement: { offsetMs: 10, uncertaintyMs: 2 } });
    expect(server.clockRequests).toBe(1);
  });

  it('start() twice and stop() are safe; stop cancels the schedule', async () => {
    const { clock, env, server } = setup();
    clock.start();
    clock.start();
    await settle();
    expect(server.clockRequests).toBe(1);
    clock.stop();
    expect(env.pendingTimers()).toBe(0);
    await env.advance(5 * 60_000);
    expect(server.clockRequests).toBe(1);
    // It can start again later.
    clock.start();
    await settle();
    expect(server.clockRequests).toBe(2);
    clock.stop();
  });

  it('ignores an answer that arrives after stop()', async () => {
    let answer!: (sample: ClockOffsetSample) => void;
    const { clock } = setup({
      api: () => ({
        clockOffset: () =>
          new Promise<ClockOffsetSample>((resolve) => {
            answer = resolve;
          }),
      }),
    });
    clock.start();
    await settle();
    expect(clock.getState().measuring).toBe(true);
    clock.stop();
    answer({ serverReceivedMs: 1, serverSentMs: 1 });
    await settle();
    expect(clock.current()).toBeNull();
    expect(clock.getState().measuring).toBe(false);
  });

  it('reports every attempt to the caller', async () => {
    const onAttempt = vi.fn();
    const { clock, server } = setup({ onAttempt });
    server.clockScript.push('ok', 'network');
    await clock.measureNow();
    await clock.measureNow();
    expect(onAttempt).toHaveBeenCalledTimes(2);
    expect(onAttempt.mock.calls[0]?.[0]).toMatchObject({ ok: true });
    expect(onAttempt.mock.calls[1]?.[0]).toMatchObject({ ok: false, failure: { status: 0 } });
  });
});

describe('failed measurements', () => {
  it('keeps the previous offset, records the failure and retries sooner than the interval', async () => {
    const { clock, env, server, requestTimes } = setup({ serverOffsetMs: 80, latencyMs: 6 });
    clock.start();
    await settle();
    const good = clock.current();
    const lastSuccessAtMs = clock.getState().lastSuccessAtMs;
    expect(good).toEqual({ offsetMs: 80, uncertaintyMs: 6 });

    server.clockScript.push('network', { status: 503 });
    await env.advance(DEFAULT_MEASURE_INTERVAL_MS); // regular measurement fails
    expect(clock.current()).toEqual(good);
    expect(clock.getState().failure).toMatchObject({ status: 0, code: 'network_error' });
    expect(clock.getState().lastSuccessAtMs).toBe(lastSuccessAtMs);

    const failedAt = requestTimes.length;
    await env.advance(2000); // first retry after 2 s: fails with 503
    expect(requestTimes.length).toBe(failedAt + 1);
    expect(clock.getState().failure).toMatchObject({ status: 503 });
    expect(clock.current()).toEqual(good);

    await env.advance(4000); // then 4 s: succeeds
    expect(clock.getState().failure).toBeNull();
    expect(clock.getState().lastSuccessAtMs).toBeGreaterThan(lastSuccessAtMs ?? 0);
    clock.stop();
  });

  it('retries a failed first measurement soon; the warning stays until it succeeds', async () => {
    const { clock, env, server } = setup();
    server.clockScript.push('network', 'network');
    clock.start();
    await settle();
    expect(clock.current()).toBeNull();
    expect(clock.getState().warnings).toEqual(['not-synchronized']);

    await env.advance(2000);
    expect(clock.current()).toBeNull();
    await env.advance(4000);
    expect(clock.current()).toEqual({ offsetMs: 0, uncertaintyMs: 5 });
    expect(clock.getState().warnings).toEqual([]);
    clock.stop();
  });

  it('keeps retrying with growing delays that stay within the interval', async () => {
    const { clock, env, server, requestTimes } = setup();
    for (let i = 0; i < 12; i += 1) server.clockScript.push('network');
    clock.start();
    await env.advance(10 * 60_000);
    clock.stop();
    const gaps = requestTimes.slice(1).map((t, i) => t - (requestTimes[i] ?? 0));
    // Backoff 2, 4, 8, 16 s after the end of each failed request (10 ms round trip).
    expect(gaps.slice(0, 4)).toEqual([2010, 4010, 8010, 16010]);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(MAX_MEASURE_INTERVAL_MS);
  });

  it('cancels a request that hangs and counts it as failed', async () => {
    const { clock, env } = setup({
      api: () => ({
        clockOffset: (_eventId, signal) =>
          new Promise<ClockOffsetSample>((_resolve, reject) => {
            signal?.addEventListener('abort', () => {
              reject(new DOMException('aborted', 'AbortError'));
            });
          }),
      }),
    });
    clock.start();
    await settle();
    expect(clock.getState().measuring).toBe(true);
    await env.advance(10_000);
    expect(clock.getState()).toMatchObject({
      measuring: false,
      measurement: null,
      failure: { status: 0, code: 'timeout' },
    });
    clock.stop();
  });

  it('reports an HTTP error with its status and code', async () => {
    const { clock } = setup({
      api: () => ({
        clockOffset: () => Promise.reject(new ApiError(401, 'unauthorized', 'Sign in.')),
      }),
    });
    const attempt = await clock.measureNow();
    expect(attempt).toEqual({
      ok: false,
      failure: { status: 401, code: 'unauthorized', message: 'Sign in.' },
    });
  });

  it('rejects an answer without usable timestamps', async () => {
    for (const answer of [undefined, {}, { serverReceivedMs: 'x', serverSentMs: 1 }]) {
      const { clock } = setup({
        api: () => ({ clockOffset: () => Promise.resolve(answer as unknown as ClockOffsetSample) }),
      });
      const attempt = await clock.measureNow();
      expect(attempt).toMatchObject({ ok: false, failure: { code: 'unexpected_response' } });
      expect(clock.current()).toBeNull();
    }
  });
});

describe('warnings (Req 18.7, 18.8, 18.10)', () => {
  it('warns when the offset exceeds the threshold of 100 ms', async () => {
    const { clock } = setup({ serverOffsetMs: 101, latencyMs: 5 });
    await clock.measureNow();
    expect(clock.getState().warnings).toEqual(['offset-exceeds-threshold']);
  });

  it('accepts an offset equal to the threshold', async () => {
    const { clock } = setup({ serverOffsetMs: -100, latencyMs: 5 });
    await clock.measureNow();
    expect(clock.getState().warnings).toEqual([]);
  });

  it('warns when the uncertainty exceeds the threshold', async () => {
    const { clock } = setup({ serverOffsetMs: 0, latencyMs: 150 });
    await clock.measureNow();
    expect(clock.getState().warnings).toEqual(['uncertainty-exceeds-threshold']);
  });

  it('uses the threshold of the event instead of 100 ms, and follows a change of it', async () => {
    const { clock } = setup({ serverOffsetMs: 150, latencyMs: 150, syncThresholdMs: 200 });
    await clock.measureNow();
    expect(clock.getState().warnings).toEqual([]);
    expect(clock.getState().syncThresholdMs).toBe(200);
    clock.setSyncThreshold(120);
    expect(clock.getState().warnings).toEqual([
      'offset-exceeds-threshold',
      'uncertainty-exceeds-threshold',
    ]);
    clock.setSyncThreshold(300);
    expect(clock.getState().warnings).toEqual([]);
  });

  it('applies the threshold before the first measurement too', () => {
    const { clock } = setup({ syncThresholdMs: 50 });
    expect(clock.getState().syncThresholdMs).toBe(50);
    expect(clock.getState().warnings).toEqual(['not-synchronized']);
  });

  it('keeps the warnings of the last good measurement while a later one fails', async () => {
    const { clock, server } = setup({ serverOffsetMs: 500, latencyMs: 5 });
    await clock.measureNow();
    server.clockScript.push('network');
    await clock.measureNow();
    expect(clock.getState().warnings).toEqual(['offset-exceeds-threshold']);
  });
});

describe('subscription', () => {
  it('notifies listeners and keeps the snapshot while nothing changes', async () => {
    const { clock } = setup();
    const listener = vi.fn();
    const off = clock.subscribe(listener);
    const before = clock.getState();
    expect(clock.getState()).toBe(before);
    await clock.measureNow();
    expect(listener).toHaveBeenCalled();
    expect(clock.getState()).not.toBe(before);
    off();
    const calls = listener.mock.calls.length;
    await clock.measureNow();
    expect(listener.mock.calls.length).toBe(calls);
  });
});
