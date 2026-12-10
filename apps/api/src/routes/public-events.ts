/**
 * Public event directory and calendar export (roadmap 3.3). Both endpoints need no login: the
 * event facts they show are the same ones the public registration and results pages show.
 */
import { eventCalendar } from '@open-timing/domain';
import type { Event } from '@open-timing/shared';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../context.js';
import { errorResponseSchema, notFound } from '../http/errors.js';
import { eventParams } from './schemas.js';

/**
 * Events for the public list: upcoming (the event date is today or later) and with open
 * registration. A closed or past event stays reachable by its direct link but is no longer
 * advertised, and an event that was never opened is never listed.
 */
export function upcomingPublicEvents(events: readonly Event[], today: string): Event[] {
  return events
    .filter((event) => event.registrationOpen && event.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

export function registerPublicEventRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { repos } = ctx.store;

  app.get(
    '/api/public/events',
    {
      schema: {
        tags: ['public'],
        summary:
          'Upcoming events with open registration, sorted by date. The page behind it lists them with links to each event.',
        response: {
          200: {
            type: 'object',
            properties: {
              events: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    name: { type: 'string' },
                    date: { type: 'string' },
                    location: { type: 'string' },
                    registrationDeadline: { type: 'integer' },
                  },
                },
              },
            },
          },
        },
        security: [],
      },
    },
    async () => {
      // Event dates are calendar dates, so today is the UTC date of the server clock.
      const today = new Date(ctx.now()).toISOString().slice(0, 10);
      return {
        events: upcomingPublicEvents(await repos.events.list(), today).map((event) => ({
          id: event.id,
          name: event.name,
          date: event.date,
          location: event.location,
          registrationDeadline: event.registrationDeadline,
        })),
      };
    },
  );

  app.get<{ Params: { eventId: string } }>(
    '/api/public/events/:eventId/calendar.ics',
    {
      schema: {
        tags: ['public'],
        summary:
          'The event as an all-day iCalendar file (RFC 5545) for "add to calendar". Contains the link to the event page.',
        params: eventParams,
        response: { 404: errorResponseSchema },
        security: [],
      },
    },
    async (request, reply) => {
      const event = await repos.events.findById(request.params.eventId);
      if (event === undefined) throw notFound('Event not found.');
      const ics = eventCalendar(
        {
          id: event.id,
          name: event.name,
          date: event.date,
          location: event.location,
          description: `Event page: ${ctx.config.publicUrl}/events/${encodeURIComponent(event.id)}`,
        },
        ctx.now(),
      );
      return reply
        .type('text/calendar; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="event-${event.id}.ics"`)
        .send(ics);
    },
  );
}
