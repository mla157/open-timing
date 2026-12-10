import { PARTICIPATION_STATUSES, TIME_RESOLUTIONS } from '@open-timing/shared';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { calculateResults, type ResultRecord, type ResultRegistration } from './results.js';
import { resolutionStepMs, truncateMs } from './time-resolution.js';

const runs = { numRuns: 200 };
const resolutionArb = fc.constantFrom(...TIME_RESOLUTIONS);
const elapsedArb = fc.integer({ min: 0, max: 100_000 });

/** Small time range so ties are frequent. */
const tieElapsedArb = fc.integer({ min: 0, max: 5000 });

interface Scenario {
  regs: ResultRegistration[];
  records: ResultRecord[];
}

const rec = (id: string, type: 'start' | 'finish', effectiveTimeMs: number): ResultRecord => ({
  registrationId: id,
  type,
  effectiveTimeMs,
  deleted: false,
});

/** Registrations with optional start/finish records and statuses. */
const scenarioArb = (elapsed: fc.Arbitrary<number>): fc.Arbitrary<Scenario> =>
  fc
    .array(
      fc.record({
        status: fc.constantFrom(...PARTICIPATION_STATUSES),
        group: fc.constantFrom<string | undefined>(undefined, 'g1', 'g2'),
        start: fc.option(fc.integer({ min: 0, max: 1_000_000 }), { nil: undefined }),
        elapsed: fc.option(elapsed, { nil: undefined }),
        hasFinish: fc.boolean(),
      }),
      { maxLength: 25 },
    )
    .map((rows) => {
      const regs: ResultRegistration[] = [];
      const records: ResultRecord[] = [];
      rows.forEach((row, i) => {
        const id = `r${i}`;
        regs.push({
          id,
          participationStatus: row.status,
          ...(row.group === undefined ? {} : { ageGroupId: row.group }),
        });
        if (row.start !== undefined) records.push(rec(id, 'start', row.start));
        if (row.hasFinish) {
          records.push(rec(id, 'finish', (row.start ?? 500) + (row.elapsed ?? 1000)));
        }
      });
      return { regs, records };
    });

/** Reference rank: 1 + number of strictly smaller truncated times. */
function expectedRanks(times: number[]): number[] {
  return times.map((t) => 1 + times.filter((o) => o < t).length);
}

describe('Feature: open-timing, Property 12: Standard competition ranking over truncated times', () => {
  it('ranks ties equally and skips ranks, overall and per age group', () => {
    fc.assert(
      fc.property(scenarioArb(tieElapsedArb), resolutionArb, ({ regs, records }, resolution) => {
        const results = calculateResults(regs, records, resolution);
        const ranked = results.filter((r) => r.overallRank !== undefined);
        const overall = expectedRanks(ranked.map((r) => r.elapsedTruncatedMs as number));
        expect(ranked.map((r) => r.overallRank)).toEqual(overall);

        for (const g of ['g1', 'g2']) {
          const inGroup = ranked.filter(
            (r) => regs.find((x) => x.id === r.registrationId)?.ageGroupId === g,
          );
          expect(inGroup.map((r) => r.ageGroupRank)).toEqual(
            expectedRanks(inGroup.map((r) => r.elapsedTruncatedMs as number)),
          );
        }
        // Ungrouped registrations get no age group rank.
        for (const r of ranked) {
          if (regs.find((x) => x.id === r.registrationId)?.ageGroupId === undefined) {
            expect(r.ageGroupRank).toBeUndefined();
          }
        }
      }),
      runs,
    );
  });

  it('at millisecond resolution two registrations tie exactly when full elapsed times are equal', () => {
    fc.assert(
      fc.property(scenarioArb(tieElapsedArb), ({ regs, records }) => {
        const ranked = calculateResults(regs, records, 'milliseconds').filter(
          (r) => r.overallRank !== undefined,
        );
        for (const a of ranked) {
          for (const b of ranked) {
            expect(a.overallRank === b.overallRank).toBe(a.elapsedMsFull === b.elapsedMsFull);
          }
        }
      }),
      runs,
    );
  });

  it('yields 1, 1, 3 for two tied winners', () => {
    const regs: ResultRegistration[] = ['a', 'b', 'c'].map((id) => ({
      id,
      participationStatus: 'ok',
    }));
    const records = [
      rec('a', 'start', 0),
      rec('a', 'finish', 1000),
      rec('b', 'start', 0),
      rec('b', 'finish', 1000),
      rec('c', 'start', 0),
      rec('c', 'finish', 2000),
    ];
    const ranks = calculateResults(regs, records, 'seconds').map((r) => r.overallRank);
    expect(ranks).toEqual([1, 1, 3]);
  });
});

