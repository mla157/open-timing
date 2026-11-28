import { registrationInputSchema } from '@open-timing/shared';
import { Ajv } from 'ajv';
import addFormats from 'ajv-formats';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  EMPTY_DRAFT,
  MAX_LENGTH,
  checkRegistration,
  isIsoDate,
  normalizeDraft,
  validateRegistration,
  type RegistrationDraft,
} from './validate';

// The reference: the very schema the server validates the request body with (Req 1.3, 12.2).
const ajv = new Ajv({ allErrors: true });
(addFormats as unknown as (a: Ajv) => void)(ajv);
const schemaAccepts = ajv.compile(registrationInputSchema);

const valid: RegistrationDraft = {
  firstName: 'Anna',
  lastName: 'Muster',
  birthDate: '1990-05-17',
  gender: 'female',
  contact: 'anna@example.org',
  consent: true,
};

const accepted = (draft: RegistrationDraft): boolean =>
  Object.keys(validateRegistration(draft)).length === 0;

describe('validateRegistration agrees with the shared registrationInputSchema', () => {
  const cases: [string, Partial<RegistrationDraft>][] = [
    ['a valid registration', {}],
    ['an empty form', EMPTY_DRAFT],
    ['an empty first name', { firstName: '' }],
    ['a blank first name', { firstName: ' \t\n' }],
    ['a first name of 100 characters', { firstName: 'a'.repeat(100) }],
    ['a first name of 101 characters', { firstName: 'a'.repeat(101) }],
    ['100 emoji (200 UTF-16 units) as last name', { lastName: '😀'.repeat(100) }],
    ['101 emoji as last name', { lastName: '😀'.repeat(101) }],
    ['a name with umlauts and an apostrophe', { lastName: "Müller-O'Brien" }],
    ['a contact of 254 characters', { contact: 'c'.repeat(254) }],
    ['a contact of 255 characters', { contact: 'c'.repeat(255) }],
    ['a blank contact', { contact: '   ' }],
    ['a phone number as contact', { contact: '+49 170 1234567' }],
    ['a leap day', { birthDate: '2024-02-29' }],
    ['a leap day in a century that is no leap year', { birthDate: '1900-02-29' }],
    ['a leap day in a leap century', { birthDate: '2000-02-29' }],
    ['29 February of a common year', { birthDate: '2023-02-29' }],
    ['31 April', { birthDate: '2024-04-31' }],
    ['month 13', { birthDate: '2024-13-01' }],
    ['month 0', { birthDate: '2024-00-10' }],
    ['day 0', { birthDate: '2024-01-00' }],
    ['year 0000', { birthDate: '0000-01-01' }],
    ['the last day of year 9999', { birthDate: '9999-12-31' }],
    ['a date without zero padding', { birthDate: '2024-1-1' }],
    ['a German date', { birthDate: '27.03.1985' }],
    ['a date with time', { birthDate: '1985-03-27T00:00:00' }],
    ['a date with surrounding blanks', { birthDate: ' 1985-03-27 ' }],
    ['a date in full-width digits', { birthDate: '１９８５-03-27' }],
    ['no birth date', { birthDate: '' }],
    ['gender male', { gender: 'male' }],
    ['gender other', { gender: 'other' }],
    ['gender in capitals', { gender: 'MALE' }],
    ['no gender', { gender: '' }],
    ['no consent', { consent: false }],
  ];

  it.each(cases)('%s', (_, change) => {
    const draft = { ...valid, ...change };
    expect(accepted(draft)).toBe(schemaAccepts(draft));
  });

  const text = fc.oneof(
    fc.string({ maxLength: 8 }),
    fc.fullUnicodeString({ maxLength: 8 }),
    fc.constantFrom(
      '',
      ' ',
      '\t',
      '\u00a0',
      '\u2003x',
      'a'.repeat(100),
      'a'.repeat(101),
      '😀'.repeat(100),
    ),
    fc.integer({ min: 95, max: 260 }).map((n) => 'x'.repeat(n)),
  );
  const date = fc.oneof(
    fc
      .date({
        min: new Date('1900-01-01T00:00:00Z'),
        max: new Date('2100-12-31T00:00:00Z'),
        noInvalidDate: true,
      })
      .map((d) => d.toISOString().slice(0, 10)),
    fc
      .tuple(
        fc.integer({ min: 0, max: 9999 }),
        fc.integer({ min: 0, max: 14 }),
        fc.integer({ min: 0, max: 34 }),
      )
      .map(
        ([y, m, d]) =>
          `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      ),
    fc.string({ maxLength: 12 }),
    fc.constantFrom('', '2024-02-29', '2023-02-29', '1900-02-29'),
  );
  const draft = fc.record({
    firstName: text,
    lastName: text,
    birthDate: date,
    gender: fc.oneof(fc.constantFrom('male', 'female', '', 'other'), fc.string({ maxLength: 8 })),
    contact: text,
    consent: fc.boolean(),
  });

  it('accepts exactly what the schema accepts, for any entries', () => {
    fc.assert(
      fc.property(draft, (d) => {
        expect(accepted(d)).toBe(schemaAccepts(d));
      }),
      { numRuns: 500 },
    );
  });

  it('only sends bodies that the server accepts', () => {
    fc.assert(
      fc.property(draft, (d) => {
        const checked = checkRegistration(d);
        if (checked.ok) {
          expect(schemaAccepts(checked.input)).toBe(true);
        } else {
          // Nothing the schema would take is held back.
          expect(schemaAccepts(normalizeDraft(d))).toBe(false);
        }
      }),
      { numRuns: 500 },
    );
  });
});

describe('validateRegistration', () => {
  it('finds nothing to complain about in a valid registration', () => {
    expect(validateRegistration(valid)).toEqual({});
  });

  it('names every invalid field, with the kind of problem', () => {
    expect(
      validateRegistration({
        firstName: ' ',
        lastName: 'x'.repeat(MAX_LENGTH.lastName + 1),
        birthDate: '2023-02-29',
        gender: '',
        contact: '',
        consent: false,
      }),
    ).toEqual({
      firstName: 'required',
      lastName: 'tooLong',
      birthDate: 'invalid',
      gender: 'required',
      contact: 'required',
      consent: 'required',
    });
  });

  it('reads the limits from the shared schema', () => {
    expect(MAX_LENGTH).toEqual({ firstName: 100, lastName: 100, contact: 254 });
  });

  it('tells a missing date from a wrong one', () => {
    expect(validateRegistration({ ...valid, birthDate: '' }).birthDate).toBe('required');
    expect(validateRegistration({ ...valid, birthDate: '27.03.1985' }).birthDate).toBe('invalid');
  });
});

describe('isIsoDate', () => {
  it.each(['2024-02-29', '1985-03-27', '2000-02-29', '0001-01-01'])('accepts %s', (value) => {
    expect(isIsoDate(value)).toBe(true);
  });

  it.each(['', '2023-02-29', '1900-02-29', '2024-04-31', '2024-13-01', '2024-01-32', '85-03-27'])(
    'rejects "%s"',
    (value) => {
      expect(isIsoDate(value)).toBe(false);
    },
  );
});

describe('checkRegistration', () => {
  it('sends trimmed values and the consent', () => {
    const checked = checkRegistration({
      ...valid,
      firstName: '  Anna ',
      lastName: ' Muster',
      birthDate: ' 1990-05-17 ',
      contact: ' anna@example.org  ',
    });
    expect(checked).toEqual({
      ok: true,
      input: {
        firstName: 'Anna',
        lastName: 'Muster',
        birthDate: '1990-05-17',
        gender: 'female',
        contact: 'anna@example.org',
        consent: true,
      },
    });
  });

  it('does not send a form without consent', () => {
    expect(checkRegistration({ ...valid, consent: false })).toEqual({
      ok: false,
      problems: { consent: 'required' },
    });
  });

  it('counts the length of a trimmed value, as it is sent', () => {
    expect(checkRegistration({ ...valid, firstName: ` ${'a'.repeat(100)} ` }).ok).toBe(true);
  });
});
