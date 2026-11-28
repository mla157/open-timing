import type { ApiClient } from './client';
import type { PublicUser, Session } from './types';

/** First-run setup (Req 10.10). */
export function setupApi(client: ApiClient) {
  return {
    /** Whether the first administrator still has to be created. Public. */
    status: (signal?: AbortSignal) =>
      client.json<{ setupRequired: boolean }>('GET', '/api/setup/status', {
        ...(signal ? { signal } : {}),
      }),
    /** Creates the first administrator and logs them in. Fails with 409 once a user exists. */
    createAdmin: (input: { email: string; displayName: string; password: string }) =>
      client.json<{ user: PublicUser }>('POST', '/api/setup/admin', { body: input }),
  };
}

/** Login, logout and password reset (Req 10.2-10.4, 10.9). */
export function authApi(client: ApiClient) {
  return {
    /** Fails with 401 `invalid_credentials` (generic) or 429 `too_many_attempts`. */
    login: (input: { email: string; password: string }) =>
      client.json<{ user: PublicUser }>('POST', '/api/auth/login', { body: input }),
    logout: () => client.json<undefined>('POST', '/api/auth/logout'),
    /** The signed-in user and the events granted to them. 401 without a session. */
    me: (signal?: AbortSignal) =>
      client.json<Session>('GET', '/api/auth/me', { ...(signal ? { signal } : {}) }),
    /** Always answers 202, whether or not the account exists. */
    requestPasswordReset: (email: string) =>
      client.json<{ message: string }>('POST', '/api/auth/password-reset/request', {
        body: { email },
      }),
    /** Sets a new password with the single-use token of the emailed link. */
    confirmPasswordReset: (input: { token: string; password: string }) =>
      client.json<undefined>('POST', '/api/auth/password-reset/confirm', { body: input }),
  };
}
