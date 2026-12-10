/**
 * What can go wrong with a submission and how it is worded. Problems are kept as data and turned
 * into text when they are shown, so a visitor who switches the language sees the current one.
 */
import { isApiError, type RegistrationClosedReason } from '../../api';
import { describeError, type MessageKey, type Translate } from '../../i18n';
import { MAX_LENGTH, isFieldName, type FieldName, type ProblemKind } from './validate';

/** A field problem found by the form, or one the server found and the form cannot explain. */
export type FieldIssue = ProblemKind | 'serverInvalid';
export type FieldIssues = Partial<Record<FieldName, FieldIssue>>;

/** A problem of the submission as a whole, shown in the error summary without a field. */
export type SubmitProblem =
  | { kind: 'duplicate' }
  | { kind: 'rateLimited'; retryAfterSeconds?: number | undefined }
  | { kind: 'offlineSaveFailed' }
  | { kind: 'failed'; error: unknown };

export interface Feedback {
  fields: FieldIssues;
  problem?: SubmitProblem | undefined;
}

export const NO_FEEDBACK: Feedback = { fields: {} };

export type SubmitOutcome =
  | { kind: 'feedback'; feedback: Feedback }
  | { kind: 'closed'; reason: RegistrationClosedReason }
  | { kind: 'not-found' };

const CLOSED_REASONS: readonly string[] = ['closed', 'deadline_passed', 'limit_reached'];

function closedReason(value: unknown): RegistrationClosedReason {
  return typeof value === 'string' && CLOSED_REASONS.includes(value)
    ? (value as RegistrationClosedReason)
    : 'closed';
}

/**
 * Sorts out a failed submission: the server's answer to the entries (Req 1.3), a duplicate
 * (Req 1.7), registration closed meanwhile (Req 1.6), rate limiting (Req 12.6), or anything else
 * (no network, server error).
 */
export function interpretSubmitError(error: unknown): SubmitOutcome {
  if (!isApiError(error)) {
    return { kind: 'feedback', feedback: { fields: {}, problem: { kind: 'failed', error } } };
  }

  if (error.code === 'registration_closed') {
    return { kind: 'closed', reason: closedReason(error.detail('reason')) };
  }
  if (error.status === 404) return { kind: 'not-found' };
  if (error.code === 'duplicate_registration') {
    return { kind: 'feedback', feedback: { fields: {}, problem: { kind: 'duplicate' } } };
  }
  if (error.status === 429) {
    return {
      kind: 'feedback',
      feedback: {
        fields: {},
        problem: { kind: 'rateLimited', retryAfterSeconds: error.retryAfterSeconds },
      },
    };
  }
  if (error.code === 'validation_error') {
    // The form only sends what its own checks accept, so the server disagrees with the form
    // here. Its message is English and technical: name the field and ask for a second look.
    const fields: FieldIssues = {};
    for (const field of Object.keys(error.fieldMessages)) {
      if (isFieldName(field)) fields[field] = 'serverInvalid';
    }
    if (Object.keys(fields).length > 0) return { kind: 'feedback', feedback: { fields } };
  }
  return { kind: 'feedback', feedback: { fields: {}, problem: { kind: 'failed', error } } };
}

const PROBLEM_KEYS = {
  firstName: {
    required: 'registration.errors.firstName.required',
    tooLong: 'registration.errors.firstName.tooLong',
  },
  lastName: {
    required: 'registration.errors.lastName.required',
    tooLong: 'registration.errors.lastName.tooLong',
  },
  birthDate: {
    required: 'registration.errors.birthDate.required',
    invalid: 'registration.errors.birthDate.invalid',
  },
  gender: { required: 'registration.errors.gender.required' },
  contact: {
    required: 'registration.errors.contact.required',
    tooLong: 'registration.errors.contact.tooLong',
  },
  consent: { required: 'registration.errors.consent.required' },
} as const satisfies Record<FieldName, Partial<Record<ProblemKind, MessageKey>>>;

/** The name of a field as the visitor sees it. */
export const FIELD_LABELS: Record<FieldName, MessageKey> = {
  firstName: 'registration.form.firstName',
  lastName: 'registration.form.lastName',
  birthDate: 'registration.form.birthDate',
  gender: 'registration.form.gender',
  contact: 'registration.form.contact',
  consent: 'registration.form.privacyTitle',
};

/** The message for one field. It names what is wrong with the entry (Req 1.3). */
export function fieldMessage(t: Translate, field: FieldName, issue: FieldIssue): string {
  if (issue !== 'serverInvalid') {
    const keys: Partial<Record<ProblemKind, MessageKey>> = PROBLEM_KEYS[field];
    const key = keys[issue];
    if (key !== undefined) {
      const max =
        field === 'consent' || field === 'birthDate' || field === 'gender' ? 0 : MAX_LENGTH[field];
      return t(key, { max });
    }
  }
  return t('registration.errors.serverInvalid', { field: t(FIELD_LABELS[field]) });
}

/** The message for a problem that belongs to no single field. */
export function problemMessage(t: Translate, problem: SubmitProblem): string {
  switch (problem.kind) {
    case 'duplicate':
      return t('registration.errors.duplicate');
    case 'rateLimited': {
      const seconds = problem.retryAfterSeconds;
      const hint =
        seconds === undefined
          ? t('registration.errors.retryLater')
          : t('registration.errors.retryAfter', { count: Math.max(1, Math.ceil(seconds / 60)) });
      return `${t('registration.errors.rateLimited')} ${hint}`;
    }
    case 'offlineSaveFailed':
      return t('registration.offline.storageFailed');
    case 'failed':
      return describeError(t, problem.error);
  }
}
