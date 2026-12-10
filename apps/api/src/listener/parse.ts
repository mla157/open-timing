/**
 * Line parsing for the timer-box listener (roadmap 5.1).
 *
 * Finish-line hardware and RFID readers write text lines to a serial port (usually bridged to
 * TCP) or post them over HTTP. The listener understands a few common shapes out of the box and
 * any shape through a custom regular expression with named groups.
 *
 * Pure functions only: no sockets, no clock. The caller passes `nowMs`, so a test can decide
 * what "today" means.
 */
import type { RecordType } from '@open-timing/shared';

/** A time of day: `HH:MM:SS` with an optional fraction of 1 to 3 digits (a comma works). */
const TIME = String.raw`\d{1,2}:\d{2}:\d{2}(?:[.,]\d{1,3})?`;
const NUMBER = String.raw`\d{1,9}`;
const CODE = String.raw`[A-Za-z0-9._:-]{1,100}`;

export const LINE_PROFILES = [
  'time',
  'time-number',
  'number-time',
  'number',
  'code',
  'custom',
] as const;
export type LineProfileId = (typeof LINE_PROFILES)[number];

interface Profile {
  readonly pattern: RegExp;
  readonly description: string;
}

/** Built-in line shapes. The custom profile uses a pattern of the operator instead. */
export const LINE_PROFILE_PATTERNS: Record<Exclude<LineProfileId, 'custom'>, Profile> = {
  time: {
    pattern: new RegExp(String.raw`^(?<time>${TIME})$`),
    description: 'a time of day, e.g. "12:34:56.789"',
  },
  'time-number': {
    pattern: new RegExp(String.raw`^(?<time>${TIME})\s+(?<number>${NUMBER})$`),
    description: 'a time of day followed by a start number, e.g. "12:34:56.789 42"',
  },
  'number-time': {
    pattern: new RegExp(String.raw`^(?<number>${NUMBER})\s+(?<time>${TIME})$`),
    description: 'a start number followed by a time of day, e.g. "42 12:34:56.789"',
  },
  number: {
    pattern: new RegExp(String.raw`^(?<number>${NUMBER})$`),
    description: 'a start number, e.g. "42"',
  },
  code: {
    pattern: new RegExp(String.raw`^(?<code>${CODE})$`),
    description: 'a transponder code, e.g. "CHIP-1"',
  },
};

export interface ParseLineOptions {
  readonly profile: LineProfileId;
  /** Regular expression for the custom profile. Named groups: time, number, code, type. */
  readonly pattern?: string | undefined;
  /** Record type when the line does not carry one. */
  readonly type: RecordType;
  /** The listener's clock: decides the calendar day of a time of day. */
  readonly nowMs: number;
}

export type LineParseResult =
  | {
      readonly ok: true;
      readonly type: RecordType;
      /** Absolute tap time; undefined when the line had no time (the caller uses its clock). */
      readonly deviceTapMs?: number;
      readonly startNumber?: number;
      readonly transponderCode?: string;
    }
  | { readonly ok: false; readonly reason: string };

/** Milliseconds of the day of `HH:MM[:SS[.fff]]`; undefined when invalid. */
export function parseTimeOfDay(text: string): number | undefined {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?(?:[.,](\d{1,3}))?$/.exec(text.trim());
  if (match === null) return undefined;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] ?? '0');
  const ms = Number((match[4] ?? '').padEnd(3, '0'));
  if (hours > 23 || minutes > 59 || seconds > 59) return undefined;
  return hours * 3_600_000 + minutes * 60_000 + seconds * 1000 + ms;
}

/**
 * Absolute epoch time of a time of day, on the calendar day nearest to `nowMs` (local time).
 * A read just after midnight belongs to the previous day, a start time just before midnight to
 * the next one, so the day flips at the ±12 hour boundary.
 */
export function timeOfDayToEpoch(text: string, nowMs: number): number | undefined {
  const msOfDay = parseTimeOfDay(text);
  if (msOfDay === undefined) return undefined;
  const day = new Date(nowMs);
  day.setHours(0, 0, 0, 0);
  let candidate = day.getTime() + msOfDay;
  if (candidate - nowMs > 12 * 3_600_000) candidate -= 24 * 3_600_000;
  else if (nowMs - candidate > 12 * 3_600_000) candidate += 24 * 3_600_000;
  return candidate;
}

function resolvePattern(options: ParseLineOptions): RegExp | string {
  if (options.profile !== 'custom') return LINE_PROFILE_PATTERNS[options.profile].pattern;
  if (options.pattern === undefined || options.pattern === '') {
    return 'The custom profile needs a pattern.';
  }
  try {
    return new RegExp(options.pattern);
  } catch (error) {
    return `The pattern is not a valid regular expression: ${
      error instanceof Error ? error.message : String(error)
    }`;
  }
}

/** Parses one line of hardware output. Blank lines are reported as empty. */
export function parseLine(line: string, options: ParseLineOptions): LineParseResult {
  const text = line.replace(/[\r\n]+$/, '').trim();
  if (text === '') return { ok: false, reason: 'Empty line.' };
  const pattern = resolvePattern(options);
  if (typeof pattern === 'string') return { ok: false, reason: pattern };
  const match = pattern.exec(text);
  if (match === null) {
    return {
      ok: false,
      reason:
        options.profile === 'custom'
          ? 'The line does not match the pattern.'
          : `Expected ${LINE_PROFILE_PATTERNS[options.profile].description}.`,
    };
  }
  const groups = match.groups ?? {};

  let deviceTapMs: number | undefined;
  if (groups['time'] !== undefined) {
    deviceTapMs = timeOfDayToEpoch(groups['time'], options.nowMs);
    if (deviceTapMs === undefined) {
      return { ok: false, reason: `Invalid time of day "${groups['time']}".` };
    }
  }

  let startNumber: number | undefined;
  if (groups['number'] !== undefined) {
    startNumber = Number(groups['number']);
    if (!Number.isSafeInteger(startNumber) || startNumber < 1) {
      return { ok: false, reason: `Invalid start number "${groups['number']}".` };
    }
  }

  const transponderCode = groups['code'] === undefined ? undefined : groups['code'];
  const type: RecordType =
    groups['type'] === 'start' || groups['type'] === 'finish' ? groups['type'] : options.type;
  if (deviceTapMs === undefined && startNumber === undefined && transponderCode === undefined) {
    return {
      ok: false,
      reason: 'The line has no time, start number or transponder code (named groups).',
    };
  }
  return {
    ok: true,
    type,
    ...(deviceTapMs !== undefined ? { deviceTapMs } : {}),
    ...(startNumber !== undefined ? { startNumber } : {}),
    ...(transponderCode !== undefined ? { transponderCode } : {}),
  };
}
