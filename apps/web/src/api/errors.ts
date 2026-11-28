/**
 * Errors of the API. The server answers every failure with
 * `{ error: <code>, message: <English text>, fields?: [{ field, message }], ...extra }`
 * (apps/api/src/http/errors.ts). Extra properties carry details such as `registrationCount` of
 * a `confirmation_required` answer or `overlaps` of an `age_group_overlap` answer.
 */
export interface ApiFieldError {
  /** Name of the invalid input, for example `birthDate` or `records.0.type`. */
  field: string;
  message: string;
}

/** Codes the client uses besides the ones of the server. */
export const NETWORK_ERROR = 'network_error';
export const UNEXPECTED_RESPONSE = 'unexpected_response';

export class ApiError extends Error {
  override readonly name = 'ApiError';

  constructor(
    /** HTTP status. 0 when no answer arrived at all (offline, server down). */
    readonly status: number,
    /** Machine-readable code of the server (`error`), or `network_error` / `unexpected_response`. */
    readonly code: string,
    message: string,
    readonly fields: readonly ApiFieldError[] = [],
    /** The whole JSON body of the answer. */
    readonly body: Readonly<Record<string, unknown>> = {},
    /** Seconds from the `Retry-After` header, for 429 answers. */
    readonly retryAfterSeconds?: number | undefined,
  ) {
    super(message);
  }

  /** The request never reached the server or got no answer. */
  get isNetworkError(): boolean {
    return this.code === NETWORK_ERROR;
  }

  /** The first message of each invalid field: `{ birthDate: 'must match format "date"' }`. */
  get fieldMessages(): Readonly<Record<string, string>> {
    const messages: Record<string, string> = {};
    for (const { field, message } of this.fields) messages[field] ??= message;
    return messages;
  }

  /** A property of the answer beyond code, message and fields, or undefined. */
  detail<T = unknown>(key: string): T | undefined {
    return this.body[key] as T | undefined;
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseFields(value: unknown): ApiFieldError[] {
  if (!Array.isArray(value)) return [];
  const fields: ApiFieldError[] = [];
  for (const item of value as unknown[]) {
    if (
      isRecord(item) &&
      typeof item['field'] === 'string' &&
      typeof item['message'] === 'string'
    ) {
      fields.push({ field: item['field'], message: item['message'] });
    }
  }
  return fields;
}

/** Builds the error of a failed response from its status, headers and body text. */
export function errorFromResponse(status: number, headers: Headers, bodyText: string): ApiError {
  const retryAfter = Number(headers.get('Retry-After'));
  const retryAfterSeconds = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined;
  let body: unknown;
  try {
    body = JSON.parse(bodyText);
  } catch {
    body = undefined;
  }
  if (isRecord(body) && typeof body['error'] === 'string') {
    return new ApiError(
      status,
      body['error'],
      typeof body['message'] === 'string' ? body['message'] : body['error'],
      parseFields(body['fields']),
      body,
      retryAfterSeconds,
    );
  }
  // A proxy or the browser answered, not the API (for example an HTML 502 page).
  return new ApiError(
    status,
    UNEXPECTED_RESPONSE,
    `Unexpected response (HTTP ${status}).`,
    [],
    {},
    retryAfterSeconds,
  );
}
