import { describe, expect, it } from 'vitest';
import { createApiUploader, sessionCookieFrom } from './client.js';
import type { ListenerLogger } from './log.js';
import type { UploadRecord } from './queue.js';

const silent: ListenerLogger = { info: () => {}, warn: () => {}, error: () => {} };

const record: UploadRecord = {
  recordIdentifier: 'r1',
  type: 'finish',
  source: 'online',
  deviceTapMs: 1000,
  appliedOffsetMs: 0,
  uncorrected: true,
  stationId: 's1',
  stationName: 'Timer box',
};

interface Call {
  url: string;
  init: RequestInit | undefined;
}

function fakeApi(answers: (url: string, attempt: number) => Response): {
  fetch: typeof fetch;
  calls: Call[];
} {
  const calls: Call[] = [];
  let uploads = 0;
  const fetchImpl = (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const text = String(url);
    if (text.endsWith('/api/auth/login')) {
      calls.push({ url: text, init });
      return Promise.resolve(
        new Response('{}', {
          status: 200,
          headers: { 'set-cookie': 'open_timing_session=token-1; Path=/; HttpOnly' },
        }),
      );
    }
    uploads++;
    calls.push({ url: text, init });
    return Promise.resolve(answers(text, uploads));
  };
  return { fetch: fetchImpl as typeof fetch, calls };
}

describe('timer listener API client (roadmap 5.1)', () => {
  it('reads the session cookie from a set-cookie header', () => {
    expect(sessionCookieFrom(['other=1; Path=/', 'open_timing_session=abc; Path=/'])).toBe('abc');
    expect(sessionCookieFrom(['other=1'])).toBeUndefined();
  });

  it('logs in and posts the batch with the session cookie', async () => {
    const api = fakeApi(() => new Response('{"stored":1}', { status: 200 }));
    const uploader = createApiUploader({
      apiUrl: 'http://api',
      eventId: 'e1',
      email: 'keeper@example.org',
      password: 'secret',
      log: silent,
      fetch: api.fetch,
    });
    await uploader.login();
    await uploader.upload([record]);
    const upload = api.calls[1];
    expect(upload?.url).toBe('http://api/api/events/e1/time-records');
    expect((upload?.init?.headers as Record<string, string>).cookie).toBe(
      'open_timing_session=token-1',
    );
    expect(JSON.parse(String(upload?.init?.body))).toEqual({ records: [record] });
  });

  it('logs in again once after a 401 and retries the batch', async () => {
    const api = fakeApi((_url, attempt) =>
      attempt === 1
        ? new Response('expired', { status: 401 })
        : new Response('{}', { status: 200 }),
    );
    const uploader = createApiUploader({
      apiUrl: 'http://api',
      eventId: 'e1',
      email: 'keeper@example.org',
      password: 'secret',
      log: silent,
      fetch: api.fetch,
    });
    await uploader.login();
    await uploader.upload([record]);
    expect(api.calls.map((call) => call.url.split('/').at(-1))).toEqual([
      'login',
      'time-records',
      'login',
      'time-records',
    ]);
  });

  it('throws when the API rejects the batch or the login', async () => {
    const api = fakeApi(() => new Response('nope', { status: 403 }));
    const uploader = createApiUploader({
      apiUrl: 'http://api',
      eventId: 'e1',
      email: 'keeper@example.org',
      password: 'secret',
      log: silent,
      fetch: api.fetch,
    });
    await uploader.login();
    await expect(uploader.upload([record])).rejects.toThrow(/403/);

    const denied = createApiUploader({
      apiUrl: 'http://api',
      eventId: 'e1',
      email: 'keeper@example.org',
      password: 'wrong',
      log: silent,
      fetch: (() => Promise.resolve(new Response('denied', { status: 401 }))) as typeof fetch,
    });
    await expect(denied.login()).rejects.toThrow(/Login failed/);
  });
});
