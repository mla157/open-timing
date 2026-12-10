import { describe, expect, it } from 'vitest';
import { SUGGESTION_WINDOW_MS, suggestStartAssignee } from './auto-assign';
import type { Participant } from './display-records';

function participant(
  startNumber: number | undefined,
  startTime: number | undefined,
  overrides: Partial<Participant> = {},
): Participant {
  return {
    id: `r-${startNumber ?? 'none'}`,
    startNumber,
    firstName: 'Test',
    lastName: `Nr ${startNumber ?? '?'}`,
    startTime,
    participationStatus: 'ok',
    ...overrides,
  };
}

const T0 = 1_700_000_000_000;
const record = (type: 'start' | 'finish', effectiveTimeMs: number) => ({
  type,
  effectiveTimeMs,
});
const started = (numbers: number[]) => new Set(numbers);

describe('suggestStartAssignee', () => {
  it('suggests the participant whose scheduled start is nearest to the record', () => {
    const schedule = [
      participant(1, T0),
      participant(2, T0 + 60_000),
      participant(3, T0 + 120_000),
    ];
    const suggestion = suggestStartAssignee(record('start', T0 + 70_000), schedule, started([]));
    expect(suggestion?.participant.startNumber).toBe(2);
    expect(suggestion?.startTime).toBe(T0 + 60_000);
    expect(suggestion?.deltaMs).toBe(10_000);
  });

  it('has no suggestion for a finish record', () => {
    const schedule = [participant(1, T0)];
    expect(suggestStartAssignee(record('finish', T0), schedule, started([]))).toBeUndefined();
  });

  it('leaves out participants that already have a start record', () => {
    const schedule = [participant(1, T0), participant(2, T0 + 60_000)];
    const suggestion = suggestStartAssignee(record('start', T0), schedule, started([1]));
    expect(suggestion?.participant.startNumber).toBe(2);
  });

  it('does not suggest somebody outside the window', () => {
    const schedule = [participant(1, T0)];
    expect(
      suggestStartAssignee(record('start', T0 + SUGGESTION_WINDOW_MS + 1), schedule, started([])),
    ).toBeUndefined();
    expect(
      suggestStartAssignee(record('start', T0 + SUGGESTION_WINDOW_MS), schedule, started([]))
        ?.participant.startNumber,
    ).toBe(1);
  });

  it('prefers the earlier start on an equal distance, then the lower number', () => {
    const schedule = [participant(2, T0 + 30_000), participant(1, T0 - 30_000)];
    expect(
      suggestStartAssignee(record('start', T0), schedule, started([]))?.participant.startNumber,
    ).toBe(1);
    const same = [participant(5, T0), participant(3, T0)];
    expect(
      suggestStartAssignee(record('start', T0), same, started([]))?.participant.startNumber,
    ).toBe(3);
  });

  it('ignores schedule entries without a start number or start time', () => {
    const schedule = [participant(undefined, T0), participant(4, undefined), participant(6, T0)];
    expect(
      suggestStartAssignee(record('start', T0), schedule, started([]))?.participant.startNumber,
    ).toBe(6);
  });

  it('takes the window as a parameter', () => {
    const schedule = [participant(1, T0)];
    expect(
      suggestStartAssignee(record('start', T0 + 5000), schedule, started([]), 1000),
    ).toBeUndefined();
  });
});
