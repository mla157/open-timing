import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { RecordType } from '../../../api';
import { IndexedDbSyncStorage } from './indexeddb-storage';
import { createOfflineQueue } from './offline-queue';
import { MemorySyncStorage, type SyncStorage } from './storage';
import { createTestEnvironment, FakeServer, settle, type UploadOutcome } from './test-support';
import type { QueuedRecord, RecordInput } from './types';

const STATION = { stationId: 'st-1', stationName: 'Finish' };
const scope = { eventId: 'e1', stationId: STATION.stationId };
const id = (n: number) => `rec-${String(n).padStart(5, '0')}`;

/** What the world does between two taps. */
type Step =
  | {
      kind: 'record';
      type: RecordType;
      startNumber: number | undefined;
      transponderCode: string | undefined;
      /** The device clock is set by this much before the tap; negative = backwards. */
      wallJumpMs: number;
      /** Microtask turns before the next step, so uploads and taps interleave. */
      spacing: number;
    }
  | { kind: 'offline' }
  | { kind: 'online' }
  | { kind: 'fail'; failure: FailureKind; pick: number }
  | { kind: 'wait'; ms: number }
  | { kind: 'flush' };

type FailureKind =
  'network' | 'lost-response' | 'status500' | 'status429' | 'status401' | 'status403' | 'omit';

const stepArb: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant('record' as const),
      type: fc.constantFrom<RecordType>('start', 'finish'),
      startNumber: fc.option(fc.integer({ min: 1, max: 999 }), { nil: undefined }),
      transponderCode: fc.option(fc.stringMatching(/^[0-9A-F]{4,12}$/), { nil: undefined }),
      wallJumpMs: fc.integer({ min: -10_000, max: 10_000 }),
      spacing: fc.integer({ min: 0, max: 6 }),
    }),
  },
  { weight: 2, arbitrary: fc.constant({ kind: 'offline' as const }) },
  { weight: 2, arbitrary: fc.constant({ kind: 'online' as const }) },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant('fail' as const),
      failure: fc.constantFrom<FailureKind>(
        'network',
        'lost-response',
        'status500',
        'status429',
        'status401',
        'status403',
        'omit',
      ),
      pick: fc.nat(),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant('wait' as const),
      ms: fc.integer({ min: 1, max: 40_000 }),
    }),
  },
  { weight: 1, arbitrary: fc.constant({ kind: 'flush' as const }) },
);

const scenarioArb = fc.record({
  batchSize: fc.constantFrom(1, 2, 3, 100),
  steps: fc.array(stepArb, { minLength: 1, maxLength: 40 }),
});

function outcomeOf(failure: FailureKind, pick: number): UploadOutcome {
  switch (failure) {
    case 'network':
    case 'lost-response':
      return failure;
    case 'status500':
      return { status: 500 };
    case 'status429':
      return { status: 429, retryAfterSeconds: 3 };
    case 'status401':
      return { status: 401, code: 'unauthorized' };
    case 'status403':
      return { status: 403, code: 'forbidden' };
    case 'omit':
      // The answer to the next request leaves out one of its records.
      return { omitIndex: pick };
  }
}

/**
 * Plays the scenario against a queue and a fake server, then lets the network recover and the
 * queue drain. Returns what the server saw and what the device recorded.
 */
async function play(storage: SyncStorage, scenario: { batchSize: number; steps: Step[] }) {
  const env = createTestEnvironment();
  const server = new FakeServer({ env });
  const queue = createOfflineQueue({
    eventId: 'e1',
    station: STATION,
    storage,
    api: server,
    env,
    currentMeasurement: () => null,
    batchSize: scenario.batchSize,
  });
  await queue.start();

  const recording: Promise<QueuedRecord>[] = [];
  for (const step of scenario.steps) {
    switch (step.kind) {
      case 'record': {
        env.setWall(env.wallMs + step.wallJumpMs);
        const input: RecordInput = {
          type: step.type,
          ...(step.startNumber !== undefined ? { startNumber: step.startNumber } : {}),
          ...(step.transponderCode !== undefined ? { transponderCode: step.transponderCode } : {}),
        };
        recording.push(queue.record(input)); // not awaited: taps overlap with uploads
        await settle(step.spacing);
        break;
      }
      case 'offline':
        server.defaultOutcome = 'network';
        env.setOnline(false);
        break;
      case 'online':
        server.defaultOutcome = 'ok';
        env.setOnline(true);
        break;
      case 'fail':
        server.script.push(outcomeOf(step.failure, step.pick));
        break;
      case 'wait':
        await env.advance(step.ms);
        await queue.idle();
        break;
      case 'flush':
        void queue.flush();
        break;
    }
  }

  // The connection is back for good.
  const records = await Promise.all(recording);
  server.script.length = 0;
  server.defaultOutcome = 'ok';
  env.setOnline(true);
  await queue.resume();
  for (let i = 0; i < 1000 && queue.getState().pending > 0; i += 1) {
    const next = env.nextTimerIn();
    if (next !== undefined) await env.advance(next);
    else await queue.flush();
    await queue.idle();
  }
  await queue.idle();
  return { env, server, queue, records };
}