describe('Feature: open-timing, Property 8: Elapsed time is finish minus start', () => {
  it('full-resolution elapsed equals finish minus start', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10 ** 12 }),
        elapsedArb,
        resolutionArb,
        (start, elapsed, resolution) => {
          const [result] = calculateResults(
            [{ id: 'x', participationStatus: 'ok' }],
            [rec('x', 'start', start), rec('x', 'finish', start + elapsed)],
            resolution,
          );
          expect(result?.status).toBe('ok');
          expect(result?.elapsedMsFull).toBe(elapsed);
          expect(result?.elapsedTruncatedMs).toBe(
            truncateMs(elapsed, resolutionStepMs(resolution)),
          );
        },
      ),
      runs,
    );
  });
});

describe('Feature: open-timing, Property 9: Incomplete classification', () => {
  it('is incomplete iff there is a finish record but no start record', () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.boolean(),
        fc.integer({ min: 0, max: 10 ** 9 }),
        resolutionArb,
        (hasStart, hasFinish, t, resolution) => {
          const records: ResultRecord[] = [];
          if (hasStart) records.push(rec('x', 'start', t));
          if (hasFinish) records.push(rec('x', 'finish', t + 1234));
          const [result] = calculateResults(
            [{ id: 'x', participationStatus: 'ok' }],
            records,
            resolution,
          );
          expect(result?.status === 'incomplete').toBe(hasFinish && !hasStart);
          if (result?.status === 'incomplete') {
            expect(result.overallRank).toBeUndefined();
            expect(result.elapsedMsFull).toBeUndefined();
          }
        },
      ),
      runs,
    );
  });

  it('is incomplete when the finish lies before the start', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10 ** 9 }),
        fc.integer({ min: 1, max: 10 ** 6 }),
        resolutionArb,
        (start, gap, resolution) => {
          const [result] = calculateResults(
            [{ id: 'x', participationStatus: 'ok' }],
            [rec('x', 'start', start), rec('x', 'finish', start - gap)],
            resolution,
          );
          expect(result?.status).toBe('incomplete');
          expect(result?.overallRank).toBeUndefined();
          expect(result?.elapsedMsFull).toBeUndefined();
          expect(result?.elapsedTruncatedMs).toBeUndefined();
        },
      ),
      runs,
    );
  });
});

describe('Feature: open-timing, Property 10: Non-finishing statuses are excluded from ranking', () => {
  it('DNS, DNF and DSQ get no rank and keep their status', () => {
    fc.assert(
      fc.property(scenarioArb(elapsedArb), resolutionArb, ({ regs, records }, resolution) => {
        const results = calculateResults(regs, records, resolution);
        expect(results).toHaveLength(regs.length);
        results.forEach((r, i) => {
          const status = regs[i]?.participationStatus;
          if (status === 'DNS' || status === 'DNF' || status === 'DSQ') {
            expect(r.status).toBe(status);
            expect(r.overallRank).toBeUndefined();
            expect(r.ageGroupRank).toBeUndefined();
          }
        });
      }),
      runs,
    );
  });
});

describe('Feature: open-timing, Property 13: Changing resolution equals a fresh calculation', () => {
  it('recalculating from full-resolution records at a new resolution equals a fresh calculation', () => {
    fc.assert(
      fc.property(
        scenarioArb(tieElapsedArb),
        resolutionArb,
        resolutionArb,
        ({ regs, records }, from, to) => {
          // Calculating at another resolution first must not influence the later calculation.
          calculateResults(regs, records, from);
          const recalculated = calculateResults(regs, records, to);
          const fresh = calculateResults(structuredClone(regs), structuredClone(records), to);
          expect(recalculated).toEqual(fresh);
          for (const r of recalculated) {
            if (r.elapsedMsFull !== undefined) {
              expect(r.elapsedTruncatedMs).toBe(truncateMs(r.elapsedMsFull, resolutionStepMs(to)));
            }
          }
        },
      ),
      runs,
    );
  });
});

describe('Feature: open-timing, Property 30: Results do not depend on server receive time', () => {
  it('different server receive times yield identical results', () => {
    fc.assert(
      fc.property(
        scenarioArb(tieElapsedArb),
        resolutionArb,
        fc.array(fc.integer({ min: 0, max: 10 ** 13 }), { minLength: 1, maxLength: 5 }),
        fc.array(fc.integer({ min: 0, max: 10 ** 13 }), { minLength: 1, maxLength: 5 }),
        ({ regs, records }, resolution, receiveA, receiveB) => {
          const withReceive = (times: number[]) =>
            records.map((r, i) => ({
              ...r,
              serverReceivedAt: times[i % times.length] ?? 0,
            }));
          const a = calculateResults(regs, withReceive(receiveA), resolution);
          const b = calculateResults(regs, withReceive(receiveB), resolution);
          expect(a).toEqual(b);
        },
      ),
      runs,
    );
  });
});
