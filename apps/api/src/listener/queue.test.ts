import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ListenerLogger } from './log.js';
import { MAX_UPLOAD_BATCH, RecordQueue, type UploadRecord } from './queue.js';

const silent: ListenerLogger = { info: () => {}, warn: () => {}, error: () => {} };

function makeQueue(upload: (records: readonly UploadRecord[]) => Promise<void>) {
  let id = 0;
  return new RecordQueue({
    upload,
    now: () => 1_000,
    newIdentifier: () => `id-${++id}`,
    stationId: 'station-1',
    stationName: 'Timer box',
    batchMs: 100,
    log: silent,
  });
}

afterEach(() => {
  vi.useRealTimers();
});

describe('timer listener upload queue (roadmap 5.1)', () => {
  it('turns lines into records with an identifier and the station', () => {
    const queue = makeQueue(() => Promise.resolve());
    const record = queue.add({ type: 'finish', startNumber: 42 });
    expect(record).toMatchObject({
      recordIdentifier: 'id-1',
      type: 'finish',
      source: 'online',
      deviceTapMs: 1000,
      appliedOffsetMs: 0,
      stationId: 'station-1',
      stationName: 'Timer box',
      startNumber: 42,
    });
    expect(queue.add({ type: 'finish', transponderCode: 'C1' }).source).toBe('transponder');
  });

  it('uploads pending records and drops them on success', async () => {
    const uploaded: UploadRecord[][] = [];
    const queue = makeQueue((records) => {
      uploaded.push([...records]);
      return Promise.resolve();
    });
    queue.add({ type: 'finish', startNumber: 1 });
    queue.add({ type: 'finish', startNumber: 2 });
    await queue.flush();
    expect(uploaded.flat().map((r) => r.startNumber)).toEqual([1, 2]);
    expect(queue.pendingCount).toBe(0);
  });

  it('splits into batches the API accepts', async () => {
    const sizes: number[] = [];
    const queue = makeQueue((records) => {
      sizes.push(records.length);
      return Promise.resolve();
    });
    for (let i = 0; i < MAX_UPLOAD_BATCH + 5; i++) queue.add({ type: 'finish', startNumber: i });
    await queue.flush();
    expect(sizes).toEqual([MAX_UPLOAD_BATCH, 5]);
  });

  it('keeps a failed batch and retries with backoff', async () => {
    vi.useFakeTimers();
    let attempts = 0;
    const queue = makeQueue(() => {
      attempts++;
      return attempts === 1 ? Promise.reject(new Error('network down')) : Promise.resolve();
    });
    queue.add({ type: 'finish', startNumber: 1 });
    await queue.flush();
    expect(queue.pendingCount).toBe(1);
    // First retry after 100 ms * 2.
    await vi.advanceTimersByTimeAsync(200);
    expect(attempts).toBe(2);
    expect(queue.pendingCount).toBe(0);
  });

  it('flushes what is left on stop and reports what could not be sent', async () => {
    const queue = makeQueue(() => Promise.reject(new Error('still down')));
    queue.add({ type: 'finish', startNumber: 1 });
    expect(await queue.stop()).toBe(1);
    expect(queue.pendingCount).toBe(1);
  });
});
