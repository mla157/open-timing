import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { GENDERS, PARTICIPATION_STATUSES } from '@open-timing/shared';
import {
  REGISTRATION_CSV_COLUMNS,
  parseRegistrationCsv,
  printRegistrationCsv,
  type RegistrationCsvRow,
} from './csv.js';

const nastyText = fc
  .array(
    fc.oneof(
      fc.string({ unit: 'grapheme', maxLength: 6 }),
      fc.constantFrom(',', '"', '""', '\n', '\r\n', '\r', ' ', 'ä', '\u{1F600}'),
    ),
    { maxLength: 6 },
  )
  .map((parts) => parts.join(''))
  .filter((s) => s.trim() !== '');

const isoDate = fc
  .date({
    min: new Date('1900-01-01T00:00:00Z'),
    max: new Date('2100-12-31T00:00:00Z'),
    noInvalidDate: true,
  })
  .map((d) => d.toISOString().slice(0, 10));

const rowArb: fc.Arbitrary<RegistrationCsvRow> = fc
  .record(
    {
      firstName: nastyText,
      lastName: nastyText,
      birthDate: isoDate,
      gender: fc.constantFrom(...GENDERS),
      contact: nastyText,
      startNumber: fc.integer({ min: 1, max: 100000 }),
      startTime: fc.integer({ min: -1_000_000, max: 4_000_000_000_000 }),
      transponderCode: nastyText,
      participationStatus: fc.constantFrom(...PARTICIPATION_STATUSES),
    },
    {
      requiredKeys: [
        'firstName',
        'lastName',
        'birthDate',
        'gender',
        'contact',
        'participationStatus',
      ],
    },
  )
  .map((r) => r as RegistrationCsvRow);

const rowsArb = fc.array(rowArb, { maxLength: 8 });

const sample: RegistrationCsvRow = {
  firstName: 'Ada',
  lastName: 'Lovelace',
  birthDate: '1990-12-10',
  gender: 'female',
  contact: 'ada@example.org',
  participationStatus: 'ok',
};

describe('Registration CSV', () => {
  it('writes the documented header and quotes special characters', () => {
    const csv = printRegistrationCsv([
      { ...sample, firstName: 'A, "B"', lastName: 'line1\nline2', transponderCode: 'T1' },
    ]);
    expect(csv.split('\r\n')[0]).toBe(REGISTRATION_CSV_COLUMNS.join(','));
    expect(csv).toContain('"A, ""B"""');
    expect(csv).toContain('"line1\nline2"');
  });

  it('parses columns in any order, with BOM, LF endings and optional columns missing', () => {
    const text = '\uFEFFgender,contact,birth_date,last_name,first_name\nfemale,x,2000-02-29,L,F\n';
    const res = parseRegistrationCsv(Buffer.from(text, 'utf-8'));
    expect(res).toEqual({
      ok: true,
      errors: [],
      rows: [
        {
          firstName: 'F',
          lastName: 'L',
          birthDate: '2000-02-29',
          gender: 'female',
          contact: 'x',
          participationStatus: 'ok',
        },
      ],
    });
  });

  it('reports per-row errors and keeps valid rows', () => {
    const csv = [
      'first_name,last_name,birth_date,gender,contact,start_number',
      'A,B,2000-01-01,male,c,1',
      'A,B,2001-02-30,other,c,0',
      'A,B',
    ].join('\n');
    const res = parseRegistrationCsv(csv);
    if (!res.ok) throw new Error(res.error);
    expect(res.rows).toHaveLength(1);
    expect(res.errors.map((e) => [e.row, e.line, e.column])).toEqual([
      [2, 3, 'birth_date'],
      [2, 3, 'gender'],
      [2, 3, 'start_number'],
      [3, 4, undefined],
    ]);
  });

  it.each([
    ['empty file', ''],
    ['missing required column', 'first_name,last_name\nA,B\n'],
    ['duplicate header', 'first_name,first_name,last_name,birth_date,gender,contact\n'],
    [
      'unterminated quote',
      'first_name,last_name,birth_date,gender,contact\n"A,B,2000-01-01,male,c\n',
    ],
  ])('rejects %s', (_name, text) => {
    expect(parseRegistrationCsv(text).ok).toBe(false);
  });

  it('rejects invalid UTF-8 bytes', () => {
    expect(parseRegistrationCsv(new Uint8Array([0x66, 0xff, 0x2c])).ok).toBe(false);
  });
});

describe('Feature: open-timing, Property 14: Registration CSV round-trip', () => {
  it('parsing the printed CSV and printing again yields an equivalent registration set', () => {
    fc.assert(
      fc.property(rowsArb, fc.boolean(), (rows, asBytes) => {
        const csv = printRegistrationCsv(rows);
        const parsed = parseRegistrationCsv(asBytes ? Buffer.from(csv, 'utf-8') : csv);
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) return;
        expect(parsed.errors).toEqual([]);
        expect(parsed.rows).toEqual(rows);
        expect(printRegistrationCsv(parsed.rows)).toBe(csv);
      }),
      { numRuns: 200 },
    );
  });
});

describe('Feature: open-timing, Property 15: Invalid CSV is rejected', () => {
  it('rejects an unknown column header with a descriptive error', () => {
    fc.assert(
      fc.property(
        rowsArb,
        fc.integer({ min: 0, max: REGISTRATION_CSV_COLUMNS.length - 1 }),
        fc
          .string({ maxLength: 12 })
          .filter((s) => !(REGISTRATION_CSV_COLUMNS as readonly string[]).includes(s)),
        (rows, column, unknown) => {
          const headers: string[] = [...REGISTRATION_CSV_COLUMNS];
          headers[column] = unknown;
          const csv = printRegistrationCsv(rows);
          const body = csv.slice(csv.indexOf('\r\n'));
          const quoted = /[",\r\n]/.test(unknown) ? `"${unknown.replace(/"/g, '""')}"` : unknown;
          headers[column] = quoted;
          const res = parseRegistrationCsv(headers.join(',') + body);
          expect(res.ok).toBe(false);
          if (!res.ok) expect(res.error.length).toBeGreaterThan(0);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('rejects input that is not valid UTF-8', () => {
    const invalidByte = fc.constantFrom(0xff, 0xfe, 0xc0, 0x80, 0xf8);
    fc.assert(
      fc.property(rowsArb, invalidByte, fc.nat(), (rows, bad, pos) => {
        const bytes = Buffer.from(printRegistrationCsv(rows), 'utf-8');
        // Insert at a byte boundary of the ASCII-only header so the file stays otherwise valid.
        const at = pos % 20;
        const broken = new Uint8Array([...bytes.subarray(0, at), bad, ...bytes.subarray(at)]);
        const res = parseRegistrationCsv(broken);
        expect(res.ok).toBe(false);
        if (!res.ok) expect(res.error).toMatch(/encoding/i);
      }),
      { numRuns: 100 },
    );
  });
});
