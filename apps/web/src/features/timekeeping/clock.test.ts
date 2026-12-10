import { describe, expect, it } from 'vitest';
import { formatTimeOfDayInput, msOfDay, parseTimeOfDay, withMsOfDay } from './clock';

/** An epoch time on a fixed local day, so the tests do not depend on the time zone. */
const local = (hours: number, minutes: number, seconds: number, ms: number): number =>
  new Date(2026, 5, 15, hours, minutes, seconds, ms).getTime();

describe('parseTimeOfDay', () => {
  it('reads HH:MM:SS with an optional fraction', () => {
    expect(parseTimeOfDay('10:32:05.120')).toBe(10 * 3_600_000 + 32 * 60_000 + 5_000 + 120);
    expect(parseTimeOfDay('10:32:05')).toBe(10 * 3_600_000 + 32 * 60_000 + 5_000);
    expect(parseTimeOfDay('10:32:05,5')).toBe(10 * 3_600_000 + 32 * 60_000 + 5_000 + 500);
    expect(parseTimeOfDay(' 0:00:00.001 ')).toBe(1);
  });

  it('rejects impossible or malformed times', () => {
    for (const text of ['24:00:00', '10:60:00', '10:00:60', '10:32', 'abc', '10:32:05.1234']) {
      expect(parseTimeOfDay(text), text).toBeUndefined();
    }
  });
});

describe('formatTimeOfDayInput', () => {
  it('writes HH:MM:SS.mmm and parses back to the same value', () => {
    const value = 10 * 3_600_000 + 32 * 60_000 + 5_000 + 120;
    expect(formatTimeOfDayInput(value)).toBe('10:32:05.120');
    expect(parseTimeOfDay(formatTimeOfDayInput(value))).toBe(value);
  });
});

describe('msOfDay and withMsOfDay', () => {
  it('reads the time of day and moves a time without changing the day', () => {
    const epoch = local(10, 32, 5, 120);
    expect(msOfDay(epoch)).toBe(10 * 3_600_000 + 32 * 60_000 + 5_000 + 120);
    expect(withMsOfDay(epoch, 1234)).toBe(local(0, 0, 1, 234));
    // Round trip: the same time of day keeps the value.
    expect(withMsOfDay(epoch, msOfDay(epoch))).toBe(epoch);
  });
});
