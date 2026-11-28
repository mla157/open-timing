import type { TimeResolution } from '@open-timing/shared';

const STEP_MS: Record<TimeResolution, number> = {
  seconds: 1000,
  tenths: 100,
  hundredths: 10,
  milliseconds: 1,
};

const FRACTION_DIGITS: Record<TimeResolution, number> = {
  seconds: 0,
  tenths: 1,
  hundredths: 2,
  milliseconds: 3,
};

/** Step size r in milliseconds for a time resolution (Req 19.1). */
export function resolutionStepMs(resolution: TimeResolution): number {
  return STEP_MS[resolution];
}

/** Elapsed time at full 1 ms resolution (Req 5.6, 19.3, 19.4). */
export function elapsedMs(startMs: number, finishMs: number): number {
  return finishMs - startMs;
}

/** Truncates t toward zero to a multiple of the step r (Req 19.4). */
export function truncateMs(t: number, r: number): number {
  return t - (t % r);
}

function decimalSeparator(locale: string): string {
  const part = new Intl.NumberFormat(locale).formatToParts(1.1).find((p) => p.type === 'decimal');
  return part?.value ?? '.';
}

const pad = (n: number, width: number): string => String(n).padStart(width, '0');

/**
 * Formats an already truncated elapsed time as `[h:]mm:ss[<sep>fraction]` with exactly
 * the number of fractional digits of the resolution and the locale's decimal separator.
 * Never rounds (Req 13.5, 19.8).
 */
export function formatElapsed(
  truncatedMs: number,
  resolution: TimeResolution,
  locale: string,
): string {
  const sign = truncatedMs < 0 ? '-' : '';
  const abs = Math.abs(truncatedMs);
  const totalSeconds = Math.floor(abs / 1000);
  const ms = abs % 1000;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  let out =
    hours > 0
      ? `${hours}:${pad(minutes, 2)}:${pad(seconds, 2)}`
      : `${pad(minutes, 2)}:${pad(seconds, 2)}`;
  const digits = FRACTION_DIGITS[resolution];
  if (digits > 0) {
    out += decimalSeparator(locale) + pad(ms, 3).slice(0, digits);
  }
  return sign + out;
}
