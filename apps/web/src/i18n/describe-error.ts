import { UNEXPECTED_RESPONSE, isApiError } from '../api/errors';
import type { MessageKey, Translate } from './types';

/**
 * A text for the visitor for any error thrown by an API call. The server's own `message` is
 * English, so it is never shown: the text comes from `errors.api.<code>` of the active language,
 * or from a generic text when the code has no translation. Texts for single invalid fields
 * (`ApiError.fieldMessages`) are the form's job, since only the form knows its labels.
 */
export function describeError(t: Translate, error: unknown): string {
  if (isApiError(error)) {
    if (error.isNetworkError) return t('errors.network');
    const key = `errors.api.${error.code}`;
    if (t.has(key)) return t(key as MessageKey);
    if (error.code === UNEXPECTED_RESPONSE) return t('errors.unexpectedResponse');
  }
  return t('errors.generic');
}
