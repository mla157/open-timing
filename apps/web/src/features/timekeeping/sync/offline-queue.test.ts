import type { ClockMeasurement } from '@open-timing/domain';
import { describe, expect, it, vi } from 'vitest';
import { ApiError, type TimeRecordUpload, type TimeRecordUploadResult } from '../../../api';
import {
  acknowledgedPrefix,
  createOfflineQueue,
  InvalidRecordError,
  toUpload,
  type UploadApi,
} from './offline-queue';
import { MemorySyncStorage, type SyncStorage } from './storage';
import { createTestEnvironment, FakeServer, settle } from './test-support';
import type { QueuedRecord } from './types';

const STATION = { stationId: 'st-1', stationName: 'Finish' };
const scope = { eventId: 'e1', stationId: 'st-1' };

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

interface SetupOptions {
  batchSize?: number;
  uploadTimeoutMs?: number;
  storage?: SyncStorage;
  api?: (server: FakeServer) => UploadApi;
  online?: boolean;
}

function setup(options: SetupOptions = {}) {
  const env = createTestEnvironment(options.online === undefined ? {} : { online: options.online });
  const server = new FakeServer({ env });
  const storage = options.storage ?? new MemorySyncStorage();
  const clock: { measurement: ClockMeasurement | null } = { measurement: null };
  const make = () =>
    createOfflineQueue({
      eventId: 'e1',
      station: STATION,
      storage,
      api: options.api?.(server) ?? server,
      env,
      currentMeasurement: () => clock.measurement,
      ...(options.batchSize !== undefined ? { batchSize: options.batchSize } : {}),
      ...(options.uploadTimeoutMs !== undefined
        ? { uploadTimeoutMs: options.uploadTimeoutMs }
        : {}),
    });
  const queue = make();
  return { env, server, storage, clock, queue, make };
}

const id = (n: number) => `rec-${String(n).padStart(5, '0')}`;
const ids = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => id(from + i));

