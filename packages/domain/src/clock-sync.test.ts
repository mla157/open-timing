import { describe, expect, it } from 'vitest';
import {
  computeClockMeasurement,
  computeEffectiveTimeMs,
  evaluateSyncWarnings,
  resolveClockCorrection,
} from './clock-sync.js';

describe('computeEffectiveTimeMs', () => {
  it('adds the applied offset to the device tap time', () => {
    expect(computeEffectiveTimeMs(1_000_000, 42)).toBe(1_000_042);
    expect(computeEffectiveTimeMs(1_000_000, -42)).toBe(999_958);
    expect(computeEffectiveTimeMs(1_000_000, 0)).toBe(1_000_000);
  });
});

describe('computeClockMeasurement', () => {
  it('computes offset and half-round-trip uncertainty', () => {
    // Device is 500ms behind server; 40ms RTT symmetric, 2ms server processing.
    const m = computeClockMeasurement({
      deviceSentMs: 1000,
      serverReceivedMs: 1520,
      serverSentMs: 1522,
      deviceReceivedMs: 1042,
    });
    expect(m.offsetMs).toBe(500);
    expect(m.uncertaintyMs).toBe(20);
  });

  it('yields zero offset for synchronized clocks', () => {
    const m = computeClockMeasurement({
      deviceSentMs: 100,
      serverReceivedMs: 110,
      serverSentMs: 110,
      deviceReceivedMs: 120,
    });
    expect(m).toEqual({ offsetMs: 0, uncertaintyMs: 10 });
  });
});

describe('resolveClockCorrection', () => {
  it('applies offset 0 and marks uncorrected without a measurement', () => {
    expect(resolveClockCorrection(undefined)).toEqual({
      appliedOffsetMs: 0,
      offsetUncertaintyMs: undefined,
      uncorrected: true,
    });
    expect(resolveClockCorrection(null).uncorrected).toBe(true);
  });

  it('applies the latest measurement otherwise', () => {
    expect(resolveClockCorrection({ offsetMs: -7, uncertaintyMs: 3 })).toEqual({
      appliedOffsetMs: -7,
      offsetUncertaintyMs: 3,
      uncorrected: false,
    });
  });
});

describe('evaluateSyncWarnings', () => {
  it('warns when not synchronized', () => {
    expect(evaluateSyncWarnings(undefined)).toEqual(['not-synchronized']);
  });

  it('has no warning at or below the default threshold of 100 ms', () => {
    expect(evaluateSyncWarnings({ offsetMs: -100, uncertaintyMs: 100 })).toEqual([]);
  });

  it('warns on offset and uncertainty above the threshold', () => {
    expect(evaluateSyncWarnings({ offsetMs: 101, uncertaintyMs: 5 })).toEqual([
      'offset-exceeds-threshold',
    ]);
    expect(evaluateSyncWarnings({ offsetMs: -101, uncertaintyMs: 5 })).toEqual([
      'offset-exceeds-threshold',
    ]);
    expect(evaluateSyncWarnings({ offsetMs: 0, uncertaintyMs: 101 })).toEqual([
      'uncertainty-exceeds-threshold',
    ]);
    expect(evaluateSyncWarnings({ offsetMs: 200, uncertaintyMs: 200 })).toHaveLength(2);
  });

  it('uses a configured threshold', () => {
    expect(evaluateSyncWarnings({ offsetMs: 150, uncertaintyMs: 10 }, 200)).toEqual([]);
    expect(evaluateSyncWarnings({ offsetMs: 30, uncertaintyMs: 10 }, 20)).toEqual([
      'offset-exceeds-threshold',
    ]);
  });
});