async function checkRecordingOrder(storage: SyncStorage, scenario: Parameters<typeof play>[1]) {
  const { env, server, queue, records } = await play(storage, scenario);
  const expected = records.map((_, i) => id(i + 1));

  // Every record reached the server exactly once, in the order it was recorded.
  expect(server.storedOrder).toEqual(expected);
  expect(queue.getState().pending).toBe(0);
  expect(await storage.count(scope)).toBe(0);
  expect(env.pendingTimers()).toBe(0);

  // The sequence numbers follow the order of the calls, not the device clock.
  const sequences = records.map((r) => r.sequence);
  expect(sequences).toEqual([...sequences].sort((a, b) => a - b));
  expect(new Set(sequences).size).toBe(sequences.length);

  // Also the attempts that failed never overtook an earlier record: the order in which
  // identifiers first appear in any request is the recording order.
  const firstSeen: string[] = [];
  const seen = new Set<string>();
  for (const request of server.requests) {
    for (const identifier of request.identifiers) {
      if (!seen.has(identifier)) {
        seen.add(identifier);
        firstSeen.push(identifier);
      }
    }
  }
  expect(firstSeen).toEqual(expected);

  // Every request starts with the oldest record the client has no acknowledgement for, and
  // continues with the records recorded after it, one by one. `head` is that oldest record: it
  // moves on over the records at the front that an answer acknowledged.
  const index = new Map(expected.map((identifier, i) => [identifier, i] as const));
  let head = 0;
  for (const request of server.requests) {
    const positions = request.identifiers.map((identifier) => index.get(identifier) ?? -1);
    expect(positions[0]).toBe(head);
    positions.forEach((position, i) => {
      if (i > 0) expect(position).toBe((positions[i - 1] ?? -2) + 1);
    });
    const answered = new Set(request.answered);
    for (const [i, identifier] of request.identifiers.entries()) {
      if (!answered.has(identifier) || positions[i] !== head) break;
      head += 1;
    }
  }
  expect(head).toBe(expected.length);

  // What was recorded is what was stored: tap time and offset arrive unchanged.
  for (const record of records) {
    expect(server.stored.get(record.recordIdentifier)).toMatchObject({
      deviceTapMs: record.deviceTapMs,
      appliedOffsetMs: record.appliedOffsetMs,
      uncorrected: record.uncorrected,
      source: record.source,
      type: record.type,
      stationId: STATION.stationId,
    });
  }
}

describe('Feature: open-timing, Property 23: Offline records upload in recording order', () => {
  it('uploads records in the order they were recorded, whatever the network and the clock do (memory storage)', async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, (scenario) =>
        checkRecordingOrder(new MemorySyncStorage(), scenario),
      ),
      { numRuns: 300 },
    );
  });

  it('uploads records in the order they were recorded, whatever the network and the clock do (IndexedDB)', async () => {
    await fc.assert(
      fc.asyncProperty(scenarioArb, async (scenario) => {
        const storage = await IndexedDbSyncStorage.open({ factory: new IDBFactory() });
        try {
          await checkRecordingOrder(storage, scenario);
        } finally {
          storage.close();
        }
      }),
      { numRuns: 100 },
    );
  }, 120_000);

  it('uploads the records of an offline period in order after reconnecting', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: -1_000_000, max: 1_000_000 }), { minLength: 1, maxLength: 60 }),
        fc.constantFrom(1, 5, 100),
        async (wallTimes, batchSize) => {
          const env = createTestEnvironment({ online: false });
          const server = new FakeServer({ env });
          server.defaultOutcome = 'network';
          const storage = new MemorySyncStorage();
          const queue = createOfflineQueue({
            eventId: 'e1',
            station: STATION,
            storage,
            api: server,
            env,
            currentMeasurement: () => null,
            batchSize,
          });
          await queue.start();
          // Taps with arbitrary device times, offline.
          for (const wall of wallTimes) {
            env.setWall(wall);
            await queue.record({ type: 'finish' });
          }
          await queue.idle();
          expect(server.storedOrder).toEqual([]);
          expect(queue.getState()).toMatchObject({ pending: wallTimes.length, online: false });

          server.defaultOutcome = 'ok';
          env.setOnline(true);
          await queue.idle();
          expect(server.storedOrder).toEqual(wallTimes.map((_, i) => id(i + 1)));
          expect(queue.getState().pending).toBe(0);
        },
      ),
      { numRuns: 100 },
    );
  });
});
