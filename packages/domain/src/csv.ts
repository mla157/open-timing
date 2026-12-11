import { GENDERS, PARTICIPATION_STATUSES, ROLES } from '@open-timing/shared';
import type { Gender, IsoDate, Ms, ParticipationStatus, Role } from '@open-timing/shared';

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

/**
 * How the columns of a foreign CSV file map to the registration columns: the registration
 * column as the key, the header name in the file as the value (roadmap 5.2). Headers that the
 * mapping does not name are ignored, so a club database export can carry extra columns.
 */
export type RegistrationCsvMapping = Partial<Record<RegistrationCsvColumn, string>>;

export interface RegistrationCsvOptions {
  /** Renames file columns before parsing. Without it the file must use the documented headers. */
  mapping?: RegistrationCsvMapping | undefined;
}

/** The header names of a CSV file, for the mapping UI. */
export type CsvHeaderResult = { ok: true; columns: string[] } | { ok: false; error: string };

/** Reads the header row of a CSV file without validating the columns. */
export function readRegistrationCsvHeader(input: string | Uint8Array): CsvHeaderResult {
  const text = decode(input);
  if (text === undefined)
    return { ok: false, error: 'Invalid encoding: the file is not valid UTF-8' };
  const records = parseRecords(text);
  if (typeof records === 'string') return { ok: false, error: `Malformed CSV: ${records}` };
  const header = records.filter((r) => !(r.fields.length === 1 && r.fields[0] === ''))[0];
  if (!header) return { ok: false, error: 'The file is empty: a header row is required' };
  return { ok: true, columns: header.fields };
}