describe('recording (Req 18.5, 18.11, 18.14, 6.6)', () => {
  it('without a successful measurement applies offset 0 and marks the record uncorrected', async () => {
    const { queue, server, env } = setup();
    await queue.start();
    const record = await queue.record({ type: 'finish' });
    expect(record).toMatchObject({
      recordIdentifier: id(1),
      type: 'finish',
      source: 'online',
      deviceTapMs: env.wallMs,
      appliedOffsetMs: 0,
      uncorrected: true,
      stationId: 'st-1',
      stationName: 'Finish',
    });
    expect(record.offsetUncertaintyMs).toBeUndefined();
    await queue.idle();
    // The upload carries exactly the recorded values; no undefined placeholders.
    expect(server.stored.get(id(1))).toStrictEqual({
      recordIdentifier: id(1),
      type: 'finish',
      source: 'online',
      deviceTapMs: env.wallMs,
      appliedOffsetMs: 0,
      uncorrected: true,
      stationId: 'st-1',
      stationName: 'Finish',
    });
  });

  it('applies the most recent measurement and does not flag the record', async () => {
    const { queue, clock, server } = setup();
    await queue.start();
    clock.measurement = { offsetMs: -35, uncertaintyMs: 4 };
    const first = await queue.record({ type: 'start', startNumber: 7 });
    clock.measurement = { offsetMs: 12, uncertaintyMs: 9 };
    const second = await queue.record({ type: 'finish', startNumber: 7 });
    expect(first).toMatchObject({
      appliedOffsetMs: -35,
      offsetUncertaintyMs: 4,
      uncorrected: false,
    });
    expect(second).toMatchObject({
      appliedOffsetMs: 12,
      offsetUncertaintyMs: 9,
      uncorrected: false,
    });
    await queue.idle();
    expect(server.stored.get(id(1))).toMatchObject({
      appliedOffsetMs: -35,
      offsetUncertaintyMs: 4,
      uncorrected: false,
      startNumber: 7,
    });
  });

  it('reads the tap time and the offset when record() is called, not when the write finishes', async () => {
    const { queue, clock, env, server } = setup();
    server.defaultOutcome = 'network';
    clock.measurement = { offsetMs: 100, uncertaintyMs: 1 };
    const firstCall = queue.record({ type: 'finish' });
    env.tick(7);
    clock.measurement = { offsetMs: 200, uncertaintyMs: 2 };
    const secondCall = queue.record({ type: 'finish' });
    const [first, second] = await Promise.all([firstCall, secondCall]);
    expect(second.deviceTapMs - first.deviceTapMs).toBe(7);
    expect(first.appliedOffsetMs).toBe(100);
    expect(second.appliedOffsetMs).toBe(200);
    expect(second.sequence).toBeGreaterThan(first.sequence);
  });

  it('rounds a fractional device time to whole milliseconds', async () => {
    const { queue, env, server } = setup();
    server.defaultOutcome = 'network';
    env.setWall(1_700_000_000_000.6);
    const record = await queue.record({ type: 'start' });
    expect(Number.isInteger(record.deviceTapMs)).toBe(true);
  });

  it('chooses the source: offline when offline, transponder for a code, online otherwise', async () => {
    const { queue, env, server } = setup();
    await queue.start();
    const online = await queue.record({ type: 'finish' });
    const transponder = await queue.record({ type: 'finish', transponderCode: ' ABC ' });
    server.defaultOutcome = 'network';
    env.setOnline(false);
    const offline = await queue.record({ type: 'finish', startNumber: 3 });
    const offlineTransponder = await queue.record({ type: 'finish', transponderCode: 'X' });
    const explicit = await queue.record({ type: 'finish', source: 'online' });
    expect(
      [online, transponder, offline, offlineTransponder, explicit].map((r) => r.source),
    ).toEqual(['online', 'transponder', 'offline', 'offline', 'online']);
    expect(transponder.transponderCode).toBe('ABC');
  });

  it.each([0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 2])(
    'rejects the start number %s and stores nothing',
    async (startNumber) => {
      const { queue, storage } = setup();
      await expect(queue.record({ type: 'start', startNumber })).rejects.toBeInstanceOf(
        InvalidRecordError,
      );
      expect(await storage.count(scope)).toBe(0);
    },
  );

  it.each(['', '   ', 'x'.repeat(101)])('rejects the transponder code "%s"', async (code) => {
    const { queue } = setup();
    await expect(queue.record({ type: 'start', transponderCode: code })).rejects.toMatchObject({
      field: 'transponderCode',
    });
  });
});

