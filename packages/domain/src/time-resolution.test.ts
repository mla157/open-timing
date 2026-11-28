import { describe, expect, it } from 'vitest';
import { elapsedMs, formatElapsed, resolutionStepMs, truncateMs } from './time-resolution.js';

describe('time resolution', () => {
  it('maps resolutions to step sizes', () => {
    expect(resolutionStepMs('seconds')).toBe(1000);
    expect(resolutionStepMs('tenths')).toBe(100);
    expect(resolutionStepMs('hundredths')).toBe(10);
    expect(resolutionStepMs('milliseconds')).toBe(1);
  });

  it('computes elapsed time', () => {
    expect(elapsedMs(1000, 13_567)).toBe(12_567);
  });

  it('truncates toward zero without rounding', () => {
    expect(truncateMs(12_349, 10)).toBe(12_340);
    expect(truncateMs(12_999, 1000)).toBe(12_000);
    expect(truncateMs(12_349, 1)).toBe(12_349);
  });

  it('formats with locale decimal separator and resolution digits', () => {
    const t = 754_567;
    expect(formatElapsed(t, 'milliseconds', 'de')).toBe('12:34,567');
    expect(formatElapsed(t, 'milliseconds', 'en')).toBe('12:34.567');
    expect(formatElapsed(754_560, 'hundredths', 'en')).toBe('12:34.56');
    expect(formatElapsed(754_500, 'tenths', 'de')).toBe('12:34,5');
    expect(formatElapsed(754_000, 'seconds', 'de')).toBe('12:34');
    expect(formatElapsed(3_723_007, 'milliseconds', 'en')).toBe('1:02:03.007');
  });
});
