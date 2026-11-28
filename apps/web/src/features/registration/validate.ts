/**
 * Client-side check of the registration form (Req 1.3). It applies the rules of the shared
 * `registrationInputSchema`, which the server enforces too, but it is written by hand: the form
 * needs to know which rule failed to word the message in the visitor's language, and a JSON
 * Schema validator (Ajv compiles schemas with `new Function`) would add weight and need
 * `unsafe-eval` in the browser. `validate.test.ts` asserts that both agree.
 *
 * Lengths and the list of genders are read from the shared schema, so they cannot drift.
 */
import { GENDERS, registrationInputSchema, type Gender } from '@open-timing/shared';
import type { RegistrationInput } from '../../api';

export const FIELDS = [
  'firstName',
  'lastName',
  'birthDate',
  'gender',
  'contact',
  'consent',
] as const;
export type FieldName = (typeof FIELDS)[number];

export function isFieldName(value: string): value is FieldName {
  return (FIELDS as readonly string[]).includes(value);
}

/** What the form holds while the visitor types. An empty string stands for "not entered". */
export interface RegistrationDraft {
  firstName: string;
  lastName: string;
  /** `YYYY-MM-DD`, as an `<input type="date">` delivers it. */
  birthDate: string;
  gender: string;
  contact: string;
  consent: boolean;
}

export const EMPTY_DRAFT: RegistrationDraft = {
  firstName: '',
  lastName: '',
  birthDate: '',
  gender: '',
  contact: '',
  consent: false,
};

/** Why a field is invalid. `required`: missing, blank or not one of the allowed choices. */
export type ProblemKind = 'required' | 'tooLong' | 'invalid';

export type FieldProblems = Partial<Record<FieldName, ProblemKind>>;

/** Maximum lengths of the text fields, in characters, taken from the shared schema. */
export const MAX_LENGTH = {
  firstName: registrationInputSchema.properties.firstName.maxLength,
  lastName: registrationInputSchema.properties.lastName.maxLength,
  contact: registrationInputSchema.properties.contact.maxLength,
} as const;

const NOT_BLANK = /\S/u;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

/** A real calendar date in `YYYY-MM-DD` form (`2023-02-30` is not). */
export function isIsoDate(value: string): boolean {
  const match = DATE.exec(value);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return false;
  const days = month === 2 && isLeapYear(year) ? 29 : (DAYS_IN_MONTH[month - 1] ?? 0);
  return day >= 1 && day <= days;
}

export function isGender(value: string): value is Gender {
  return (GENDERS as readonly string[]).includes(value);
}

/** Characters as the schema counts them: Unicode code points, not UTF-16 units. */
function lengthOf(value: string): number {
  return [...value].length;
}

function textProblem(value: string, max: number): ProblemKind | undefined {
  if (!NOT_BLANK.test(value)) return 'required';
  return lengthOf(value) > max ? 'tooLong' : undefined;
}

/** The invalid fields of `draft`, with the kind of problem. Empty when the draft is valid. */
export function validateRegistration(draft: RegistrationDraft): FieldProblems {
  const problems: FieldProblems = {};
  const set = (field: FieldName, kind: ProblemKind | undefined) => {
    if (kind !== undefined) problems[field] = kind;
  };
  set('firstName', textProblem(draft.firstName, MAX_LENGTH.firstName));
  set('lastName', textProblem(draft.lastName, MAX_LENGTH.lastName));
  set(
    'birthDate',
    draft.birthDate === '' ? 'required' : isIsoDate(draft.birthDate) ? undefined : 'invalid',
  );
  set('gender', isGender(draft.gender) ? undefined : 'required');
  set('contact', textProblem(draft.contact, MAX_LENGTH.contact));
  set('consent', draft.consent ? undefined : 'required');
  return problems;
}

/** Surrounding blanks are not part of a name, a date or a contact (the server trims them too). */
export function normalizeDraft(draft: RegistrationDraft): RegistrationDraft {
  return {
    ...draft,
    firstName: draft.firstName.trim(),
    lastName: draft.lastName.trim(),
    birthDate: draft.birthDate.trim(),
    contact: draft.contact.trim(),
  };
}

export type RegistrationCheck =
  { ok: true; input: RegistrationInput } | { ok: false; problems: FieldProblems };

/** Normalizes and validates the draft. On success `input` is the body to send to the server. */
export function checkRegistration(draft: RegistrationDraft): RegistrationCheck {
  const normalized = normalizeDraft(draft);
  const problems = validateRegistration(normalized);
  if (Object.keys(problems).length > 0 || !isGender(normalized.gender)) {
    return { ok: false, problems };
  }
  return {
    ok: true,
    input: {
      firstName: normalized.firstName,
      lastName: normalized.lastName,
      birthDate: normalized.birthDate,
      gender: normalized.gender,
      contact: normalized.contact,
      consent: true,
    },
  };
}
