import { formatElapsed } from '@open-timing/domain';
import type { TimeResolution } from '@open-timing/shared';

/** Number, date and time formatting in one language (Req 13.5). */
export interface Formatters {
  readonly locale: string;
  /** `1234.5` gives `1.234,5` in German and `1,234.5` in English. */
  number(value: number, options?: Intl.NumberFormatOptions): string;
  /**
   * A calendar date (`YYYY-MM-DD`, as the API stores event dates). It has no time zone, so it is
   * formatted as the same day everywhere.
   */
  isoDate(value: string, options?: Intl.DateTimeFormatOptions): string;
  /** An instant (epoch milliseconds) as date and time in the browser's time zone. */
  dateTime(epochMs: number, options?: Intl.DateTimeFormatOptions): string;
  /** An instant as time of day, with seconds. */
  time(epochMs: number, options?: Intl.DateTimeFormatOptions): string;
  /** A truncated elapsed time at the event's resolution, never rounded (Req 19.8). */
  elapsed(truncatedMs: number, resolution: TimeResolution): string;
  /** Compares texts in the language's sort order (umlauts, case). */
  collator: Intl.Collator;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function createFormatters(locale: string): Formatters {
  const cache = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();
  const cached = <T extends Intl.NumberFormat | Intl.DateTimeFormat>(
    kind: 'n' | 'd',
    options: object | undefined,
    create: () => T,
  ): T => {
    const key = `${kind}:${JSON.stringify(options ?? {})}`;
    let value = cache.get(key) as T | undefined;
    if (value === undefined) {
      value = create();
      cache.set(key, value);
    }
    return value;
  };
  const dates = (options: Intl.DateTimeFormatOptions) =>
    cached('d', options, () => new Intl.DateTimeFormat(locale, options));

  return {
    locale,
    number: (value, options) =>
      cached('n', options, () => new Intl.NumberFormat(locale, options)).format(value),
    isoDate: (value, options = { dateStyle: 'medium' }) => {
      const match = ISO_DATE.exec(value);
      if (match === null) return value;
      const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
      return dates({ ...options, timeZone: 'UTC' }).format(date);
    },
    dateTime: (epochMs, options = { dateStyle: 'medium', timeStyle: 'short' }) =>
      dates(options).format(epochMs),
    time: (epochMs, options = { timeStyle: 'medium' }) => dates(options).format(epochMs),
    elapsed: (truncatedMs, resolution) => formatElapsed(truncatedMs, resolution, locale),
    collator: new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }),
  };
}
