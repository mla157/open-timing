import { TIME_RESOLUTIONS } from '@open-timing/shared';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatElapsed, resolutionStepMs, truncateMs } from './time-resolution.js';

const runs = { numRuns: 200 };
const resolutionArb = fc.constantFrom(...TIME_RESOLUTIONS);

describe('Feature: open-timing, Property 11: Truncation toward zero to the event resolution', () => {
  it('result is a multiple of r, <= t, > t - r, and equals t for r = 1', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10 ** 9 }),
        fc.constantFrom(1000, 100, 10, 1),
        (t, r) => {
          const out = truncateMs(t, r);
          expect(out % r).toBe(0);
          expect(out).toBeLessThanOrEqual(t);
          expect(out).toBeGreaterThan(t - r);
          if (r === 1) expect(out).toBe(t);
        },
      ),
      runs,
    );
  });
});

const FRACTION_DIGITS = { seconds: 0, tenths: 1, hundredths: 2, milliseconds: 3 } as const;

function parseElapsed(text: string, digits: number): number {
  const m = /^(?:(\d+):)?(\d{2}):(\d{2})(?:(\D+)(\d+))?$/u.exec(text);
  if (!m) throw new Error(`unparseable: ${text}`);
  const [, h, mm, ss, , frac] = m;
  const fraction = frac === undefined ? 0 : Number(frac.padEnd(3, '0'));
  expect(frac?.length ?? 0).toBe(digits);
  return ((Number(h ?? 0) * 60 + Number(mm)) * 60 + Number(ss)) * 1000 + fraction;
}

describe('Feature: open-timing, Property 28: Elapsed-time formatting matches the resolution', () => {
  it('shows exactly the resolution digits and parses back to the truncated time', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10 ** 9 }),
        resolutionArb,
        fc.constantFrom('de', 'en', 'en-US', 'de-AT', 'fr', 'es'),
        (t, resolution, locale) => {
          const truncated = truncateMs(t, resolutionStepMs(resolution));
          const text = formatElapsed(truncated, resolution, locale);
          expect(parseElapsed(text, FRACTION_DIGITS[resolution])).toBe(truncated);
        },
      ),
      runs,
    );
  });
});
