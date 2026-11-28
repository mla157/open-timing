import { GENDERS, PARTICIPATION_STATUSES } from '@open-timing/shared';
import type { Gender, IsoDate, Ms, ParticipationStatus } from '@open-timing/shared';

/**
 * Registration CSV column specification (Req 15.1, 15.2, 17.16).
 *
 * Format: UTF-8 (an optional BOM is accepted on input, never written), RFC 4180
 * quoting (fields containing a comma, double quote, CR or LF are enclosed in
 * double quotes, embedded quotes are doubled), comma separator, CRLF line
 * endings on output (CRLF, LF or CR accepted on input). The first row is a
 * header row. Column order is free on input; the printer writes the order below.
 * Unknown, duplicate and missing required headers reject the whole file.
 * Blank lines are ignored. Values are not trimmed.
 *
 * | Column               | Required | Format                                           |
 * |----------------------|----------|--------------------------------------------------|
 * | first_name           | yes      | non-blank text                                   |
 * | last_name            | yes      | non-blank text                                   |
 * | birth_date           | yes      | ISO date `YYYY-MM-DD`, must be a real date       |
 * | gender               | yes      | `male` or `female`                               |
 * | contact              | yes      | non-blank text (e-mail address or phone number)  |
 * | start_number         | no       | positive integer, empty when not assigned        |
 * | start_time           | no       | integer ms since the Unix epoch, empty if unset  |
 * | transponder_code     | no       | non-blank text, empty when no transponder        |
 * | participation_status | no       | `ok`, `DNS`, `DNF` or `DSQ`; empty means `ok`    |
 *
 * Age group, consent and anonymization state are derived data and are not part
 * of the CSV.
 */
export const REGISTRATION_CSV_COLUMNS = [
  'first_name',
  'last_name',
  'birth_date',
  'gender',
  'contact',
  'start_number',
  'start_time',
  'transponder_code',
  'participation_status',
] as const;
export type RegistrationCsvColumn = (typeof REGISTRATION_CSV_COLUMNS)[number];

export const REGISTRATION_CSV_REQUIRED_COLUMNS: readonly RegistrationCsvColumn[] = [
  'first_name',
  'last_name',
  'birth_date',
  'gender',
  'contact',
];

/** The registration fields carried by the CSV. */
export interface RegistrationCsvRow {
  firstName: string;
  lastName: string;
  birthDate: IsoDate;
  gender: Gender;
  contact: string;
  startNumber?: number;
  startTime?: Ms;
  transponderCode?: string;
  participationStatus: ParticipationStatus;
}

export interface CsvRowError {
  /** 1-based data row number (the header is row 0). */
  row: number;
  /** 1-based line number in the file where the record starts. */
  line: number;
  column?: RegistrationCsvColumn;
  message: string;
}

export type RegistrationCsvParseResult =
  { ok: true; rows: RegistrationCsvRow[]; errors: CsvRowError[] } | { ok: false; error: string };

/** Minimal typing: the domain package compiles with lib ES2022 only (no DOM, no Node types). */
declare const TextDecoder: new (
  label: string,
  options: { fatal: boolean; ignoreBOM: boolean },
) => { decode(input: Uint8Array): string };

/** Parses RFC 4180 text into records with the 1-based line each record starts on. */
function parseRecords(text: string): { fields: string[]; line: number }[] | string {
  const records: { fields: string[]; line: number }[] = [];
  let fields: string[] = [];
  let field = '';
  let inQuotes = false;
  let afterQuote = false;
  let line = 1;
  let recordLine = 1;
  let touched = false;
  const endField = (): void => {
    fields.push(field);
    field = '';
    afterQuote = false;
  };
  const endRecord = (): void => {
    endField();
    records.push({ fields, line: recordLine });
    fields = [];
    touched = false;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (inQuotes) {
      if (c === '"') {
        if (text.charAt(i + 1) === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
          afterQuote = true;
        }
      } else {
        if (c === '\n') line++;
        field += c;
      }
      continue;
    }
    if (c === '\r' || c === '\n') {
      if (c === '\r' && text.charAt(i + 1) === '\n') i++;
      endRecord();
      line++;
      recordLine = line;
      continue;
    }
    if (!touched) {
      touched = true;
      recordLine = line;
    }
    if (c === ',') {
      endField();
    } else if (c === '"') {
      if (field.length > 0 || afterQuote) return `Unexpected quote at line ${line}`;
      inQuotes = true;
    } else {
      if (afterQuote) return `Unexpected character after closing quote at line ${line}`;
      field += c;
    }
  }
  if (inQuotes) return `Unterminated quoted field starting at line ${recordLine}`;
  if (touched || field.length > 0 || fields.length > 0) endRecord();
  return records;
}

function decode(input: string | Uint8Array): string | undefined {
  if (typeof input === 'string') {
    return input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  }
  try {
    // `ignoreBOM: false` strips a leading BOM; `fatal` rejects malformed UTF-8.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(input);
  } catch {
    return undefined;
  }
}

function isRealIsoDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  date.setUTCFullYear(y);
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

const INTEGER = /^-?\d+$/;

/**
 * Parses a Registration CSV (Req 15.1, 15.3). Invalid encoding, an unknown or
 * duplicate header, or a missing required header rejects the whole file.
 * Invalid data rows are reported in `errors`; valid rows are still returned.
 */
