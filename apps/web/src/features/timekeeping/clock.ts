/**
 * Time display helpers of the timekeeping view (Req 6.3, 6.7, 20.3). Pure, no React.
 */
import type { Formatters } from '../../i18n';
import type { Participant } from './display-records';

/** The time of day with 0 to 3 fractional digits, in 24-hour form, in the active language. */
export function formatTimeOfDay(
  format: Pick<Formatters, 'time'>,
  epochMs: number,
  fractionDigits: 0 | 1 | 2 | 3,
): string {
  const options: Intl.DateTimeFormatOptions = {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  };
  if (fractionDigits !== 0) options.fractionalSecondDigits = fractionDigits;
  return format.time(epochMs, options);
}

const pad = (value: number): string => String(value).padStart(2, '0');

/**
 * `MM:SS`, or `H:MM:SS` from one hour on. Whole seconds, rounded up: the display shows `00:01`
 * until the start, and `00:00` at the start.
 */
export function formatCountdown(remainingMs: number): string {
  const total = Math.max(0, Math.ceil(remainingMs / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`;
}

/** The scheduled starts, earliest first. Participants marked DNS do not start and are left out. */
export function startSchedule(participants: readonly Participant[]): Participant[] {
  return participants
    .filter(
      (p) =>
        p.startTime !== undefined && p.startNumber !== undefined && p.participationStatus !== 'DNS',
    )
    .sort((a, b) => (a.startTime ?? 0) - (b.startTime ?? 0));
}

/** The first scheduled start after `nowMs` (Req 6.7). `schedule` comes from `startSchedule`. */
export function findNextStart(
  schedule: readonly Participant[],
  nowMs: number,
): Participant | undefined {
  return schedule.find((p) => (p.startTime ?? 0) > nowMs);
}

/** Milliseconds of the day of an epoch time (00:00:00.000 = 0), in the browser's time zone. */
export function msOfDay(epochMs: number): number {
  const date = new Date(epochMs);
  return (
    date.getHours() * 3_600_000 +
    date.getMinutes() * 60_000 +
    date.getSeconds() * 1000 +
    date.getMilliseconds()
  );
}

/** Moves an epoch time to another time of day, keeping the calendar day. */
export function withMsOfDay(epochMs: number, timeOfDayMs: number): number {
  return epochMs - msOfDay(epochMs) + timeOfDayMs;
}

/** `HH:MM:SS.mmm` of a time of day: the editable form, independent of the language. */
export function formatTimeOfDayInput(timeOfDayMs: number): string {
  const hours = Math.floor(timeOfDayMs / 3_600_000);
  const minutes = Math.floor((timeOfDayMs % 3_600_000) / 60_000);
  const seconds = Math.floor((timeOfDayMs % 60_000) / 1000);
  const ms = timeOfDayMs % 1000;
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}.${String(ms).padStart(3, '0')}`;
}

const TIME_OF_DAY = /^(\d{1,2}):(\d{2}):(\d{2})(?:[.,](\d{1,3}))?$/;

/** Parses `HH:MM:SS[.fff]` (a comma works too) into a time of day; undefined when invalid. */
export function parseTimeOfDay(text: string): number | undefined {
  const match = TIME_OF_DAY.exec(text.trim());
  if (match === null) return undefined;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  const ms = Number((match[4] ?? '').padEnd(3, '0'));
  if (hours > 23 || minutes > 59 || seconds > 59) return undefined;
  return hours * 3_600_000 + minutes * 60_000 + seconds * 1000 + ms;
}