describe('uploading in recording order (Req 6.5)', () => {
  it('sends batches in recording order and removes records after the answer', async () => {
    const { queue, server, env } = setup({ batchSize: 2 });
    await queue.start();
    server.defaultOutcome = 'network';
    env.setOnline(false);
    // The device clock jumps backwards between taps: order must follow recording, not time.
    for (const wall of [9_000, 5_000, 7_000, 1_000, 8_000]) {
      env.setWall(wall);
      await queue.record({ type: 'finish' });
      await queue.idle();
    }
    expect(queue.getState().pending).toBe(5);

    server.defaultOutcome = 'ok';
    env.setOnline(true);
    await queue.idle();

    expect(server.storedOrder).toEqual(ids(1, 5));
    // The failed attempt of the first record came first; then batches of two.
    expect(server.requests.map((r) => r.identifiers)).toEqual([
      [id(1)],
      ids(1, 2),
      ids(3, 4),
      ids(5, 5),
    ]);
    expect(queue.getState()).toMatchObject({ pending: 0, error: null, online: true });
  });

  it('keeps a record until the server acknowledged it', async () => {
    const gate = deferred<TimeRecordUploadResult>();
    const { queue, storage } = setup({ api: () => ({ upload: () => gate.promise }) });
    await queue.start();
    await queue.record({ type: 'finish' });
    await settle();
    expect(queue.getState()).toMatchObject({ uploading: true, pending: 1 });
    expect(await storage.count(scope)).toBe(1);

    // A duplicate answer is as good as stored: the server has the record.
    gate.resolve({
      stored: 0,
      duplicates: 1,
      discarded: 0,
      results: [{ recordIdentifier: id(1), status: 'duplicate' }],
    });
    await queue.idle();
    expect(queue.getState()).toMatchObject({ uploading: false, pending: 0 });
    expect(await storage.count(scope)).toBe(0);
  });

  it('takes a record that arrives during an upload along afterwards, in order', async () => {
    const gate = deferred<void>();
    const { queue, server } = setup({
      api: (s) => ({
        upload: async (eventId, records, signal) => {
          await gate.promise; // the first request waits here; later ones pass at once
          return s.upload(eventId, records, signal);
        },
      }),
    });
    await queue.start();
    await queue.record({ type: 'finish' });
    await settle();
    expect(queue.getState().uploading).toBe(true);
    await queue.record({ type: 'finish' });
    gate.resolve();
    await queue.idle();
    expect(server.storedOrder).toEqual([id(1), id(2)]);
    expect(queue.getState().pending).toBe(0);
  });

  it('uploads what an earlier session left on the device, oldest first', async () => {
    const first = setup();
    first.server.defaultOutcome = 'network';
    await first.queue.start();
    for (let i = 0; i < 3; i += 1) await first.queue.record({ type: 'finish' });
    first.queue.stop();

    // The page was reloaded: a new queue on the same storage.
    const second = createOfflineQueue({
      eventId: 'e1',
      station: STATION,
      storage: first.storage,
      api: first.server,
      env: first.env,
      currentMeasurement: () => null,
    });
    first.server.defaultOutcome = 'ok';
    await second.start();
    expect(second.getState().pending).toBe(3);
    await second.idle();
    expect(first.server.storedOrder).toEqual(ids(1, 3));
    expect(second.getState().pending).toBe(0);
  });

  it('lists the records that wait, oldest first', async () => {
    const { queue, server } = setup();
    server.defaultOutcome = 'network';
    for (let i = 0; i < 3; i += 1) await queue.record({ type: 'finish' });
    expect((await queue.listPending()).map((r) => r.recordIdentifier)).toEqual(ids(1, 3));
    expect((await queue.listPending(2)).map((r) => r.recordIdentifier)).toEqual(ids(1, 2));
  });

  it('discards a waiting record by identifier and reports one that is gone', async () => {
    const { queue, server } = setup();
    server.defaultOutcome = 'network';
    for (let i = 0; i < 3; i += 1) await queue.record({ type: 'finish' });
    expect(queue.getState().pending).toBe(3);
    expect(await queue.discard(id(2))).toBe(true);
    expect((await queue.listPending()).map((r) => r.recordIdentifier)).toEqual([id(1), id(3)]);
    expect(queue.getState().pending).toBe(2);
    expect(await queue.discard(id(2))).toBe(false);
  });
});

