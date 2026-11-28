import fc from 'fast-check';
import type { Registration, TimeRecord } from '@open-timing/shared';
import { describe, expect, it } from 'vitest';
import { ingestTimeRecords, type IncomingTimeRecord, type IngestionContext } from './ingestion.js';

const runs = { numRuns: 200 };
const EVENT = 'ev1';

function reg(id: string, startNumber?: number, transponderCode?: string): Registration {
  const r: Registration = {
    id,
    eventId: EVENT,
    firstName: 'A',
    lastName: 'B',
    birthDate: '2000-01-01',
    gender: 'female',
    contact: 'a@b.c',
    assignmentStatus: 'assigned',
    participationStatus: 'ok',
    anonymized: false,
  } as Registration;
  if (startNumber !== undefined) r.startNumber = startNumber;
  if (transponderCode !== undefined) r.transponderCode = transponderCode;
  return r;
}

function ctx(over: Partial<IngestionContext> = {}): IngestionContext {
  let n = 0;
  return {
    eventId: EVENT,
    existing: [],
    registrations: [],
    serverReceivedAt: 0,
    newId: () => `id${(n += 1)}`,
    ...over,
  };
}

const typeArb = fc.constantFrom('start' as const, 'finish' as const);
const incomingArb = (
  extra: Partial<Record<keyof IncomingTimeRecord, fc.Arbitrary<unknown>>> = {},
) =>
  fc
    .record({
      recordIdentifier: fc.string({ minLength: 1, maxLength: 4 }),
      type: typeArb,
      effectiveTimeMs: fc.integer({ min: 0, max: 100_000 }),
      source: fc.constantFrom('online' as const, 'offline' as const),
      uncorrected: fc.boolean(),
    })
    .map((r) => r as IncomingTimeRecord)
    .chain((base) =>
      fc
        .record(extra as Record<string, fc.Arbitrary<unknown>>)
        .map((e) => ({ ...base, ...e }) as IncomingTimeRecord),
    );

function key(rs: readonly TimeRecord[]): string[] {
  return rs.map(
    (r) =>
      `${r.recordIdentifier}|${r.type}|${r.effectiveTimeMs}|${r.registrationId ?? ''}|${r.flaggedForReview}`,
  );
}

describe('Feature: open-timing, Property 22: Upload is idempotent by record identifier', () => {
  it('uploading a set twice equals uploading it once, even with repeated identifiers in a batch', () => {
    fc.assert(
      fc.property(
        fc.array(
          incomingArb({
            startNumber: fc.option(fc.integer({ min: 1, max: 3 }), { nil: undefined }),
          }),
          {
            maxLength: 30,
          },
        ),
        (batch) => {
          const regs = [reg('r1', 1), reg('r2', 2), reg('r3', 3)];
          const once = ingestTimeRecords(batch, ctx({ registrations: regs }));
          const twice = ingestTimeRecords(
            batch,
            ctx({ registrations: regs, existing: once.records }),
          );
          expect(twice.added).toHaveLength(0);
          expect(key(twice.records)).toEqual(key(once.records));
          const ids = once.records.map((r) => r.recordIdentifier);
          expect(new Set(ids).size).toBe(ids.length);
          expect(new Set(ids)).toEqual(new Set(batch.map((b) => b.recordIdentifier)));
        },
      ),
      runs,
    );
  });
});

describe('Feature: open-timing, Property 17: Records exceeding the maximum are stored and flagged', () => {
  it('stores every record; flags exactly those beyond the maximum per registration and type', () => {
    fc.assert(
      fc.property(
        fc.option(fc.integer({ min: 1, max: 4 }), { nil: undefined }),
        fc.array(fc.tuple(typeArb, fc.integer({ min: 1, max: 3 })), { maxLength: 30 }),
        (maxOpt, taps) => {
          const max = maxOpt ?? 1;
          const regs = [reg('r1', 1), reg('r2', 2), reg('r3', 3)];
          const batch = taps.map(([type, startNumber], i): IncomingTimeRecord => ({
            recordIdentifier: `rec${i}`,
            type,
            effectiveTimeMs: i,
            source: 'online',
            uncorrected: false,
            startNumber,
          }));
          const res = ingestTimeRecords(
            batch,
            ctx({ registrations: regs, maxRecordsPerNumber: maxOpt }),
          );
          expect(res.added).toHaveLength(batch.length);
          const counts = new Map<string, number>();
          for (const r of res.records) {
            const k = `${r.registrationId}|${r.type}`;
            const c = (counts.get(k) ?? 0) + 1;
            counts.set(k, c);
            expect(r.flaggedForReview).toBe(c > max);
          }
        },
      ),
      runs,
    );
  });

  it('counts records stored by earlier batches', () => {
    const regs = [reg('r1', 1)];
    const mk = (id: string): IncomingTimeRecord => ({
      recordIdentifier: id,
      type: 'finish',
      effectiveTimeMs: 1,
      source: 'online',
      uncorrected: false,
      startNumber: 1,
    });
    const first = ingestTimeRecords([mk('a')], ctx({ registrations: regs }));
    const second = ingestTimeRecords(
      [mk('b')],
      ctx({ registrations: regs, existing: first.records }),
    );
    expect(first.added[0]?.flaggedForReview).toBe(false);
    expect(second.added[0]?.flaggedForReview).toBe(true);
  });
});

