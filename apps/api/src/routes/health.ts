import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';

/** Health check (Req 11.6): API reachable (we answered) and database reachable. */
export function registerHealthRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get(
    '/health',
    {
      schema: {
        tags: ['platform'],
        summary: 'Reports whether the API and the database are reachable',
        response: {
          200: {
            type: 'object',
            properties: {
              status: { type: 'string' },
              api: { type: 'string' },
              database: { type: 'string' },
            },
          },
          503: {
            type: 'object',
            properties: {
              status: { type: 'string' },
              api: { type: 'string' },
              database: { type: 'string' },
            },
          },
        },
      },
    },
    async (_request, reply) => {
      const database = (await ctx.store.db.ping()) ? 'ok' : 'unreachable';
      const ok = database === 'ok';
      return reply
        .code(ok ? 200 : 503)
        .send({ status: ok ? 'ok' : 'degraded', api: 'ok', database });
    },
  );
}