describe('offline and retries (Req 6.4, 6.5)', () => {
  it('stores records while offline, shows the state and uploads when the network returns', async () => {
    const { queue, server, env } = setup();
    await queue.start();
    server.defaultOutcome = 'network';
    env.setOnline(false);
    expect(queue.getState().online).toBe(false);

    for (let i = 0; i < 4; i += 1) await queue.record({ type: 'finish', startNumber: i + 1 });
    await queue.idle();
    expect(queue.getState()).toMatchObject({ online: false, pending: 4 });
    expect(queue.getState().error).toMatchObject({ kind: 'network', status: 0 });
    expect(server.stored.size).toBe(0);

    server.defaultOutcome = 'ok';
    env.setOnline(true); // the browser's `online` event uploads at once, without waiting
    await queue.idle();
    expect(server.storedOrder).toEqual(ids(1, 4));
    expect([...server.stored.values()].map((r) => r.source)).toEqual(Array(4).fill('offline'));
    expect(queue.getState()).toMatchObject({ online: true, pending: 0, error: null });
    expect(env.pendingTimers()).toBe(0);
  });

  it('retries with exponential backoff', async () => {
    const { queue, server, env } = setup();
    await queue.start();
    server.script.push('network', 'network', 'network');
    await queue.record({ type: 'finish' });
    await queue.idle();
    expect(server.requests).toHaveLength(1);
    expect(env.nextTimerIn()).toBe(1000);
    expect(queue.getState().nextRetryAtMs).toBe(env.wallMs + 1000);

    await env.advance(999);
    await queue.idle();
    expect(server.requests).toHaveLength(1);
    await env.advance(1);
    await queue.idle();
    expect(server.requests).toHaveLength(2);
    expect(env.nextTimerIn()).toBe(2000);

    await env.advance(2000);
    await queue.idle();
    expect(server.requests).toHaveLength(3);
    expect(env.nextTimerIn()).toBe(4000);

    await env.advance(4000);
    await queue.idle();
    expect(server.requests).toHaveLength(4);
    expect(server.storedOrder).toEqual([id(1)]);
    expect(queue.getState()).toMatchObject({ pending: 0, error: null, nextRetryAtMs: null });
    expect(env.pendingTimers()).toBe(0);
  });

  it('does not hammer the server: records made while a retry waits go out with that retry', async () => {
    const { queue, server, env } = setup();
    await queue.start();
    server.script.push('network');
    await queue.record({ type: 'finish' });
    await queue.idle();
    await queue.record({ type: 'finish' });
    await queue.record({ type: 'finish' });
    await queue.idle();
    expect(server.requests).toHaveLength(1);
    await env.advance(1000);
    await queue.idle();
    expect(server.requests.map((r) => r.identifiers)).toEqual([[id(1)], ids(1, 3)]);
    expect(server.storedOrder).toEqual(ids(1, 3));
  });

  it('retries after a server error and keeps the queue', async () => {
    const { queue, server, env } = setup();
    await queue.start();
    server.script.push({ status: 503 });
    await queue.record({ type: 'finish' });
    await queue.idle();
    expect(queue.getState()).toMatchObject({
      pending: 1,
      online: true, // the server answered
      blocked: false,
      error: { kind: 'server', status: 503 },
    });
    await env.advance(1000);
    await queue.idle();
    expect(queue.getState()).toMatchObject({ pending: 0, error: null });
  });

  it('honors Retry-After of a 429 answer', async () => {
    const { queue, server, env } = setup();
    await queue.start();
    server.script.push({ status: 429, code: 'rate_limited', retryAfterSeconds: 10 });
    await queue.record({ type: 'finish' });
    await queue.idle();
    expect(env.nextTimerIn()).toBe(10_000);
    await env.advance(9_999);
    expect(server.requests).toHaveLength(1);
    await env.advance(1);
    await queue.idle();
    expect(queue.getState().pending).toBe(0);
  });

  it('cancels an upload that hangs and retries it', async () => {
    const { queue, server, env } = setup({ uploadTimeoutMs: 5000 });
    await queue.start();
    server.script.push('hang');
    await queue.record({ type: 'finish' });
    await settle();
    expect(queue.getState().uploading).toBe(true);
    await env.advance(5000);
    await queue.idle();
    expect(queue.getState()).toMatchObject({
      online: false,
      pending: 1,
      error: { kind: 'network', code: 'timeout' },
    });
    await env.advance(1000);
    await queue.idle();
    expect(server.storedOrder).toEqual([id(1)]);
  });

  it('treats a page that is not the API (captive portal) and unexpected errors as no connection', async () => {
    const { queue, env } = setup({
      api: () => ({
        upload: vi
          .fn<UploadApi['upload']>()
          .mockRejectedValueOnce(new ApiError(200, 'unexpected_response', 'not JSON'))
          .mockRejectedValueOnce(new Error('boom'))
          .mockResolvedValue({ stored: 1, duplicates: 0, discarded: 0, results: [] }),
      }),
    });
    await queue.start();
    await queue.record({ type: 'finish' });
    await queue.idle();
    expect(queue.getState()).toMatchObject({
      online: false,
      error: { kind: 'network', status: 200 },
    });
    await env.advance(1000);
    await queue.idle();
    expect(queue.getState()).toMatchObject({
      online: false,
      error: { kind: 'network', code: 'network_error', message: 'boom' },
    });
  });

  it('continues at once when the clock sync reaches the server while a retry waits', async () => {
    const { queue, server } = setup();
    await queue.start();
    server.script.push('network');
    await queue.record({ type: 'finish' });
    await queue.idle();
    expect(queue.getState().online).toBe(false);
    queue.reportConnectivity(true);
    await queue.idle();
    expect(queue.getState()).toMatchObject({ pending: 0, online: true });
  });

  it('shows offline when the clock sync cannot reach the server, even with nothing to upload', async () => {
    const { queue } = setup();
    await queue.start();
    queue.reportConnectivity(false);
    expect(queue.getState().online).toBe(false);
    queue.reportConnectivity(true);
    expect(queue.getState().online).toBe(true);
  });

  it('a browser event is newer than older evidence', async () => {
    const { queue, env } = setup();
    await queue.start();
    queue.reportConnectivity(true);
    env.setOnline(false);
    expect(queue.getState().online).toBe(false);
    env.setOnline(true);
    expect(queue.getState().online).toBe(true);
  });

  it('stops: no request after stop(), also when a retry was waiting or a request was in flight', async () => {
    const { queue, server, env } = setup();
    await queue.start();
    server.script.push('network', 'hang');
    await queue.record({ type: 'finish' });
    await queue.idle();
    queue.stop();
    expect(env.pendingTimers()).toBe(0);
    await env.advance(120_000);
    expect(server.requests).toHaveLength(1);

    const hanging = setup();
    await hanging.queue.start();
    hanging.server.script.push('hang');
    await hanging.queue.record({ type: 'finish' });
    await settle();
    hanging.queue.stop();
    await hanging.queue.idle();
    expect(hanging.env.pendingTimers()).toBe(0);
    expect(hanging.queue.getState().pending).toBe(1);
  });
});

