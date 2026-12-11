import net from 'node:net';
import { describe, expect, it } from 'vitest';
import type { ListenerLogger } from './log.js';
import {
  cleanTelnetLine,
  lineSplitter,
  startHttpLineServer,
  startTcpLineServer,
} from './server.js';

const silent: ListenerLogger = { info: () => {}, warn: () => {}, error: () => {} };

describe('timer listener line handling (roadmap 5.1)', () => {
  it('splits chunks into lines and keeps the unfinished rest', () => {
    const lines: string[] = [];
    const feed = lineSplitter((line) => lines.push(line));
    feed('12:00:01 1\r\n12:00');
    expect(lines).toEqual(['12:00:01 1']);
    feed(':02 2\n12:00:03 3');
    expect(lines).toEqual(['12:00:01 1', '12:00:02 2']);
    feed('\n');
    expect(lines).toEqual(['12:00:01 1', '12:00:02 2', '12:00:03 3']);
  });

  it('drops an endless line instead of growing forever', () => {
    const lines: string[] = [];
    const feed = lineSplitter((line) => lines.push(line));
    feed('x'.repeat(5000));
    feed('OK\n');
    expect(lines).toEqual(['OK']);
  });

  it('strips telnet negotiation and control characters', () => {
    // IAC WILL ECHO, then a line, NUL and bell.
    expect(cleanTelnetLine('\u00ff\u00fb\u0001CHIP-1\u0000\u0007')).toBe('CHIP-1');
    expect(cleanTelnetLine(' 12:00:00.500 ')).toBe('12:00:00.500');
  });

  it('receives lines posted over HTTP', async () => {
    const lines: string[] = [];
    const server = await startHttpLineServer({
      port: 0,
      host: '127.0.0.1',
      onLine: (line) => lines.push(line),
      log: silent,
    });
    try {
      const response = await fetch(`http://127.0.0.1:${String(server.port)}/`, {
        method: 'POST',
        body: '12:00:01 1\n12:00:02 2\n',
      });
      expect(response.status).toBe(202);
      expect(lines).toEqual(['12:00:01 1', '12:00:02 2']);
      expect((await fetch(`http://127.0.0.1:${String(server.port)}/`)).status).toBe(200);
    } finally {
      await server.close();
    }
  });

  it('requires the shared secret for HTTP posts when one is configured', async () => {
    const lines: string[] = [];
    const server = await startHttpLineServer({
      port: 0,
      host: '127.0.0.1',
      secret: 'a-long-random-secret',
      onLine: (line) => lines.push(line),
      log: silent,
    });
    try {
      const url = `http://127.0.0.1:${String(server.port)}/`;
      const noHeader = await fetch(url, { method: 'POST', body: '12:00:01 1\n' });
      expect(noHeader.status).toBe(401);
      const wrong = await fetch(url, {
        method: 'POST',
        body: '12:00:01 1\n',
        headers: { 'x-listener-secret': 'wrong-secret' },
      });
      expect(wrong.status).toBe(401);
      expect(lines).toEqual([]);
      const okResponse = await fetch(url, {
        method: 'POST',
        body: '12:00:01 1\n',
        headers: { 'x-listener-secret': 'a-long-random-secret' },
      });
      expect(okResponse.status).toBe(202);
      expect(lines).toEqual(['12:00:01 1']);
      // The banner stays reachable for health checks; it ingests nothing.
      expect((await fetch(url)).status).toBe(200);
    } finally {
      await server.close();
    }
  });

  it('receives lines streamed over TCP', async () => {
    const lines: string[] = [];
    let arrived: (lines: string[]) => void = () => {};
    const received = new Promise<string[]>((resolve) => {
      arrived = resolve;
    });
    const server = await startTcpLineServer({
      port: 0,
      host: '127.0.0.1',
      onLine: (line) => {
        lines.push(line);
        arrived(lines);
      },
      log: silent,
    });
    try {
      const socket = net.connect(server.port, '127.0.0.1', () => {
        socket.write('CHIP-1\r\n');
      });
      await received;
      socket.end();
      expect(lines).toEqual(['CHIP-1']);
    } finally {
      await server.close();
    }
  });
});
