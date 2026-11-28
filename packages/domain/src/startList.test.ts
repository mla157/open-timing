import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Registration } from '@open-timing/shared';
import { generateStartList } from './startList.js';
import type { StartListOrder } from './startList.js';

const runs = { numRuns: 100 };
type Entry = Pick<Registration, 'id' | 'startNumber' | 'startTime'>;

const order = fc.constantFrom<StartListOrder>('random', 'registration_time', 'manual');
const interval = fc.integer({ min: 1, max: 600_000 });
const first = fc.integer({ min: 0, max: 2_000_000_000 });
const seed = fc.integer({ min: 1, max: 2 ** 31 - 2 });

/** Deterministic LCG for the injectable RNG. */
function lcg(s: number): () => number {
  let state = s;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

const fresh = (n: number): Entry[] => Array.from({ length: n }, (_, i) => ({ id: `r${i}` }));

describe('Feature: open-timing, Property 6: Start-list assignment is unique and interval-spaced', () => {
  it('assigns unique numbers and interval-spaced times in the selected order', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 40 }),
        order,
        interval,
        first,
        seed,
        (n, ord, step, firstStartTime, s) => {
          const regs = fresh(n);
          const manualOrder = lcgShuffle(
            regs.map((r) => r.id),
            s,
          );
          const result = generateStartList(regs, {
            order: ord,
            startInterval: step,
            firstStartTime,
            rng: lcg(s),
            manualOrder,
          });
          expect(result).toHaveLength(n);
          expect(new Set(result.map((r) => r.startNumber)).size).toBe(n);
          const byTime = [...result].sort((a, b) => a.startTime! - b.startTime!);
          byTime.forEach((r, i) => {
            expect(r.startTime).toBe(firstStartTime + i * step);
            expect(r.startNumber).toBe(i + 1);
          });
          if (ord === 'registration_time') {
            expect(byTime.map((r) => r.id)).toEqual(regs.map((r) => r.id));
          }
          if (ord === 'manual') {
            expect(byTime.map((r) => r.id)).toEqual(manualOrder);
          }
        },
      ),
      runs,
    );
  });

  it('is deterministic for a fixed rng', () => {
    const opts = { order: 'random' as const, startInterval: 60_000, firstStartTime: 0 };
    const a = generateStartList(fresh(10), { ...opts, rng: lcg(42) });
    const b = generateStartList(fresh(10), { ...opts, rng: lcg(42) });
    expect(a).toEqual(b);
  });
});

function lcgShuffle(ids: string[], s: number): string[] {
  const rng = lcg(s);
  const out = [...ids];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

describe('Feature: open-timing, Property 7: Regeneration preserves existing assignments', () => {
  it('keeps existing numbers and times and assigns unique ones to the rest', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 30 }),
        fc.integer({ min: 0, max: 30 }),
        order,
        interval,
        first,
        seed,
        (assignedCount, newCount, ord, step, firstStartTime, s) => {
          const initial = generateStartList(fresh(assignedCount), {
            order: 'registration_time',
            startInterval: step,
            firstStartTime,
          });
          // Drop some assignments from the middle to simulate later registrations and gaps.
          const added = Array.from({ length: newCount }, (_, i) => ({ id: `n${i}` }) as Entry);
          const regs: Entry[] = [...initial, ...added];
          const result = generateStartList(regs, {
            order: ord,
            startInterval: step,
            firstStartTime,
            rng: lcg(s),
            manualOrder: lcgShuffle(
              added.map((a) => a.id),
              s,
            ),
          });

          initial.forEach((before, i) => {
            expect(result[i]).toEqual(before);
          });
          expect(
            result.every((r) => r.startNumber !== undefined && r.startTime !== undefined),
          ).toBe(true);
          expect(new Set(result.map((r) => r.startNumber)).size).toBe(result.length);
          expect(new Set(result.map((r) => r.startTime)).size).toBe(result.length);
          const maxBefore = Math.max(-Infinity, ...initial.map((r) => r.startTime!));
          result.slice(assignedCount).forEach((r) => expect(r.startTime! > maxBefore).toBe(true));
        },
      ),
      runs,
    );
  });

  it('is idempotent once everything is assigned', () => {
    const once = generateStartList(fresh(5), {
      order: 'random',
      startInterval: 1000,
      firstStartTime: 0,
    });
    expect(
      generateStartList(once, { order: 'random', startInterval: 1000, firstStartTime: 0 }),
    ).toEqual(once);
  });
});
