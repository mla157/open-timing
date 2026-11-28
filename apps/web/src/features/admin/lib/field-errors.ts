import type { ErrorSummaryItem } from '../../../components/ErrorSummary';
import { isApiError } from '../../../api/errors';
import { describeError, type Translate } from '../../../i18n';

/** Error texts by name of the invalid input. */
export type FieldErrors = Readonly<Record<string, string>>;

/**
 * Words one validation message of the server (an English message of the JSON-schema validator,
 * for example `must NOT have fewer than 1 characters`) in the active language. Messages it does
 * not know get a general text, so the visitor never reads English by accident.
 */
export function describeFieldMessage(t: Translate, message: string): string {
  const number = (pattern: RegExp): string => pattern.exec(message)?.[1] ?? '';
  if (/^must have required property/.test(message)) return t('admin.common.fieldErrors.required');
  if (/^must NOT have fewer than \d+ characters/.test(message)) {
    const min = number(/fewer than (\d+)/);
    return min === '1'
      ? t('admin.common.fieldErrors.required')
      : t('admin.common.fieldErrors.tooShort', { min });
  }
  if (/^must NOT have more than \d+ characters/.test(message)) {
    return t('admin.common.fieldErrors.tooLong', { max: number(/more than (\d+)/) });
  }
  if (/^must match pattern/.test(message)) return t('admin.common.fieldErrors.blank');
  if (/^must match format "date"/.test(message)) return t('admin.common.fieldErrors.date');
  if (/^must match format "email"/.test(message)) return t('admin.common.fieldErrors.email');
  if (/^must be (integer|number)/.test(message)) return t('admin.common.fieldErrors.integer');
  if (/^must be >= /.test(message)) {
    return t('admin.common.fieldErrors.min', { min: number(/>= (-?\d+)/) });
  }
  if (/^must be <= /.test(message)) {
    return t('admin.common.fieldErrors.max', { max: number(/<= (-?\d+)/) });
  }
  if (/^must be equal to one of the allowed values/.test(message)) {
    return t('admin.common.fieldErrors.choice');
  }
  if (/^must be equal to constant/.test(message)) return t('admin.common.fieldErrors.consent');
  if (/^must not be greater than/.test(message)) return t('admin.common.fieldErrors.minAboveMax');
  if (/^must NOT have fewer than \d+ items/.test(message)) {
    return t('admin.common.fieldErrors.required');
  }
  return t('admin.common.fieldErrors.invalid');
}

export interface ServerProblems {
  /** Texts for single inputs, by the name the server gave the input. */
  fields: Record<string, string>;
  /** Texts that belong to the whole form (network, permission, conflicts without a field). */
  general: string[];
}

/**
 * Sorts a failed API call into messages for named inputs and messages for the whole form.
 * Validation errors (400) are worded from the server's message per field; a conflict that
 * names a field (such as a transponder code already in use) uses the text of its error code.
 */
export function serverProblems(t: Translate, error: unknown): ServerProblems {
  const problems: ServerProblems = { fields: {}, general: [] };
  if (isApiError(error) && error.fields.length > 0) {
    for (const { field, message } of error.fields) {
      problems.fields[field] ??=
        error.code === 'validation_error'
          ? describeFieldMessage(t, message)
          : describeError(t, error);
    }
    return problems;
  }
  problems.general.push(describeError(t, error));
  return problems;
}

/**
 * The error summary of a form: one entry per input with a problem, linked to the input
 * (WCAG 3.3.1), then the messages of the whole form. `labels` names the inputs; a field the form
 * does not show lands in the general messages.
 */
export function summaryItems(
  errors: FieldErrors,
  labels: Readonly<Record<string, string>>,
  idOf: (field: string) => string,
  general: readonly string[] = [],
): ErrorSummaryItem[] {
  const items: ErrorSummaryItem[] = [];
  const rest: string[] = [...general];
  for (const [field, message] of Object.entries(errors)) {
    const label = labels[field];
    if (label === undefined) rest.push(message);
    else items.push({ targetId: idOf(field), message: `${label}: ${message}` });
  }
  return [...items, ...rest.map((message) => ({ message }))];
}
