import { describe, expect, it } from 'vitest';
import { parseLine, parseTimeOfDay, timeOfDayToEpoch } from './parse.js';

// A fixed local date: 2026-06-15, 12:00.
const NOW = new Date(2026, 5, 15, 12, 0, 0, 0).getTime();

describe('timer listener line parsing (roadmap 5.1)', () => {
  it('parses a time of day on the current day', () => {
    const res = parseLine('12:34:56.789', { profile: 'time', type: 'finish', nowMs: NOW });
    expect(res).toMatchObject({
      ok: true,
      type: 'finish',
      deviceTapMs: new Date(2026, 5, 15, 12, 34, 56, 789).getTime(),
    });
  });

  it('takes a time with a start number in either order', () => {
    const time = new Date(2026, 5, 15, 9, 0, 0, 0).getTime();
    expect(
      parseLine('09:00:00 42', { profile: 'time-number', type: 'start', nowMs: NOW }),
    ).toMatchObject({ ok: true, type: 'start', deviceTapMs: time, startNumber: 42 });
    expect(
      parseLine('42 09:00:00.5', { profile: 'number-time', type: 'finish', nowMs: NOW }),
    ).toMatchObject({ ok: true, deviceTapMs: time + 500, startNumber: 42 });
  });

  it('parses a bare transponder code and a bare start number', () => {
    expect(parseLine('CHIP-1', { profile: 'code', type: 'finish', nowMs: NOW })).toMatchObject({
      ok: true,
      transponderCode: 'CHIP-1',
    });
    expect(parseLine('42', { profile: 'number', type: 'start', nowMs: NOW })).toMatchObject({
      ok: true,
      startNumber: 42,
    });
  });

  it('assigns a read just after midnight to the previous day and one before midnight to the next', () => {
    const afterMidnight = new Date(2026, 5, 15, 0, 5).getTime();
    const beforeMidnight = new Date(2026, 5, 15, 23, 59).getTime();
    expect(timeOfDayToEpoch('23:59:00', afterMidnight)).toBe(
      new Date(2026, 5, 14, 23, 59).getTime(),
    );
    expect(timeOfDayToEpoch('00:01:00', beforeMidnight)).toBe(
      new Date(2026, 5, 16, 0, 1).getTime(),
    );
  });

  it('accepts a comma as the fraction separator', () => {
    expect(parseTimeOfDay('12:34:56,5')).toBe(12 * 3_600_000 + 34 * 60_000 + 56 * 1000 + 500);
  });

  it('rejects empty, unmatched and invalid lines', () => {
    expect(parseLine('   ', { profile: 'time', type: 'finish', nowMs: NOW })).toMatchObject({
      ok: false,
    });
    expect(parseLine('abc', { profile: 'time', type: 'finish', nowMs: NOW })).toMatchObject({
      ok: false,
    });
    expect(parseLine('25:00:00', { profile: 'time', type: 'finish', nowMs: NOW })).toMatchObject({
      ok: false,
    });
    expect(parseLine('0', { profile: 'number', type: 'finish', nowMs: NOW })).toMatchObject({
      ok: false,
    });
  });

  it('uses a custom pattern with named groups and a type in the line', () => {
    const options = {
      profile: 'custom' as const,
      pattern: String.raw`^(?<type>start|finish)\s+(?<number>\d+)\s+(?<time>\d{2}:\d{2}:\d{2}\.\d{3})$`,
      type: 'finish' as const,
      nowMs: NOW,
    };
    expect(parseLine('start 7 10:00:00.250', options)).toMatchObject({
      ok: true,
      type: 'start',
      startNumber: 7,
      deviceTapMs: new Date(2026, 5, 15, 10, 0, 0, 250).getTime(),
    });
    expect(parseLine('nope', options)).toMatchObject({ ok: false });
  });

  it('reports a broken custom pattern and one without useful groups', () => {
    expect(
      parseLine('x', { profile: 'custom', pattern: '(', type: 'finish', nowMs: NOW }),
    ).toMatchObject({ ok: false });
    expect(
      parseLine('x', { profile: 'custom', pattern: 'x', type: 'finish', nowMs: NOW }),
    ).toMatchObject({ ok: false });
    expect(parseLine('x', { profile: 'custom', type: 'finish', nowMs: NOW })).toMatchObject({
      ok: false,
    });
  });
});
