/**
 * Calendar export (iCalendar, RFC 5545) for an event, roadmap 3.3. Pure: the caller supplies the
 * event data and the current time.
 */
import type { IsoDate } from '@open-timing/shared';

export interface CalendarEvent {
  id: string;
  name: string;
  date: IsoDate;
  location: string;
  /** Extra text below the title, for example the link to the registration. */
  description?: string;
}

const CRLF = '\r\n';

/** Escapes a text value (RFC 5545, section 3.3.11). */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

function utf8Length(codePoint: number): number {
  return codePoint <= 0x7f ? 1 : codePoint <= 0x7ff ? 2 : codePoint <= 0xffff ? 3 : 4;
}

/** Folds a content line at 75 octets, continuation lines start with one space (RFC 5545 3.1). */
export function foldIcsLine(line: string): string {
  const parts: string[] = [];
  let current = '';
  let bytes = 0;
  for (const char of line) {
    const size = utf8Length(char.codePointAt(0) ?? 0);
    if (bytes + size > 75) {
      parts.push(current);
      current = ' ';
      bytes = 1;
    }
    current += char;
    bytes += size;
  }
  parts.push(current);
  return parts.join(CRLF);
}

function two(n: number): string {
  return String(n).padStart(2, '0');
}

function utcStamp(ms: number): string {
  const date = new Date(ms);
  return (
    `${date.getUTCFullYear()}${two(date.getUTCMonth() + 1)}${two(date.getUTCDate())}` +
    `T${two(date.getUTCHours())}${two(date.getUTCMinutes())}${two(date.getUTCSeconds())}Z`
  );
}

/** `YYYY-MM-DD` as the iCalendar date value, plus the following day (DTEND is exclusive). */
function dateValues(date: IsoDate): { start: string; end: string } | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (match === null) return undefined;
  const [, year, month, day] = match;
  const start = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (Number.isNaN(start.getTime()) || start.getUTCDate() !== Number(day)) return undefined;
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const value = (d: Date) =>
    `${d.getUTCFullYear()}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}`;
  return { start: value(start), end: value(end) };
}

/**
 * An all-day calendar file for one event. `nowMs` fills DTSTAMP (the moment the file was made),
 * so the same event produces the same file except for that line. An invalid date is a
 * programming error and throws.
 */
export function eventCalendar(event: CalendarEvent, nowMs: number): string {
  const dates = dateValues(event.date);
  if (dates === undefined) throw new Error(`Invalid event date: ${event.date}`);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//open-timing//open-timing//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:event-${event.id}@open-timing`,
    `DTSTAMP:${utcStamp(nowMs)}`,
    `DTSTART;VALUE=DATE:${dates.start}`,
    `DTEND;VALUE=DATE:${dates.end}`,
    `SUMMARY:${escapeIcsText(event.name)}`,
    ...(event.location === '' ? [] : [`LOCATION:${escapeIcsText(event.location)}`]),
    ...(event.description !== undefined && event.description !== ''
      ? [`DESCRIPTION:${escapeIcsText(event.description)}`]
      : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(foldIcsLine).join(CRLF) + CRLF;
}
