import { afterEach, describe, expect, it } from 'vitest';
import { createFormatters } from './format';

const de = createFormatters('de');
const en = createFormatters('en');

describe('formatters (Req 13.5)', () => {
  it('formats numbers with the separators of the language', () => {
    expect(de.number(1234.5)).toBe('1.234,5');
    expect(en.number(1234.5)).toBe('1,234.5');
    expect(de.number(0.25, { style: 'percent' })).toMatch(/^25\s?%$/);
  });

  it('formats elapsed times at the event resolution with the decimal separator of the language', () => {
    expect(de.elapsed(754_567, 'milliseconds')).toBe('12:34,567');
    expect(en.elapsed(754_567, 'milliseconds')).toBe('12:34.567');
    expect(de.elapsed(754_560, 'hundredths')).toBe('12:34,56');
    expect(en.elapsed(754_500, 'tenths')).toBe('12:34.5');
    expect(en.elapsed(754_000, 'seconds')).toBe('12:34');
    expect(en.elapsed(3_754_567, 'milliseconds')).toBe('1:02:34.567');
  });

  describe('dates', () => {
    const zone = process.env['TZ'];
    afterEach(() => {
      if (zone === undefined) delete process.env['TZ'];
      else process.env['TZ'] = zone;
    });

    it('formats a calendar date as that same day, whatever the time zone', () => {
      // `new Date('2025-06-01')` is UTC midnight: in Los Angeles that would print May 31st.
      for (const tz of ['Pacific/Honolulu', 'UTC', 'Pacific/Auckland']) {
        process.env['TZ'] = tz;
        expect(
          de.isoDate('2025-06-01', { day: '2-digit', month: '2-digit', year: 'numeric' }),
        ).toBe('01.06.2025');
        expect(
          en.isoDate('2025-06-01', { day: '2-digit', month: '2-digit', year: 'numeric' }),
        ).toBe('06/01/2025');
      }
    });

    it('returns text that is not a calendar date unchanged', () => {
      expect(de.isoDate('soon')).toBe('soon');
    });

    it('formats an instant in the language of the page', () => {
      const instant = Date.UTC(2025, 5, 1, 9, 30, 15);
      expect(
        de.dateTime(instant, { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC' }),
      ).toBe('01.06.2025, 09:30:15');
      expect(en.time(instant, { timeStyle: 'medium', timeZone: 'UTC' })).toMatch(/^9:30:15\sAM$/);
    });
  });

  it('sorts with the rules of the language', () => {
    expect(['Zoe', 'Ärmel', 'Anna'].sort(de.collator.compare)).toEqual(['Anna', 'Ärmel', 'Zoe']);
    expect(['10', '9'].sort(de.collator.compare)).toEqual(['9', '10']);
  });
});
