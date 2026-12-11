import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { GENDERS, PARTICIPATION_STATUSES } from '@open-timing/shared';
import {
  REGISTRATION_CSV_COLUMNS,
  neutralizeCsvFormula,
  parseRegistrationCsv,
  parseUserCsv,
  printRegistrationCsv,
  readRegistrationCsvHeader,
  suggestRegistrationCsvMapping,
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

  it('neutralises spreadsheet formulas in free-text cells (CSV injection)', () => {
    const csv = printRegistrationCsv([
      {
        ...sample,
        firstName: "=2+5+cmd|' /C calc'!A0",
        lastName: '@SUM(A1:A2)',
        contact: '=HYPERLINK("http://evil.example","click")',
        transponderCode: '-2+3',
      },
      { ...sample, firstName: ' +2+3', lastName: '\t=2+3', contact: 'normal@example.org' },
      { ...sample, firstName: '-Anna', lastName: 'Normal' },
    ]);
    const lines = csv.split('\r\n').slice(1, -1);
    // No cell starts a formula: every guarded value carries the ' text marker.
    for (const line of lines) expect(line.startsWith('=') || line.startsWith('+')).toBe(false);
    expect(csv).toContain("'=2+5+cmd|");
    expect(csv).toContain("'@SUM(A1:A2)");
    expect(csv).toContain('"\'=HYPERLINK(""http://evil.example"",""click"")"');
    expect(csv).toContain("'-2+3");
    expect(csv).toContain("' +2+3");
    expect(csv).toContain("'\t=2+3");
    expect(csv).toContain("'-Anna");
    expect(neutralizeCsvFormula('Ada')).toBe('Ada');
    expect(neutralizeCsvFormula('')).toBe('');
    expect(neutralizeCsvFormula('a=b')).toBe('a=b');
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

  it('truncates huge file-supplied values in error messages', () => {
    const header = `${'A'.repeat(500)},last_name,birth_date,gender,contact\n`;
    const res = parseRegistrationCsv(`${header}B,C,2000-01-01,male,c\n`);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.length).toBeLessThan(300);
      expect(res.error).not.toContain('A'.repeat(200));
      expect(res.error).toContain('...');
    }
    const userRes = parseUserCsv(`email,display_name,roles\na@example.org,A,${'x'.repeat(500)}\n`);
    expect(userRes.ok).toBe(true);
    if (userRes.ok) {
      expect(userRes.errors[0]?.message.length ?? 0).toBeLessThan(200);
      expect(userRes.errors[0]?.message).toContain('...');
    }
  });

  it('rejects invalid UTF-8 bytes', () => {
    expect(parseRegistrationCsv(new Uint8Array([0x66, 0xff, 0x2c])).ok).toBe(false);
  });
});

describe('Registration CSV column mapping (roadmap 5.2)', () => {
  it('reads the header row of any file', () => {
    expect(readRegistrationCsvHeader('Vorname;Nachname\nA;B\n')).toEqual({
      ok: true,
      columns: ['Vorname;Nachname'],
    });
    expect(readRegistrationCsvHeader('first_name,last_name,club\nA,B,C\n')).toEqual({
      ok: true,
      columns: ['first_name', 'last_name', 'club'],
    });
    expect(readRegistrationCsvHeader('').ok).toBe(false);
    expect(readRegistrationCsvHeader(new Uint8Array([0xff, 0xfe])).ok).toBe(false);
  });

  it('suggests a mapping from documented names, aliases and translations', () => {
    expect(
      suggestRegistrationCsvMapping([
        'Vorname',
        'Nachname',
        'Geburtsdatum',
        'Geschlecht',
        'E-Mail',
        'Startnummer',
        'Chip',
        'Verein',
      ]),
    ).toEqual({
      first_name: 'Vorname',
      last_name: 'Nachname',
      birth_date: 'Geburtsdatum',
      gender: 'Geschlecht',
      contact: 'E-Mail',
      start_number: 'Startnummer',
      transponder_code: 'Chip',
    });
    expect(suggestRegistrationCsvMapping(['first name', 'last-name', 'dob'])).toEqual({
      first_name: 'first name',
      last_name: 'last-name',
      birth_date: 'dob',
    });
  });

  it('parses a file with foreign column names and ignores unmapped columns', () => {
    const text = [
      'Vorname,Nachname,Geburtsdatum,Geschlecht,E-Mail,Verein,Lizenz',
      'Anna,One,1990-01-01,female,anna@example.org,Club,123',
      'Ben,Two,1985-05-05,male,ben@example.org,Club,456',
    ].join('\n');
    const header = readRegistrationCsvHeader(text);
    if (!header.ok) throw new Error(header.error);
    const res = parseRegistrationCsv(text, {
      mapping: suggestRegistrationCsvMapping(header.columns),
    });
    if (!res.ok) throw new Error(res.error);
    expect(res.errors).toEqual([]);
    expect(res.rows.map((r) => r.firstName)).toEqual(['Anna', 'Ben']);
  });

  it('rejects a mapping with an unknown target, a duplicated source or a missing file column', () => {
    const text = 'first_name,last_name\nA,B\n';
    const reject = (mapping: Record<string, string>) => {
      const res = parseRegistrationCsv(text, { mapping });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.length).toBeGreaterThan(0);
    };
    reject({ nope: 'first_name' });
    reject({ first_name: 'first_name', last_name: 'first_name' });
    reject({ first_name: 'given_name' });
  });

  it('still requires all mandatory columns when a mapping is used', () => {
    const res = parseRegistrationCsv('first_name,last_name\nA,B\n', {
      mapping: { first_name: 'first_name', last_name: 'last_name' },
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toMatch(/birth_date/);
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
        // Formula-leading text is printed with a ' prefix (CSV injection guard),
        // so the parsed rows carry it; everything else round-trips unchanged.
        const guarded = rows.map((r) => ({
          ...r,
          firstName: neutralizeCsvFormula(r.firstName),
          lastName: neutralizeCsvFormula(r.lastName),
          contact: neutralizeCsvFormula(r.contact),
          ...(r.transponderCode !== undefined
            ? { transponderCode: neutralizeCsvFormula(r.transponderCode) }
            : {}),
        }));
        expect(parsed.rows).toEqual(guarded);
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

describe('parseUserCsv (roadmap 4.4)', () => {
  it('parses valid rows and reports invalid ones by row and column', () => {
    const parsed = parseUserCsv(
      [
        'email,display_name,roles',
        'ada@example.org,Ada Admin,administrator',
        'tim@example.org,Tim Zeit, organizer ; timekeeper ',
        'broken@example.org,Broken,root',
        'not-an-email,Nameless,organizer',
        'dup@example.org,Dup,organizer;organizer',
      ].join('\n'),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.rows).toEqual([
      { email: 'ada@example.org', displayName: 'Ada Admin', roles: ['administrator'] },
      { email: 'tim@example.org', displayName: 'Tim Zeit', roles: ['organizer', 'timekeeper'] },
      { email: 'dup@example.org', displayName: 'Dup', roles: ['organizer'] },
    ]);
    expect(parsed.errors.map((error) => [error.row, error.column])).toEqual([
      [3, 'roles'],
      [4, 'email'],
    ]);
  });

  it('rejects a file with missing or unknown headers as a whole', () => {
    expect(parseUserCsv('email,display_name\nada@example.org,Ada')).toMatchObject({ ok: false });
    expect(parseUserCsv('email,display_name,password\nada@example.org,Ada,x')).toMatchObject({
      ok: false,
    });
    expect(parseUserCsv('email,display_name,roles')).toMatchObject({ ok: true, rows: [] });
  });
});
