import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  computeEffectiveTimeMs,
  resolveClockCorrection,
  type ClockMeasurement,
} from './clock-sync.js';

const runs = { numRuns: 200 };
const tapMs = fc.integer({ min: 0, max: 4_000_000_000_000 });
const measurement: fc.Arbitrary<ClockMeasurement> = fc.record({
  offsetMs: fc.integer({ min: -10_000_000, max: 10_000_000 }),
  uncertaintyMs: fc.integer({ min: 0, max: 10_000 }),
});

describe('Feature: open-timing, Property 21: Effective time equals device tap time plus applied offset', () => {
  it('effective time = tap + applied offset; raw tap, offset and uncertainty are retained', () => {
    fc.assert(
      fc.property(tapMs, measurement, (tap, m) => {
        const c = resolveClockCorrection(m);
        const effective = computeEffectiveTimeMs(tap, c.appliedOffsetMs);
        expect(effective).toBe(tap + m.offsetMs);
        expect(Number.isInteger(effective)).toBe(true);
        expect(effective - c.appliedOffsetMs).toBe(tap);
        expect(c.appliedOffsetMs).toBe(m.offsetMs);
        expect(c.offsetUncertaintyMs).toBe(m.uncertaintyMs);
      }),
      runs,
    );
  });

  it('without a measurement the effective time equals the tap time', () => {
    fc.assert(
      fc.property(tapMs, (tap) => {
        expect(computeEffectiveTimeMs(tap, resolveClockCorrection(undefined).appliedOffsetMs)).toBe(
          tap,
        );
      }),
      runs,
    );
  });
});

describe('Feature: open-timing, Property 31: Uncorrected flag reflects missing synchronization', () => {
  it('no measurement: offset 0 and flagged uncorrected', () => {
    fc.assert(
      fc.property(fc.constantFrom(null, undefined), (none) => {
        const c = resolveClockCorrection(none);
        expect(c.appliedOffsetMs).toBe(0);
        expect(c.uncorrected).toBe(true);
        expect(c.offsetUncertaintyMs).toBeUndefined();
      }),
      runs,
    );
  });

  it('with a measurement: most recent offset applied and not flagged', () => {
    fc.assert(
      fc.property(fc.array(measurement, { minLength: 1, maxLength: 10 }), (history) => {
        const latest = history[history.length - 1];
        const c = resolveClockCorrection(latest);
        expect(c.uncorrected).toBe(false);
        expect(c.appliedOffsetMs).toBe(latest?.offsetMs);
      }),
      runs,
    );
  });
});
