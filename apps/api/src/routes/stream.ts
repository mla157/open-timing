/**
 * Live stream of time record changes and the clock-offset endpoint (Req 5.9, 18.4).
 *
 * The stream is Server-Sent Events. The browser `EventSource` sends the session cookie with the
 * request, so the normal cookie authentication applies. A client that reconnects should reload
 * the record list: messages are not replayed.
 */
import type { FastifyInstance } from 'fastify';
import { loadViewableEvent } from '../auth/event-access.js';
import { requireAction } from '../auth/guards.js';
import type { AppContext } from '../context.js';
import type { StreamMessage } from '../events/event-bus.js';
import { errorResponseSchema } from '../http/errors.js';
import { eventParams } from './schemas.js';

/** A client that lets this many bytes pile up is too slow and is disconnected. */
const MAX_BUFFERED_BYTES = 1024 * 1024;

export function formatSseMessage(id: number, message: StreamMessage): string {
  return `id: ${id}\nevent: ${message.event}\ndata: ${JSON.stringify(message.data)}\n\n`;
}

export function registerStreamRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get<{ Params: { eventId: string } }>(
    '/api/events/:eventId/stream',
    {
      preHandler: requireAction('timeRecord.view', 'eventId'),
      schema: {
        tags: ['timekeeping'],
        summary:
          'Server-Sent Events stream of an event: `record.created`, `record.updated`, `record.deleted` and `results.updated`. Sends a heartbeat comment periodically. Requires the session cookie (works with EventSource) or a bearer token.',
        params: eventParams,
        produces: ['text/event-stream'],
        response: { 401: errorResponseSchema, 403: errorResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const event = await loadViewableEvent(ctx, request.auth, request.params.eventId);

      reply.hijack();
      const raw = reply.raw;
      raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        // Tells reverse proxies such as nginx not to buffer the stream.
        'X-Accel-Buffering': 'no',
        'X-Content-Type-Options': 'nosniff',
        // The hijacked response bypasses the onSend security headers in app.ts.
        'Content-Security-Policy': "frame-ancestors 'none'",
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        ...(ctx.config.publicUrl.startsWith('https:')
          ? { 'Strict-Transport-Security': 'max-age=31536000' }
          : {}),
      });
      raw.write('retry: 3000\n: connected\n\n');

      let nextId = 1;
      let closed = false;
      let unsubscribe = (): void => {};
      const cleanup = (): void => {
        if (closed) return;
        closed = true;
        clearInterval(timer);
        unsubscribe();
        if (!raw.writableEnded) raw.end();
      };
      const write = (chunk: string): void => {
        if (closed) return;
        if (raw.destroyed || raw.writableLength > MAX_BUFFERED_BYTES) {
          cleanup();
          return;
        }
        raw.write(chunk);
      };

      unsubscribe = ctx.bus.subscribe(event.id, {
        send: (message) => {
          write(formatSseMessage(nextId++, message));
        },
        close: cleanup,
      });
      const timer = setInterval(() => {
        write(': heartbeat\n\n');
      }, ctx.sseHeartbeatMs);
      timer.unref();

      request.raw.on('close', cleanup);
      raw.on('close', cleanup);
      raw.on('error', cleanup);
    },
  );

  app.post<{ Params: { eventId: string } }>(
    '/api/events/:eventId/clock-offset',
    {
      preHandler: requireAction('timeRecord.record', 'eventId'),
      schema: {
        tags: ['timekeeping'],
        summary:
          'Clock-offset measurement: returns the server time when the request arrived and when the response was sent (epoch ms). The client computes the offset and its uncertainty from the four timestamps. Does not access the database.',
        params: eventParams,
        response: {
          200: {
            type: 'object',
            properties: {
              serverReceivedMs: { type: 'integer' },
              serverSentMs: { type: 'integer' },
            },
          },
          401: errorResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    (request) => ({ serverReceivedMs: request.receivedAt, serverSentMs: ctx.now() }),
  );
}
