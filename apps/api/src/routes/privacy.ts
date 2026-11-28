/**
 * Event anonymization (Req 12.5, 12.7-12.9). Registration deletion (Req 4.3, 12.4) lives with the
 * other registration routes: `DELETE /api/events/:eventId/registrations/:registrationId` removes
 * the registration, its time records and its result, and audits the deletion without personal
 * data.
 */
import { anonymizeEventRegistrations } from '@open-timing/domain';
import type { FastifyInstance } from 'fastify';
import { audit } from '../audit.js';
import { loadManagedEvent } from '../auth/event-access.js';
import { requireAction } from '../auth/guards.js';
import type { AppContext } from '../context.js';
import { eventTransaction } from '../events/results-service.js';
import { HttpError, errorResponseSchema } from '../http/errors.js';
import { eventParams } from './schemas.js';

export function registerPrivacyRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { repos } = ctx.store;

  app.post<{ Params: { eventId: string }; Querystring: { confirm?: boolean } }>(
    '/api/events/:eventId/anonymize',
    {
      preHandler: requireAction('user.manage'),
      schema: {
        tags: ['privacy'],
        summary:
          'Administrator only. Replaces participant names and contact data of the event with anonymized values and keeps all results. Irreversible: needs confirm=true; without it the response (409) states how many registrations would change.',
        params: eventParams,
        querystring: {
          type: 'object',
          additionalProperties: false,
          properties: { confirm: { type: 'boolean' } },
        },
        response: {
          200: { type: 'object', properties: { anonymized: { type: 'integer' } } },
          403: errorResponseSchema,
          404: errorResponseSchema,
          409: {
            type: 'object',
            properties: {
              error: { type: 'string' },
              message: { type: 'string' },
              registrationCount: { type: 'integer' },
            },
          },
        },
      },
    },
    async (request) => {
      const event = await loadManagedEvent(ctx, request.auth, request.params.eventId);
      if (request.query.confirm !== true) {
        throw new HttpError(
          409,
          'confirmation_required',
          'Anonymization cannot be undone. Repeat the request with confirm=true.',
          {},
          undefined,
          { registrationCount: await repos.registrations.countByEvent(event.id) },
        );
      }
      const anonymized = await eventTransaction(ctx.store, event.id, async (r) => {
        const rows = await r.registrations.listByEvent(event.id);
        const next = anonymizeEventRegistrations(
          event.id,
          rows.map((row) => ({ ...row, contact: row.contact as string | null })),
        );
        let changed = 0;
        for (const [i, row] of rows.entries()) {
          const after = next[i];
          if (after === undefined || row.anonymized) continue;
          // `contact` is a required column: an empty string stands for "no contact data".
          await r.registrations.update(row.id, {
            firstName: after.firstName,
            lastName: after.lastName,
            contact: after.contact ?? '',
            anonymized: true,
          });
          changed++;
        }
        // Results are not touched: time, ranks, status and the link to the registration stay.
        await audit(
          ctx,
          {
            entity: 'event',
            entityId: event.id,
            action: 'event.anonymize',
            userId: request.auth?.user.id,
            details: { anonymized: changed },
          },
          r,
        );
        return changed;
      });
      return { anonymized };
    },
  );
}