describe('Feature: open-timing, Property 19: Transponder linkage with unassigned fallback', () => {
  it('links to the registration holding the code, otherwise stores unassigned with the code retained', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.string({ minLength: 1, maxLength: 5 }), { maxLength: 6 }),
        fc.array(fc.string({ minLength: 1, maxLength: 5 }), { maxLength: 12 }),
        (held, reads) => {
          const regs = held.map((code, i) => reg(`r${i}`, undefined, code));
          const batch = reads.map((code, i): IncomingTimeRecord => ({
            recordIdentifier: `rec${i}`,
            type: 'finish',
            effectiveTimeMs: i,
            source: 'transponder',
            uncorrected: false,
            transponderCode: code,
          }));
          const res = ingestTimeRecords(
            batch,
            ctx({ registrations: regs, maxRecordsPerNumber: 1000 }),
          );
          expect(res.added).toHaveLength(batch.length);
          res.added.forEach((rec, i) => {
            const code = reads[i];
            const idx = held.indexOf(code ?? '');
            expect(rec.transponderCode).toBe(code);
            if (idx >= 0) expect(rec.registrationId).toBe(`r${idx}`);
            else expect(rec.registrationId).toBeUndefined();
          });
        },
      ),
      runs,
    );
  });

  it('ignores registrations of other events', () => {
    const other = { ...reg('x', undefined, 'C1'), eventId: 'other' };
    const res = ingestTimeRecords(
      [
        {
          recordIdentifier: 'a',
          type: 'start',
          effectiveTimeMs: 0,
          source: 'transponder',
          uncorrected: false,
          transponderCode: 'C1',
        },
      ],
      ctx({ registrations: [other] }),
    );
    expect(res.added[0]?.registrationId).toBeUndefined();
  });
});

describe('Feature: open-timing, Property 20: Transponder de-duplication within the interval', () => {
  it('discards a repeated read of the same code and type within the interval and keeps the first', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5_000 }),
        fc.array(
          fc.record({
            code: fc.constantFrom('A', 'B'),
            type: typeArb,
            gap: fc.integer({ min: 0, max: 8_000 }),
          }),
          { maxLength: 25 },
        ),
        (interval, reads) => {
          let t = 0;
          const batch = reads.map((r, i): IncomingTimeRecord => {
            t += r.gap;
            return {
              recordIdentifier: `rec${i}`,
              type: r.type,
              effectiveTimeMs: t,
              source: 'transponder',
              uncorrected: false,
              transponderCode: r.code,
            };
          });
          const res = ingestTimeRecords(batch, ctx({ transponderIntervalMs: interval }));
          // Reference model: keep a read unless a kept read of same code/type is within the interval.
          const kept: IncomingTimeRecord[] = [];
          for (const b of batch) {
            const dup = kept.some(
              (k) =>
                k.transponderCode === b.transponderCode &&
                k.type === b.type &&
                Math.abs(k.effectiveTimeMs - b.effectiveTimeMs) < interval,
            );
            if (!dup) kept.push(b);
          }
          expect(res.records.map((r) => r.recordIdentifier)).toEqual(
            kept.map((k) => k.recordIdentifier),
          );
          expect(res.added.length + res.discarded.length).toBe(batch.length);
          // No two stored reads of the same code/type are closer than the interval.
          for (const a of res.records)
            for (const b of res.records)
              if (a !== b && a.transponderCode === b.transponderCode && a.type === b.type)
                expect(Math.abs(a.effectiveTimeMs - b.effectiveTimeMs)).toBeGreaterThanOrEqual(
                  interval,
                );
        },
      ),
      runs,
    );
  });

  it('does not de-duplicate without an interval or for non-transponder records', () => {
    const mk = (id: string, code?: string): IncomingTimeRecord => ({
      recordIdentifier: id,
      type: 'start',
      effectiveTimeMs: 5,
      source: 'transponder',
      uncorrected: false,
      ...(code !== undefined ? { transponderCode: code } : {}),
    });
    expect(ingestTimeRecords([mk('a', 'X'), mk('b', 'X')], ctx()).added).toHaveLength(2);
    expect(
      ingestTimeRecords([mk('a'), mk('b')], ctx({ transponderIntervalMs: 1000 })).added,
    ).toHaveLength(2);
  });
});
