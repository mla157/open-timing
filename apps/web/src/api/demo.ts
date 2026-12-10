import type { ApiClient } from './client';
import type { DemoRole, DemoStatus, PublicUser } from './types';

/**
 * Demo mode (roadmap 7.1): the status of the demo instance, signing in as a demo account and
 * resetting the data. The routes only exist when the server runs with `DEMO_MODE=true`.
 */
export function demoApi(client: ApiClient) {
  return {
    status: (signal?: AbortSignal) =>
      client.json<DemoStatus>('GET', '/api/demo', { ...(signal ? { signal } : {}) }),
    /** Sets the session cookie of the demo account. */
    signIn: (role: DemoRole) =>
      client.json<{ user: PublicUser }>('POST', '/api/demo/session', { body: { role } }),
    /** Wipes the demo database, seeds it again and signs in as the demo administrator. */
    reset: () => client.json<{ user: PublicUser }>('POST', '/api/demo/reset'),
  };
}