export function parseRegistrationCsv(input: string | Uint8Array): RegistrationCsvParseResult {
  const text = decode(input);
  if (text === undefined)
    return { ok: false, error: 'Invalid encoding: the file is not valid UTF-8' };
  const records = parseRecords(text);
  if (typeof records === 'string') return { ok: false, error: `Malformed CSV: ${records}` };
  const nonBlank = records.filter((r) => !(r.fields.length === 1 && r.fields[0] === ''));
  const header = nonBlank[0];
  if (!header) return { ok: false, error: 'The file is empty: a header row is required' };

  const known = new Set<string>(REGISTRATION_CSV_COLUMNS);
  const index = new Map<RegistrationCsvColumn, number>();
  for (const [i, name] of header.fields.entries()) {
    if (!known.has(name)) {
      return {
        ok: false,
        error: `Unknown column header "${name}". Allowed: ${REGISTRATION_CSV_COLUMNS.join(', ')}`,
      };
    }
    const column = name as RegistrationCsvColumn;
    if (index.has(column)) return { ok: false, error: `Duplicate column header "${name}"` };
    index.set(column, i);
  }
  const missing = REGISTRATION_CSV_REQUIRED_COLUMNS.filter((c) => !index.has(c));
  if (missing.length > 0)
    return { ok: false, error: `Missing required column(s): ${missing.join(', ')}` };

  const rows: RegistrationCsvRow[] = [];
  const errors: CsvRowError[] = [];
  for (const [n, record] of nonBlank.slice(1).entries()) {
    const row = n + 1;
    const rowErrors: CsvRowError[] = [];
    const fail = (column: RegistrationCsvColumn | undefined, message: string): void => {
      rowErrors.push({ row, line: record.line, ...(column ? { column } : {}), message });
    };
    if (record.fields.length !== header.fields.length) {
      fail(undefined, `Expected ${header.fields.length} fields but found ${record.fields.length}`);
      errors.push(...rowErrors);
      continue;
    }
    const get = (column: RegistrationCsvColumn): string => {
      const i = index.get(column);
      return i === undefined ? '' : (record.fields[i] ?? '');
    };
    const required = (column: RegistrationCsvColumn): string => {
      const v = get(column);
      if (v.trim() === '') fail(column, 'A value is required');
      return v;
    };
    const firstName = required('first_name');
    const lastName = required('last_name');
    const contact = required('contact');
    const birthDate = get('birth_date');
    if (!isRealIsoDate(birthDate))
      fail('birth_date', 'Must be a valid date in the form YYYY-MM-DD');
    const gender = get('gender');
    if (!(GENDERS as readonly string[]).includes(gender))
      fail('gender', `Must be one of: ${GENDERS.join(', ')}`);

    const startNumberRaw = get('start_number');
    let startNumber: number | undefined;
    if (startNumberRaw !== '') {
      startNumber = Number(startNumberRaw);
      if (!/^\d+$/.test(startNumberRaw) || !Number.isSafeInteger(startNumber) || startNumber < 1) {
        fail('start_number', 'Must be a positive integer');
        startNumber = undefined;
      }
    }
    const startTimeRaw = get('start_time');
    let startTime: number | undefined;
    if (startTimeRaw !== '') {
      startTime = Number(startTimeRaw);
      if (!INTEGER.test(startTimeRaw) || !Number.isSafeInteger(startTime)) {
        fail('start_time', 'Must be an integer number of milliseconds');
        startTime = undefined;
      }
    }
    const transponderCode = get('transponder_code');
    if (transponderCode !== '' && transponderCode.trim() === '') {
      fail('transponder_code', 'Must not be blank');
    }
    const statusRaw = get('participation_status');
    const status = statusRaw === '' ? 'ok' : statusRaw;
    if (!(PARTICIPATION_STATUSES as readonly string[]).includes(status)) {
      fail('participation_status', `Must be one of: ${PARTICIPATION_STATUSES.join(', ')}`);
    }

    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
      continue;
    }
    rows.push({
      firstName,
      lastName,
      birthDate,
      gender: gender as Gender,
      contact,
      ...(startNumber !== undefined ? { startNumber } : {}),
      ...(startTime !== undefined ? { startTime } : {}),
      ...(transponderCode !== '' ? { transponderCode } : {}),
      participationStatus: status as ParticipationStatus,
    });
  }
  return { ok: true, rows, errors };
}

function quote(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Writes registrations in the documented column specification (Req 15.2). */
export function printRegistrationCsv(rows: readonly RegistrationCsvRow[]): string {
  const lines = [REGISTRATION_CSV_COLUMNS.join(',')];
  for (const r of rows) {
    const values: Record<RegistrationCsvColumn, string> = {
      first_name: r.firstName,
      last_name: r.lastName,
      birth_date: r.birthDate,
      gender: r.gender,
      contact: r.contact,
      start_number: r.startNumber === undefined ? '' : String(r.startNumber),
      start_time: r.startTime === undefined ? '' : String(r.startTime),
      transponder_code: r.transponderCode ?? '',
      participation_status: r.participationStatus,
    };
    lines.push(REGISTRATION_CSV_COLUMNS.map((c) => quote(values[c])).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}
