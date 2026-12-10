/**
 * HTTP client of the timer-box listener (roadmap 5.1): logs in like a browser and posts
 * batches to the existing idempotent upload endpoint.
 *
 * The session cookie is kept in memory. A 401 (expired session) logs in again once; network
 * errors and other statuses are thrown, so the queue keeps the batch for a retry.
 */
import type { ListenerLogger } from './log.js';
import type { UploadRecord } from './queue.js';

export interface ApiUploaderOptions {
  /** Base URL without a trailing slash. */
  readonly apiUrl: string;
  readonly eventId: string;
  readonly email: string;
  readonly password: string;
  readonly log: ListenerLogger;
  /** For tests and unusual proxies. */
  readonly fetch?: typeof fetch | undefined;
  /** Request timeout in milliseconds (default 15 s). */
  readonly timeoutMs?: number;
}

export interface ApiUploader {
  /** Starts a session; called once at startup and again after a 401. */
  login(): Promise<void>;
  /** Uploads one batch. Throws when the API did not accept all records. */
  upload(records: readonly UploadRecord[]): Promise<void>;
}

const SESSION_COOKIE = 'open_timing_session';

/** The value of the session cookie from a `set-cookie` header, if present. */
export function sessionCookieFrom(setCookie: readonly string[]): string | undefined {
  for (const cookie of setCookie) {
    const match = new RegExp(String.raw`(?:^|;\s*)${SESSION_COOKIE}=([^;]+)`).exec(cookie);
    if (match?.[1] !== undefined) return match[1];
  }
  return undefined;
}

function setCookies(headers: Headers): string[] {
  const withAll = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof withAll.getSetCookie === 'function') return withAll.getSetCookie();
  const single = headers.get('set-cookie');
  return single === null ? [] : [single];
}

export function createApiUploader(options: ApiUploaderOptions): ApiUploader {
  const doFetch = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  let cookie: string | undefined;

  const request = async (path: string, init: RequestInit): Promise<Response> => {
    const response = await doFetch(`${options.apiUrl}${path}`, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
    return response;
  };

  const login = async (): Promise<void> => {
    const response = await request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: options.email, password: options.password }),
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Login failed (${String(response.status)}): ${body.slice(0, 300)}`);
    }
    cookie = sessionCookieFrom(setCookies(response.headers));
    if (cookie === undefined) throw new Error('Login succeeded without a session cookie.');
    options.log.info('Logged in.', { api: options.apiUrl });
  };

  const post = async (records: readonly UploadRecord[]): Promise<Response> =>
    request(`/api/events/${encodeURIComponent(options.eventId)}/time-records`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(cookie !== undefined ? { cookie: `${SESSION_COOKIE}=${cookie}` } : {}),
      },
      body: JSON.stringify({ records }),
    });

  const upload = async (records: readonly UploadRecord[]): Promise<void> => {
    let response = await post(records);
    if (response.status === 401) {
      options.log.warn('Session expired; logging in again.');
      await login();
      response = await post(records);
    }
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Upload rejected (${String(response.status)}): ${body.slice(0, 300)}`);
    }
    const answer = (await response.json()) as {
      stored?: number;
      duplicates?: number;
      discarded?: number;
    };
    if ((answer.discarded ?? 0) > 0) {
      options.log.warn('The API discarded records (read interval).', {
        discarded: answer.discarded,
      });
    }
  };

  return { login, upload };
}