describe('idempotent replay (Req 18.11-18.13)', () => {
  it('a lost answer leads to a second upload of the same record, stored once', async () => {
    const uploads: TimeRecordUpload[][] = [];
    const { queue, server, env } = setup({
      api: (s) => ({
        upload: (eventId, records, signal) => {
          uploads.push([...records]);
          return s.upload(eventId, records, signal);
        },
      }),
    });
    await queue.start();
    server.script.push('lost-response');
    await queue.record({ type: 'finish', startNumber: 4 });
    await queue.idle();
    expect(server.stored.size).toBe(1); // the server has it, the client does not know
    expect(queue.getState().pending).toBe(1);

    await env.advance(1000);
    await queue.idle();
    expect(queue.getState().pending).toBe(0);
    expect(server.requests).toHaveLength(2);
    expect(server.storedOrder).toEqual([id(1)]);
    // The replay is byte for byte the same record.
    expect(uploads[1]).toStrictEqual(uploads[0]);
  });

  it('a lost answer for a whole batch does not change the order of later uploads', async () => {
    const { queue, server, env } = setup({ batchSize: 2 });
    await queue.start();
    server.script.push('network'); // first record waits
    for (let i = 0; i < 5; i += 1) await queue.record({ type: 'finish' });
    await queue.idle();
    server.script.push('lost-response', 'ok', 'ok');
    await env.advance(1000);
    await queue.idle();
    await env.advance(2000); // the replay waits for its backoff
    await queue.idle();
    expect(server.storedOrder).toEqual(ids(1, 5));
    expect(server.requests.map((r) => r.identifiers)).toEqual([
      [id(1)],
      ids(1, 2), // answer lost
      [...ids(1, 2)], // replayed, answered with duplicates
      ids(3, 4),
      ids(5, 5),
    ]);
  });
});

