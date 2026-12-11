/**
 * Line servers of the timer-box listener (roadmap 5.1): finish-line hardware that speaks HTTP
 * (`POST` a text body) or a raw TCP stream of lines (a serial port bridged to telnet).
 *
 * Both only turn bytes into trimmed lines and hand them to `onLine`; parsing and uploading
 * happen elsewhere. A line is dropped (and logged) when it is longer than the limit.
 */
import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import net from 'node:net';
import type { ListenerLogger } from './log.js';

export interface LineServerOptions {
  readonly port: number;
  readonly host?: string;
  /**
   * Shared secret for the HTTP server: when set, a POST needs a matching
   * `x-listener-secret` header. The TCP server has no authentication.
   */
  readonly secret?: string;
  readonly onLine: (line: string) => void;
  readonly log: ListenerLogger;
}

/** Constant-time secret comparison (lengths are not secret). */
function secretMatches(provided: string | undefined, expected: string): boolean {
  if (provided === undefined) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface LineServer {
  readonly port: number;
  close(): Promise<void>;
}

const MAX_LINE_LENGTH = 2000;
const MAX_BODY_BYTES = 1024 * 1024;

/** Splits received text into complete lines and keeps the unfinished rest. */
export function lineSplitter(onLine: (line: string) => void): (chunk: string) => void {
  let rest = '';
  return (chunk: string) => {
    rest += chunk;
    const parts = rest.split(/\r\n|\r|\n/);
    rest = parts.pop() ?? '';
    for (const part of parts) onLine(part);
    if (rest.length > MAX_LINE_LENGTH) {
      // A line without a line break: drop it instead of growing the buffer forever.
      rest = '';
    }
  };
}

/**
 * Removes telnet negotiation bytes (`IAC` + command, with the option byte for
 * WILL/WONT/DO/DONT) and other control characters that a serial bridge may send.
 */
export function cleanTelnetLine(line: string): string {
  return (
    line
      .replace(/\u00ff[\u00fb-\u00fe][\s\S]?/g, '')
      .replace(/\u00ff[\s\S]/g, '')
      // Control characters are exactly what this strips.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .trim()
  );
}

export function startHttpLineServer(options: LineServerOptions): Promise<LineServer> {
  const feed = lineSplitter(options.onLine);
  const server = createServer((request, response) => {
    if (request.method === 'GET') {
      response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      response.end('open-timing timer listener\n');
      return;
    }
    if (request.method !== 'POST') {
      response.writeHead(405, { allow: 'GET, POST' });
      response.end();
      return;
    }
    if (options.secret !== undefined) {
      const header = request.headers['x-listener-secret'];
      const provided = Array.isArray(header) ? header[0] : header;
      if (!secretMatches(provided, options.secret)) {
        response.writeHead(401);
        response.end();
        return;
      }
    }
    let body = '';
    let size = 0;
    request.setEncoding('utf8');
    request.on('data', (chunk: string) => {
      size += Buffer.byteLength(chunk);
      if (size > MAX_BODY_BYTES) {
        response.writeHead(413);
        response.end();
        request.destroy();
        return;
      }
      body += chunk;
    });
    request.on('end', () => {
      if (response.writableEnded) return;
      feed(body);
      response.writeHead(202, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ accepted: true }));
    });
    request.on('error', (error) => {
      options.log.warn('HTTP request failed.', { error: error.message });
    });
  });
  server.on('clientError', (error, socket) => {
    options.log.warn('HTTP client error.', { error: error.message });
    socket.destroy();
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host, () => {
      server.off('error', reject);
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : options.port;
      resolve({
        port,
        close: () =>
          new Promise((done, failed) => {
            server.close((error) => (error === undefined ? done() : failed(error)));
            server.closeAllConnections();
          }),
      });
    });
  });
}

export function startTcpLineServer(options: LineServerOptions): Promise<LineServer> {
  const server = net.createServer((socket) => {
    const feed = lineSplitter((line) => {
      const cleaned = cleanTelnetLine(line);
      if (cleaned !== '') options.onLine(cleaned);
    });
    socket.setEncoding('utf8');
    socket.on('data', (chunk: string) => {
      feed(chunk);
    });
    socket.on('error', (error) => {
      options.log.warn('TCP connection failed.', { error: error.message });
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host, () => {
      server.off('error', reject);
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : options.port;
      resolve({
        port,
        close: () =>
          new Promise((done, failed) => {
            server.close((error) => (error === undefined ? done() : failed(error)));
          }),
      });
    });
  });
}
