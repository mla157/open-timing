import { ApiError, NETWORK_ERROR, UNEXPECTED_RESPONSE, errorFromResponse } from './errors';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type QueryValue = string | number | boolean | null | undefined;
export type Query = Readonly<Record<string, QueryValue>>;

export interface RequestOptions {
  query?: Query;
  /** Sent as JSON. */
  body?: unknown;
  /** Sent as it is, with `contentType` (CSV and image uploads). Not together with `body`. */
  rawBody?: BodyInit;
  contentType?: string;
  signal?: AbortSignal;
}

/** A downloaded file (CSV, PDF, JSON export). */
export interface DownloadedFile {
  blob: Blob;
  /** From `Content-Disposition`, when the server sent one. */
  filename?: string;
  contentType: string;
}

export interface ApiClientOptions {
  /** Prefix of every URL. Empty: same origin, which is how the app is served and proxied. */
  baseUrl?: string;
  /** Replaces `fetch` (tests). */
  fetch?: typeof fetch;
}

/** The server error code of an expired or missing session (not of a wrong password). */
const SESSION_EXPIRED_CODE = 'unauthorized';

function filenameOf(disposition: string | null): string | undefined {
  if (disposition === null) return undefined;
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)?.[1];
  if (encoded !== undefined) {
    try {
      return decodeURIComponent(encoded);
    } catch {
      return undefined;
    }
  }
  return /filename="?([^";]+)"?/i.exec(disposition)?.[1];
}

/**
 * Thin typed wrapper around `fetch` for the open-timing API. The session cookie is sent with
 * every request (`credentials: 'same-origin'`); bodies and answers are JSON unless a method
 * says otherwise. Every failure is an `ApiError`, including network failures (status 0).
 * Typed methods per endpoint live in the other files of this folder.
 */
export class ApiClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly sessionListeners = new Set<() => void>();

  constructor(options: ApiClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? '').replace(/\/+$/, '');
    this.fetchImpl = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  }

  /** The URL of an endpoint, for links, downloads and `EventSource`. */
  url(path: string, query?: Query): string {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== null) params.set(key, String(value));
    }
    const search = params.toString();
    return `${this.baseUrl}${path}${search === '' ? '' : `?${search}`}`;
  }

  /** Called when the server says the session has ended (HTTP 401 `unauthorized`). */
  onSessionExpired(listener: () => void): () => void {
    this.sessionListeners.add(listener);
    return () => {
      this.sessionListeners.delete(listener);
    };
  }

  /** Sends a request and parses the JSON answer. Answers without a body (204) give `undefined`. */
  async json<T>(method: HttpMethod, path: string, options: RequestOptions = {}): Promise<T> {
    const response = await this.send(method, path, options, 'application/json');
    const text = await response.text();
    if (text === '') return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new ApiError(response.status, UNEXPECTED_RESPONSE, 'The answer is not valid JSON.');
    }
  }

  /** Sends a request and returns the body as a file. */
  async file(
    method: HttpMethod,
    path: string,
    options: RequestOptions = {},
  ): Promise<DownloadedFile> {
    const response = await this.send(method, path, options, '*/*');
    const filename = filenameOf(response.headers.get('Content-Disposition'));
    return {
      blob: await response.blob(),
      ...(filename !== undefined ? { filename } : {}),
      contentType: response.headers.get('Content-Type') ?? 'application/octet-stream',
    };
  }

  private async send(
    method: HttpMethod,
    path: string,
    options: RequestOptions,
    accept: string,
  ): Promise<Response> {
    const headers: Record<string, string> = { Accept: accept };
    let body: BodyInit | undefined;
    if (options.rawBody !== undefined) {
      body = options.rawBody;
      if (options.contentType !== undefined) headers['Content-Type'] = options.contentType;
    } else if (options.body !== undefined) {
      body = JSON.stringify(options.body);
      headers['Content-Type'] = 'application/json';
    }

    let response: Response;
    try {
      response = await this.fetchImpl(this.url(path, options.query), {
        method,
        headers,
        credentials: 'same-origin',
        ...(body !== undefined ? { body } : {}),
        ...(options.signal !== undefined ? { signal: options.signal } : {}),
      });
    } catch (error) {
      // A cancelled request is the caller's decision, not a failure.
      if ((error as { name?: unknown } | null)?.name === 'AbortError') throw error;
      throw new ApiError(0, NETWORK_ERROR, 'The server cannot be reached.');
    }

    if (!response.ok) {
      const error = errorFromResponse(response.status, response.headers, await response.text());
      if (response.status === 401 && error.code === SESSION_EXPIRED_CODE) {
        for (const listener of this.sessionListeners) listener();
      }
      throw error;
    }
    return response;
  }
}