describe('acknowledgement', () => {
  it('acknowledges only the front of the batch up to the first record without an answer', async () => {
    const { queue, server, env } = setup();
    await queue.start();
    server.script.push('network', { omitFromAnswer: [id(2)] });
    await queue.record({ type: 'finish' });
    await queue.idle();
    await queue.record({ type: 'finish' });
    await queue.record({ type: 'finish' });
    await env.advance(1000);
    await queue.idle();
    // Record 3 was answered but sits behind the unanswered record 2: it stays queued.
    expect(queue.getState()).toMatchObject({
      pending: 2,
      error: { kind: 'server', code: 'incomplete_response' },
    });
    expect((await queue.listPending()).map((r) => r.recordIdentifier)).toEqual([id(2), id(3)]);

    await env.advance(2000);
    await queue.idle();
    expect(server.requests.map((r) => r.identifiers)).toEqual([[id(1)], ids(1, 3), [id(2), id(3)]]);
    expect(server.storedOrder).toEqual(ids(1, 3));
    expect(queue.getState().pending).toBe(0);
  });

  it('acknowledgedPrefix counts stored, duplicate and discarded, and stops at the first gap', () => {
    const batch = ['a', 'b', 'c', 'd'].map((recordIdentifier) => ({
      recordIdentifier,
    })) as QueuedRecord[];
    const answer = (...statuses: (string | undefined)[]) =>
      ({
        stored: 0,
        duplicates: 0,
        discarded: 0,
        results: statuses.flatMap((status, i) =>
          status === undefined
            ? []
            : [
                {
                  recordIdentifier: 'abcd'.charAt(i),
                  status,
                } as TimeRecordUploadResult['results'][number],
              ],
        ),
      }) satisfies TimeRecordUploadResult;
    expect(acknowledgedPrefix(batch, answer('stored', 'duplicate', 'discarded', 'stored'))).toBe(4);
    expect(acknowledgedPrefix(batch, answer('stored', undefined, 'stored', 'stored'))).toBe(1);
    expect(acknowledgedPrefix(batch, answer(undefined, 'stored'))).toBe(0);
    expect(acknowledgedPrefix(batch, answer('stored', 'rejected', 'stored'))).toBe(1);
    expect(acknowledgedPrefix(batch, undefined)).toBe(0);
    expect(acknowledgedPrefix(batch, {} as TimeRecordUploadResult)).toBe(0);
  });

  it('keeps the record when the device storage cannot remove it, and replays it safely', async () => {
    class FlakyStorage extends MemorySyncStorage {
      failures = 1;
      override remove(sequences: readonly number[]): Promise<void> {
        if (this.failures > 0) {
          this.failures -= 1;
          return Promise.reject(new Error('disk full'));
        }
        return super.remove(sequences);
      }
    }
    const { queue, server, env } = setup({ storage: new FlakyStorage() });
    await queue.start();
    await queue.record({ type: 'finish' });
    await queue.idle();
    expect(queue.getState()).toMatchObject({
      pending: 1,
      error: { kind: 'storage', message: 'disk full' },
    });
    await env.advance(1000);
    await queue.idle();
    expect(queue.getState()).toMatchObject({ pending: 0, error: null });
    expect(server.storedOrder).toEqual([id(1)]);
    expect(server.requests).toHaveLength(2);
  });
});

