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

const escapeRegExp = (part: string): string => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The handler for a request: an exact `'METHOD /path'` key first, then the first wildcard key
 * of the method (`'DELETE /api/events/e1/time-records/*'`) whose pattern matches the path.
 */
function matchHandler(
  handlers: Record<string, FakeHandler>,
  method: string,
  path: string,
): FakeHandler | undefined {
  const exact = handlers[`${method} ${path}`];
  if (exact !== undefined) return exact;
  for (const [key, handler] of Object.entries(handlers)) {
    const space = key.indexOf(' ');
    if (space < 0 || key.slice(0, space) !== method) continue;
    const pattern = key.slice(space + 1);
    if (!pattern.includes('*')) continue;
    const regex = new RegExp(`^${pattern.split('*').map(escapeRegExp).join('.*')}$`);
    if (regex.test(path)) return handler;
  }
  return undefined;
}

/**
 * An `Api` that talks to a fake server. `handlers` maps `'METHOD /path'` to the answer, for
 * example `{ 'GET /api/auth/me': { status: 401, body: { error: 'unauthorized', message: '…' } } }`.
 * A key may contain `*` as a wildcard for a path segment. Requests without a handler get 404.
 * `calls` lists every request, in order.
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

    const handler = matchHandler(handlers, method, url.pathname);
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