/** Normalizes a header for comparison: lower case, words joined by an underscore. */
function normalizeHeader(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Common names of each registration column, after normalization. */
const COLUMN_ALIASES: Record<RegistrationCsvColumn, readonly string[]> = {
  first_name: ['first_name', 'firstname', 'given_name', 'vorname'],
  last_name: ['last_name', 'lastname', 'surname', 'family_name', 'nachname'],
  birth_date: ['birth_date', 'birthdate', 'date_of_birth', 'dob', 'geburtsdatum', 'geburtstag'],
  gender: ['gender', 'sex', 'geschlecht'],
  contact: ['contact', 'email', 'e_mail', 'mail', 'phone', 'telephone', 'telefon', 'kontakt'],
  start_number: ['start_number', 'startnumber', 'start_no', 'startnummer', 'bib', 'bib_number'],
  start_time: ['start_time', 'starttime', 'startzeit'],
  transponder_code: [
    'transponder_code',
    'transponder',
    'transponder_id',
    'chip',
    'chip_code',
    'chip_number',
    'chipnummer',
  ],
  participation_status: ['participation_status', 'status', 'teilnahmestatus'],
};

/**
 * Guesses a mapping from the header names of a file (roadmap 5.2): the documented name first,
 * then common aliases and translations. A column without a match is left out.
 */
export function suggestRegistrationCsvMapping(columns: readonly string[]): RegistrationCsvMapping {
  const normalized = columns.map((c) => ({ raw: c, key: normalizeHeader(c) }));
  const used = new Set<string>();
  const mapping: RegistrationCsvMapping = {};
  for (const column of REGISTRATION_CSV_COLUMNS) {
    const aliases = COLUMN_ALIASES[column];
    const match = normalized.find((c) => !used.has(c.raw) && aliases.includes(c.key));
    if (match !== undefined) {
      mapping[column] = match.raw;
      used.add(match.raw);
    }
  }
  return mapping;
}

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

/** Shortens a file-supplied value for an error message, so a huge header/cell cannot echo back unbounded. */
function excerpt(value: string): string {
  return value.length > 80 ? `${value.slice(0, 77)}...` : value;
}

/**
 * Parses a Registration CSV (Req 15.1, 15.3). Invalid encoding, an unknown or
 * duplicate header, or a missing required header rejects the whole file.
 * Invalid data rows are reported in `errors`; valid rows are still returned.
 *
 * With `options.mapping` the file may use other header names (roadmap 5.2): each mapped
 * registration column is read from the named file column and unnamed columns are ignored.
 */
export function parseRegistrationCsv(
  input: string | Uint8Array,
  options: RegistrationCsvOptions = {},
): RegistrationCsvParseResult {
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
  if (options.mapping === undefined) {
    for (const [i, name] of header.fields.entries()) {
      if (!known.has(name)) {
        return {
          ok: false,
          error: `Unknown column header "${excerpt(name)}". Allowed: ${REGISTRATION_CSV_COLUMNS.join(', ')}`,
        };
      }
      const column = name as RegistrationCsvColumn;
      if (index.has(column))
        return { ok: false, error: `Duplicate column header "${excerpt(name)}"` };
      index.set(column, i);
    }
  } else {
    const byHeader = new Map<string, RegistrationCsvColumn>();
    for (const [target, source] of Object.entries(options.mapping)) {
      if (!known.has(target)) {
        return {
          ok: false,
          error: `Unknown registration column "${excerpt(target)}" in the mapping`,
        };
      }
      if (typeof source !== 'string' || source === '') {
        return { ok: false, error: `The mapping of "${excerpt(target)}" names no file column` };
      }
      if (byHeader.has(source)) {
        return { ok: false, error: `The file column "${excerpt(source)}" is mapped twice` };
      }
      if (!header.fields.includes(source)) {
        return {
          ok: false,
          error: `The mapped file column "${excerpt(source)}" is not in the file`,
        };
      }
      byHeader.set(source, target as RegistrationCsvColumn);
    }
    for (const [i, name] of header.fields.entries()) {
      const column = byHeader.get(name);
      if (column === undefined) continue;
      if (index.has(column))
        return { ok: false, error: `Duplicate column header "${excerpt(name)}"` };
      index.set(column, i);
    }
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

/**
 * Keeps a spreadsheet from evaluating a text cell as a formula (CSV injection):
 * a value whose first non-whitespace character is `=`, `+`, `-` or `@` gets a
 * leading apostrophe, which Excel/Sheets/LibreOffice treat as a text marker.
 * Names and contacts are free text (self-registration), so the exported CSV
 * must never hand them to a spreadsheet as a formula. The printed form is
 * therefore not a perfect round trip for such values: the parser reads the
 * apostrophe back as part of the value.
 */
export function neutralizeCsvFormula(value: string): string {
  return /^\s*[=+\-@]/.test(value) ? `'${value}` : value;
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
    lines.push(
      REGISTRATION_CSV_COLUMNS.map((c) =>
        // Numbers printed from a JS number cannot start a formula; every text
        // column is neutralised so a free-text value never reaches a spreadsheet
        // as one.
        quote(
          c === 'start_number' || c === 'start_time' ? values[c] : neutralizeCsvFormula(values[c]),
        ),
      ).join(','),
    );
  }
  return lines.join('\r\n') + '\r\n';
}

// --- user import ---------------------------------------------------------------------------

/**
 * User CSV for bulk import (roadmap 4.4). Same format as the registration CSV (UTF-8, RFC 4180,
 * comma separator, header row). Columns, in any order:
 *
 * | Column       | Required | Format                                                |
 * |--------------|----------|-------------------------------------------------------|
 * | email        | yes      | email address, unique (existing accounts are skipped) |
 * | display_name | yes      | non-blank text, at most 100 characters                 |
 * | roles        | yes      | role names separated by `;`, e.g. `organizer;timekeeper` |
 */
export const USER_CSV_COLUMNS = ['email', 'display_name', 'roles'] as const;
export type UserCsvColumn = (typeof USER_CSV_COLUMNS)[number];

export interface UserCsvRow {
  email: string;
  displayName: string;
  roles: Role[];
}

export interface UserCsvRowError {
  /** 1-based data row number (the header is row 0). */
  row: number;
  /** 1-based line number in the file where the record starts. */
  line: number;
  column?: UserCsvColumn;
  message: string;
}

export type UserCsvParseResult =
  { ok: true; rows: UserCsvRow[]; errors: UserCsvRowError[] } | { ok: false; error: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ROLE_SEPARATOR = ';';

/** Parses a user CSV for the bulk import. Invalid rows are reported, valid ones returned. */
export function parseUserCsv(input: string | Uint8Array): UserCsvParseResult {
  const text = decode(input);
  if (text === undefined)
    return { ok: false, error: 'Invalid encoding: the file is not valid UTF-8' };
  const records = parseRecords(text);
  if (typeof records === 'string') return { ok: false, error: `Malformed CSV: ${records}` };
  const nonBlank = records.filter((r) => !(r.fields.length === 1 && r.fields[0] === ''));
  const header = nonBlank[0];
  if (!header) return { ok: false, error: 'The file is empty: a header row is required' };

  const known = new Set<string>(USER_CSV_COLUMNS);
  const index = new Map<UserCsvColumn, number>();
  for (const [i, name] of header.fields.entries()) {
    if (!known.has(name)) {
      return {
        ok: false,
        error: `Unknown column header "${excerpt(name)}". Allowed: ${USER_CSV_COLUMNS.join(', ')}`,
      };
    }
    const column = name as UserCsvColumn;
    if (index.has(column))
      return { ok: false, error: `Duplicate column header "${excerpt(name)}"` };
    index.set(column, i);
  }
  const missing = USER_CSV_COLUMNS.filter((column) => !index.has(column));
  if (missing.length > 0)
    return { ok: false, error: `Missing required column(s): ${missing.join(', ')}` };

  const rows: UserCsvRow[] = [];
  const errors: UserCsvRowError[] = [];
  for (const [n, record] of nonBlank.slice(1).entries()) {
    const row = n + 1;
    const fail = (column: UserCsvColumn | undefined, message: string): void => {
      errors.push({ row, line: record.line, ...(column ? { column } : {}), message });
    };
    if (record.fields.length !== header.fields.length) {
      fail(undefined, `Expected ${header.fields.length} fields but found ${record.fields.length}`);
      continue;
    }
    const get = (column: UserCsvColumn): string => {
      const i = index.get(column);
      return i === undefined ? '' : (record.fields[i] ?? '').trim();
    };
    const before = errors.length;

    const email = get('email');
    if (email === '') fail('email', 'A value is required');
    else if (!EMAIL.test(email)) fail('email', 'Must be a valid email address');

    const displayName = get('display_name');
    if (displayName === '') fail('display_name', 'A value is required');
    else if (displayName.length > 100) fail('display_name', 'Must be at most 100 characters');

    const roles = [
      ...new Set(
        get('roles')
          .split(ROLE_SEPARATOR)
          .map((r) => r.trim()),
      ),
    ].filter((r) => r !== '');
    if (roles.length === 0) fail('roles', 'At least one role is required');
    for (const role of roles) {
      if (!(ROLES as readonly string[]).includes(role)) {
        fail('roles', `Unknown role "${excerpt(role)}". Allowed: ${ROLES.join(', ')}`);
      }
    }

    if (errors.length > before) continue;
    rows.push({ email, displayName, roles: roles as Role[] });
  }
  return { ok: true, rows, errors };
}