describe('errors that stop the uploads', () => {
  it.each([
    [401, 'unauthorized'],
    [403, 'forbidden'],
  ] as const)(
    '%s stops, keeps the data, surfaces the error and continues on resume()',
    async (status, kind) => {
      const { queue, server, env } = setup();
      await queue.start();
      server.script.push({ status, code: kind });
      await queue.record({ type: 'finish' });
      await queue.idle();
      expect(queue.getState()).toMatchObject({
        blocked: true,
        pending: 1,
        error: { kind, status, code: kind },
        nextRetryAtMs: null,
      });
      expect(env.pendingTimers()).toBe(0);

      // Neither time nor new records restart the uploads.
      await queue.record({ type: 'finish' });
      await queue.flush();
      await env.advance(300_000);
      expect(server.requests).toHaveLength(1);
      expect(queue.getState().pending).toBe(2);

      await queue.resume();
      await queue.idle();
      expect(server.storedOrder).toEqual(ids(1, 2));
      expect(queue.getState()).toMatchObject({ blocked: false, error: null, pending: 0 });
    },
  );

  it('a resume() while a request is in flight is not undone by that request being refused with 401', async () => {
    const gate = deferred<void>();
    let first = true;
    const { queue, server } = setup({
      api: (s) => ({
        upload: async (eventId, records, signal) => {
          if (first) {
            first = false;
            await gate.promise;
            throw new ApiError(401, 'unauthorized', 'Sign in.');
          }
          return s.upload(eventId, records, signal);
        },
      }),
    });
    await queue.start();
    await queue.record({ type: 'finish' });
    await settle();
    expect(queue.getState().uploading).toBe(true);

    const resumed = queue.resume(); // the user signed in again meanwhile
    gate.resolve(); // the request from before the login now comes back refused
    await resumed;
    await queue.idle();
    expect(queue.getState()).toMatchObject({ blocked: false, error: null, pending: 0 });
    expect(server.storedOrder).toEqual([id(1)]);
  });

  it('isolates a refused record, uploads those before it, then stops with its identifier', async () => {
    const { queue, server, env } = setup();
    await queue.start();
    server.script.push('network');
    for (let i = 0; i < 5; i += 1) await queue.record({ type: 'finish' });
    await queue.idle();

    server.defaultOutcome = { rejectIdentifier: id(3) };
    await env.advance(1000);
    await queue.idle();

    expect(server.requests.map((r) => r.identifiers)).toEqual([
      [id(1)],
      ids(1, 5), // 400
      [id(1)],
      [id(2)],
      [id(3)], // 400 again, for this record alone
    ]);
    expect(server.storedOrder).toEqual([id(1), id(2)]);
    expect(queue.getState()).toMatchObject({
      blocked: true,
      pending: 3,
      error: { kind: 'rejected', status: 400, recordIdentifier: id(3) },
    });

    server.defaultOutcome = 'ok';
    await queue.resume();
    expect(server.storedOrder).toEqual(ids(1, 5));
    expect(queue.getState()).toMatchObject({ blocked: false, pending: 0 });
  });
});

describe('subscription', () => {
  it('notifies on changes and returns the same snapshot while nothing changes', async () => {
    const { queue } = setup();
    const listener = vi.fn();
    const unsubscribe = queue.subscribe(listener);
    const before = queue.getState();
    expect(queue.getState()).toBe(before);
    await queue.record({ type: 'finish' });
    await queue.idle();
    expect(listener).toHaveBeenCalled();
    const calls = listener.mock.calls.length;
    const after = queue.getState();
    queue.reportConnectivity(true); // already online: no change
    expect(queue.getState()).toBe(after);
    unsubscribe();
    queue.reportConnectivity(false);
    expect(listener.mock.calls.length).toBe(calls);
  });
});

describe('toUpload', () => {
  it('sends the recorded fields and leaves out what is absent', () => {
    const record: QueuedRecord = {
      sequence: 4,
      eventId: 'e1',
      stationId: 's',
      stationName: 'Start',
      recordIdentifier: 'x',
      type: 'start',
      source: 'transponder',
      deviceTapMs: 1000,
      appliedOffsetMs: -5,
      offsetUncertaintyMs: 3,
      uncorrected: false,
      transponderCode: 'T1',
    };
    expect(toUpload(record)).toStrictEqual({
      recordIdentifier: 'x',
      type: 'start',
      source: 'transponder',
      deviceTapMs: 1000,
      appliedOffsetMs: -5,
      offsetUncertaintyMs: 3,
      uncorrected: false,
      stationId: 's',
      stationName: 'Start',
      transponderCode: 'T1',
    });
  });
});
