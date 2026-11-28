import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { IndexedDbSyncStorage } from './indexeddb-storage';
import { MemorySyncStorage, type SyncStorage } from './storage';
import type { NewQueuedRecord, QueueScope } from './types';

/** `open()` gives a storage on the same data every time, like opening the database again. */
interface Backend {
  open(): Promise<SyncStorage>;
}

const backends: Record<string, () => Backend> = {
  memory: () => {
    const shared = new MemorySyncStorage();
    return { open: () => Promise.resolve(shared) };
  },
  indexeddb: () => {
    const factory = new IDBFactory();
    return { open: () => IndexedDbSyncStorage.open({ factory }) };
  },
};

const scope: QueueScope = { eventId: 'e1', stationId: 's1' };

function record(id: string, overrides: Partial<NewQueuedRecord> = {}): NewQueuedRecord {
  return {
    eventId: scope.eventId,
    stationId: scope.stationId,
    stationName: 'Finish',
    recordIdentifier: id,
    type: 'finish',
    source: 'online',
    deviceTapMs: 1_000,
    appliedOffsetMs: 0,
    uncorrected: true,
    ...overrides,
  };
}

describe.each(Object.entries(backends))('SyncStorage (%s)', (_name, makeBackend) => {
  it('lists records in the order they were appended, not in the order of their tap times', async () => {
    const storage = await makeBackend().open();
    // Taps that go backwards, as after a clock adjustment of the device.
    for (const [id, tap] of [
      ['a', 5_000],
      ['b', 4_000],
      ['c', 9_000],
      ['d', 1_000],
    ] as const) {
      await storage.append(record(id, { deviceTapMs: tap }));
    }
    const listed = await storage.peek(scope, 10);
    expect(listed.map((r) => r.recordIdentifier)).toEqual(['a', 'b', 'c', 'd']);
    const sequences = listed.map((r) => r.sequence);
    expect([...sequences].sort((x, y) => x - y)).toEqual(sequences);
    expect(new Set(sequences).size).toBe(4);
  });

  it('gives ascending sequence numbers to appends that are started without waiting', async () => {
    const storage = await makeBackend().open();
    const stored = await Promise.all(
      ['a', 'b', 'c', 'd', 'e'].map((id) => storage.append(record(id))),
    );
    const sequences = stored.map((r) => r.sequence);
    expect([...sequences].sort((x, y) => x - y)).toEqual(sequences);
    expect((await storage.peek(scope, 10)).map((r) => r.recordIdentifier)).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
    ]);
  });

  it('keeps every field of the record', async () => {
    const storage = await makeBackend().open();
    const full = record('full', {
      type: 'start',
      source: 'transponder',
      appliedOffsetMs: -42,
      offsetUncertaintyMs: 7,
      uncorrected: false,
      startNumber: 12,
      transponderCode: 'ABC123',
    });
    const stored = await storage.append(full);
    expect(stored).toEqual({ ...full, sequence: stored.sequence });
    expect(await storage.peek(scope, 1)).toEqual([stored]);
  });

  it('limits the peek and counts', async () => {
    const storage = await makeBackend().open();
    for (const id of ['a', 'b', 'c']) await storage.append(record(id));
    expect((await storage.peek(scope, 2)).map((r) => r.recordIdentifier)).toEqual(['a', 'b']);
    expect(await storage.count(scope)).toBe(3);
  });

  it('removes the given records and keeps the rest in order', async () => {
    const storage = await makeBackend().open();
    const stored = [];
    for (const id of ['a', 'b', 'c', 'd']) stored.push(await storage.append(record(id)));
    await storage.remove([stored[0]?.sequence ?? -1, stored[2]?.sequence ?? -1, 99_999]);
    expect((await storage.peek(scope, 10)).map((r) => r.recordIdentifier)).toEqual(['b', 'd']);
    expect(await storage.count(scope)).toBe(2);
    await storage.remove([]);
    expect(await storage.count(scope)).toBe(2);
  });

  it('never reuses a sequence number, also after the queue was emptied', async () => {
    const storage = await makeBackend().open();
    const first = await storage.append(record('a'));
    const second = await storage.append(record('b'));
    await storage.remove([first.sequence, second.sequence]);
    expect(await storage.count(scope)).toBe(0);
    const third = await storage.append(record('c'));
    expect(third.sequence).toBeGreaterThan(second.sequence);
  });

  it('keeps the queues of other events and stations apart', async () => {
    const storage = await makeBackend().open();
    await storage.append(record('mine-1'));
    await storage.append(record('other-station', { stationId: 's2' }));
    await storage.append(record('other-event', { eventId: 'e2' }));
    await storage.append(record('mine-2'));
    expect((await storage.peek(scope, 10)).map((r) => r.recordIdentifier)).toEqual([
      'mine-1',
      'mine-2',
    ]);
    expect(await storage.count({ eventId: 'e1', stationId: 's2' })).toBe(1);
    expect(await storage.count({ eventId: 'e2', stationId: 's1' })).toBe(1);
    expect(await storage.count({ eventId: 'e3', stationId: 's1' })).toBe(0);
  });

  it('survives closing and opening again: records, order, sequence and station', async () => {
    const backend = makeBackend();
    const before = await backend.open();
    await before.append(record('a'));
    const b = await before.append(record('b'));
    await before.putStation('e1', { stationId: 's1', stationName: 'Finish' });
    before.close();

    const after = await backend.open();
    expect((await after.peek(scope, 10)).map((r) => r.recordIdentifier)).toEqual(['a', 'b']);
    expect(await after.getStation('e1')).toEqual({ stationId: 's1', stationName: 'Finish' });
    const c = await after.append(record('c'));
    expect(c.sequence).toBeGreaterThan(b.sequence);
    expect((await after.peek(scope, 10)).map((r) => r.recordIdentifier)).toEqual(['a', 'b', 'c']);
  });

  it('stores one station per event and replaces it on put', async () => {
    const storage = await makeBackend().open();
    expect(await storage.getStation('e1')).toBeUndefined();
    await storage.putStation('e1', { stationId: 's1', stationName: 'Start' });
    await storage.putStation('e2', { stationId: 's9', stationName: 'Finish' });
    await storage.putStation('e1', { stationId: 's1', stationName: 'Start 2' });
    expect(await storage.getStation('e1')).toEqual({ stationId: 's1', stationName: 'Start 2' });
    expect(await storage.getStation('e2')).toEqual({ stationId: 's9', stationName: 'Finish' });
  });
});

describe('IndexedDbSyncStorage', () => {
  it('separate databases do not share data', async () => {
    const a = await IndexedDbSyncStorage.open({ factory: new IDBFactory() });
    const b = await IndexedDbSyncStorage.open({ factory: new IDBFactory() });
    await a.append(record('only-in-a'));
    expect(await b.count(scope)).toBe(0);
  });

  it('fails clearly without IndexedDB', async () => {
    const original = globalThis.indexedDB;
    // @ts-expect-error simulate a browser without IndexedDB
    delete globalThis.indexedDB;
    try {
      await expect(IndexedDbSyncStorage.open()).rejects.toThrow('not available');
    } finally {
      globalThis.indexedDB = original;
    }
  });
});
