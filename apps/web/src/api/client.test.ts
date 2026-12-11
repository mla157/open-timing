import { describe, expect, it, vi } from 'vitest';
import { createApi } from './create-api';
import { ApiClient } from './client';
import { ApiError, isApiError } from './errors';

type FetchArgs = Parameters<typeof fetch>;

function clientWith(
  respond: (input: FetchArgs[0], init: FetchArgs[1]) => Response | Promise<Response>,
) {
  const fetchMock = vi.fn((input: FetchArgs[0], init?: FetchArgs[1]) =>
    Promise.resolve(respond(input, init)),
  );
  return { client: new ApiClient({ fetch: fetchMock as unknown as typeof fetch }), fetchMock };
}

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error('expected the request to fail');
}

describe('ApiClient requests', () => {
  it('sends the session cookie to the same origin and asks for JSON', async () => {
    const { client, fetchMock } = clientWith(() => json({ ok: true }));
    await client.json('GET', '/api/events');
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('/api/events');
    expect(init?.credentials).toBe('same-origin');
    expect(init?.method).toBe('GET');
    expect((init?.headers as Record<string, string>)['Accept']).toBe('application/json');
    expect(init?.body).toBeUndefined();
  });

  it('serializes a body as JSON', async () => {
    const { client, fetchMock } = clientWith(() => json({ user: {} }));
    await client.json('POST', '/api/auth/login', { body: { email: 'a@b.c', password: 'x' } });
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.body).toBe('{"email":"a@b.c","password":"x"}');
    expect((init?.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('sends raw bodies such as CSV with their own content type', async () => {
    const { client, fetchMock } = clientWith(() => json({ total: 0 }));
    await client.json('POST', '/api/events/e1/registrations/import', {
      rawBody: 'a,b\n1,2',
      contentType: 'text/csv',
    });
    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.body).toBe('a,b\n1,2');
    expect((init?.headers as Record<string, string>)['Content-Type']).toBe('text/csv');
  });

  it('builds the query string and leaves out missing values', () => {
    const { client } = clientWith(() => json({}));
    expect(client.url('/api/x', { q: 'a b', n: 0, flag: false, none: undefined, nope: null })).toBe(
      '/api/x?q=a+b&n=0&flag=false',
    );
    expect(client.url('/api/x', { a: undefined })).toBe('/api/x');
  });

  it('answers without a body for 204', async () => {
    const { client } = clientWith(() => new Response(null, { status: 204 }));
    expect(await client.json('POST', '/api/auth/logout')).toBeUndefined();
  });

  it('can address another server (base URL)', async () => {
    const fetchMock = vi.fn((input: string) => Promise.resolve(json({ input })));
    const client = new ApiClient({
      baseUrl: 'https://timing.example.org/',
      fetch: fetchMock as unknown as typeof fetch,
    });
    await client.json('GET', '/health');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://timing.example.org/health');
  });

  it('returns a file with the name from Content-Disposition', async () => {
    const { client } = clientWith(
      () =>
        new Response('rank,name', {
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="results-e1.csv"',
          },
        }),
    );
    const file = await client.file('GET', '/api/events/e1/results.csv');
    expect(file.filename).toBe('results-e1.csv');
    expect(file.contentType).toBe('text/csv; charset=utf-8');
    expect(file.blob.size).toBe('rank,name'.length);
  });
});

describe('ApiClient errors (format of apps/api/src/http/errors.ts)', () => {
  const failing = (status: number, body: unknown, headers: Record<string, string> = {}) =>
    clientWith(() => json(body, { status, headers })).client;

  it('turns the error body into an ApiError with code, message and fields (Req 1.3)', async () => {
    const client = failing(400, {
      error: 'validation_error',
      message: 'The request is invalid.',
      fields: [
        { field: 'birthDate', message: 'must match format "date"' },
        { field: 'birthDate', message: 'second message' },
        { field: 'lastName', message: 'must NOT have fewer than 1 characters' },
      ],
    });
    const error = await failure(client.json('POST', '/api/public/events/e1/registrations'));
    expect(isApiError(error)).toBe(true);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(400);
    expect(error.code).toBe('validation_error');
    expect(error.message).toBe('The request is invalid.');
    expect(error.fields).toHaveLength(3);
    // The first message of each field, for showing it at the input.
    expect(error.fieldMessages).toEqual({
      birthDate: 'must match format "date"',
      lastName: 'must NOT have fewer than 1 characters',
    });
    expect(error.isNetworkError).toBe(false);
  });

  it('keeps the extra properties of the body', async () => {
    const client = failing(409, {
      error: 'confirmation_required',
      message: 'Repeat with confirm=true.',
      registrationCount: 12,
      timeRecordCount: 40,
    });
    const error = await failure(client.json('DELETE', '/api/events/e1'));
    expect(error.code).toBe('confirmation_required');
    expect(error.detail<number>('registrationCount')).toBe(12);
    expect(error.detail<number>('timeRecordCount')).toBe(40);
    expect(error.fields).toEqual([]);
  });

  it('reads Retry-After of a blocked client', async () => {
    const client = failing(
      429,
      { error: 'too_many_attempts', message: 'Too many.' },
      { 'Retry-After': '600' },
    );
    const error = await failure(client.json('POST', '/api/auth/login'));
    expect(error.code).toBe('too_many_attempts');
    expect(error.retryAfterSeconds).toBe(600);
  });

  it('handles an answer that is not the API error format (proxy page)', async () => {
    const { client } = clientWith(
      () =>
        new Response('<html>Bad gateway</html>', {
          status: 502,
          headers: { 'Content-Type': 'text/html' },
        }),
    );
    const error = await failure(client.json('GET', '/api/events'));
    expect(error.status).toBe(502);
    expect(error.code).toBe('unexpected_response');
    expect(error.fields).toEqual([]);
  });

  it('turns a failed connection into a network error with status 0', async () => {
    const client = new ApiClient({
      fetch: () => Promise.reject(new TypeError('Failed to fetch')),
    });
    const error = await failure(client.json('GET', '/api/events'));
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(0);
    expect(error.code).toBe('network_error');
    expect(error.isNetworkError).toBe(true);
  });

  it('passes a cancelled request through, because it is not a failure', async () => {
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });
    const client = new ApiClient({ fetch: () => Promise.reject(abort) });
    await expect(client.json('GET', '/api/events')).rejects.toBe(abort);
  });

  it('rejects a successful answer that is not JSON', async () => {
    const { client } = clientWith(() => new Response('<html>', { status: 200 }));
    const error = await failure(client.json('GET', '/api/events'));
    expect(error.code).toBe('unexpected_response');
  });

  it('tells listeners when the session has ended, but not for a wrong password', async () => {
    const answers = [
      json({ error: 'unauthorized', message: 'Authentication required.' }, { status: 401 }),
      json({ error: 'invalid_credentials', message: 'Invalid.' }, { status: 401 }),
      json({ error: 'forbidden', message: 'No.' }, { status: 403 }),
    ];
    const { client } = clientWith(() => answers.shift() as Response);
    const listener = vi.fn();
    const stop = client.onSessionExpired(listener);
    await client.json('GET', '/api/events').catch(() => undefined);
    expect(listener).toHaveBeenCalledTimes(1);
    await client.json('POST', '/api/auth/login').catch(() => undefined);
    await client.json('GET', '/api/users').catch(() => undefined);
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('typed endpoint groups', () => {
  it('call the documented paths and unwrap the answers', async () => {
    const seen: string[] = [];
    const { client } = clientWith((input, init) => {
      seen.push(`${init?.method} ${String(input)}`);
      return json({
        events: [{ id: 'e1' }],
        event: { id: 'e1' },
        records: [],
        users: [],
        registrations: [],
        total: 0,
        ageGroups: [],
        templates: [],
        grants: [],
        entries: [],
        startList: [],
      });
    });
    const api = createApi(client);
    expect(await api.events.list()).toEqual([{ id: 'e1' }]);
    expect(await api.events.get('e/1')).toEqual({ id: 'e1' });
    await api.events.openRegistration('e1');
    await api.events.delete('e1', { confirm: true });
    await api.ageGroups.createFromTemplate('e1', 't1');
    await api.registrations.list('e1', { q: 'mül', sortBy: 'lastName', order: 'desc' });
    await api.startList.generate('e1', { order: 'random', firstStartTime: 1 });
    await api.timeRecords.list('e1', { unassigned: true });
    await api.timeRecords.assign('e1', 'r1', { startNumber: 7 });
    await api.public.results('e1', { ageGroupId: 'g1', locale: 'en' });
    await api.public.enterAccessPassword('e1', 'secret');
    await api.privacy.anonymizeEvent('e1', { confirm: true });
    await api.users.grant('e1', 'u1');
    await api.setup.status();
    await api.auth.me();
    await api.health();
    expect(seen).toEqual([
      'GET /api/events',
      'GET /api/events/e%2F1',
      'POST /api/events/e1/registration/open',
      'DELETE /api/events/e1?confirm=true',
      'POST /api/events/e1/age-groups/from-template',
      'GET /api/events/e1/registrations?q=m%C3%BCl&sortBy=lastName&order=desc',
      'POST /api/events/e1/start-list',
      'GET /api/events/e1/time-records?unassigned=true',
      'POST /api/events/e1/time-records/r1/assign',
      'GET /api/public/events/e1/results?ageGroupId=g1&locale=en',
      'POST /api/public/events/e1/access',
      'POST /api/events/e1/anonymize?confirm=true',
      'PUT /api/events/e1/grants/u1',
      'GET /api/setup/status',
      'GET /api/auth/me',
      'GET /health',
    ]);
  });

  it('calls the series endpoints, encodes their ids and unwraps the answers', async () => {
    const seen: Array<{ method: string; url: string; body: unknown }> = [];
    const detail = { series: { id: 's/1' }, events: [], ranking: { groups: [] } };
    const answers = [
      json({ series: [{ id: 's/1', eventCount: 2 }] }),
      json({ series: { id: 's/1', name: 'Frühjahrscup' } }),
      json(detail),
      json(detail),
      json({ series: { id: 's/1', name: 'Herbstcup' } }),
      new Response(null, { status: 204 }),
      new Response(null, { status: 204 }),
      new Response(null, { status: 204 }),
    ];
    const { client } = clientWith((_input, init) => {
      seen.push({
        method: init?.method ?? '',
        url: String(_input),
        body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
      });
      return answers.shift() as Response;
    });
    const api = createApi(client);

    expect(await api.series.list()).toEqual([{ id: 's/1', eventCount: 2 }]);
    expect(
      await api.series.create({ name: 'Frühjahrscup', scoring: 'best_of', bestOf: 3 }),
    ).toEqual({ id: 's/1', name: 'Frühjahrscup' });
    expect(await api.series.get('s/1', 'de')).toEqual(detail);
    // Without a locale the query stays out entirely, not empty.
    expect(await api.series.get('s/1')).toEqual(detail);
    expect(
      await api.series.update('s/1', { name: 'Herbstcup', scoring: 'sum', bestOf: null }),
    ).toEqual({ id: 's/1', name: 'Herbstcup' });
    expect(await api.series.remove('s/1')).toBeUndefined();
    expect(await api.series.addEvent('s/1', 'e/1')).toBeUndefined();
    expect(await api.series.removeEvent('s/1', 'e/1')).toBeUndefined();

    expect(seen).toEqual([
      { method: 'GET', url: '/api/series', body: undefined },
      {
        method: 'POST',
        url: '/api/series',
        body: { name: 'Frühjahrscup', scoring: 'best_of', bestOf: 3 },
      },
      { method: 'GET', url: '/api/series/s%2F1?locale=de', body: undefined },
      { method: 'GET', url: '/api/series/s%2F1', body: undefined },
      {
        method: 'PATCH',
        url: '/api/series/s%2F1',
        body: { name: 'Herbstcup', scoring: 'sum', bestOf: null },
      },
      { method: 'DELETE', url: '/api/series/s%2F1', body: undefined },
      { method: 'POST', url: '/api/series/s%2F1/events', body: { eventId: 'e/1' } },
      { method: 'DELETE', url: '/api/series/s%2F1/events/e%2F1', body: undefined },
    ]);
  });

  it('offers URLs for downloads that the browser fetches with the session cookie', () => {
    const api = createApi(new ApiClient());
    expect(api.registrations.exportCsvUrl('e1')).toBe('/api/events/e1/registrations/export');
    expect(api.results.csvUrl('e1', 'en')).toBe('/api/events/e1/results.csv?locale=en');
    expect(api.results.pdfUrl('e1')).toBe('/api/events/e1/results.pdf');
    expect(api.certificates.combinedPdfUrl('e1', 'de')).toBe(
      '/api/events/e1/certificates.pdf?locale=de',
    );
    expect(api.events.exportJsonUrl('e1')).toBe('/api/events/e1/export');
  });
});
