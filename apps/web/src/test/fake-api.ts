import { createApi, ApiClient, type Api } from '../api';

export interface FakeResponse {
  status?: number;
  /** Sent as JSON. Leave out for an empty body (204). */
  body?: unknown;
  headers?: Record<string, string>;
}

export interface FakeRequest {
  method: string;
  /** Path without the query string. */
  path: string;
  query: URLSearchParams;
  /** The parsed JSON body, or the raw text when it is not JSON. */
  body: unknown;
}

export type FakeHandler = FakeResponse | ((request: FakeRequest) => FakeResponse);

/**
 * An `Api` that talks to a fake server. `handlers` maps `'METHOD /path'` to the answer, for
 * example `{ 'GET /api/auth/me': { status: 401, body: { error: 'unauthorized', message: '…' } } }`.
 * Requests without a handler get 404. `calls` lists every request, in order.
 */
export function createFakeApi(handlers: Record<string, FakeHandler>): {
  api: Api;
  calls: FakeRequest[];
} {
  const calls: FakeRequest[] = [];
  const fakeFetch: typeof fetch = (input, init) => {
    const url = new URL(String(input), 'http://localhost');
    const method = init?.method ?? 'GET';
    const raw = typeof init?.body === 'string' ? init.body : undefined;
    let body: unknown = raw;
    try {
      body = raw === undefined ? undefined : (JSON.parse(raw) as unknown);
    } catch {
      body = raw;
    }
    const request: FakeRequest = { method, path: url.pathname, query: url.searchParams, body };
    calls.push(request);

    const handler = handlers[`${method} ${url.pathname}`];
    const answer: FakeResponse =
      handler === undefined
        ? { status: 404, body: { error: 'not_found', message: 'Not found.' } }
        : typeof handler === 'function'
          ? handler(request)
          : handler;
    const status = answer.status ?? (answer.body === undefined ? 204 : 200);
    return Promise.resolve(
      new Response(answer.body === undefined ? null : JSON.stringify(answer.body), {
        status,
        headers: { 'Content-Type': 'application/json', ...answer.headers },
      }),
    );
  };
  return { api: createApi(new ApiClient({ fetch: fakeFetch })), calls };
}
