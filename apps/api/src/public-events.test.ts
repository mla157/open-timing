/** Integration tests for the public event list and the calendar export (roadmap 3.3). */
import { afterEach, describe, expect, it } from 'vitest';
import { upcomingPublicEvents } from './routes/public-events.js';
import {
  cookieFrom,
  createTestApp,
  login,
  POSTGRES_URL,
  setupAdmin,
  type DbKind,
  type TestApp,
} from './test-helpers.js';

const PASSWORD = 'a long enough password';
const DAY = 24 * 60 * 60 * 1000;

interface Json {
  [key: string]: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

describe('upcomingPublicEvents', () => {
  const base = {
    ownerId: 'u1',
    location: 'Town',
    registrationDeadline: 0,
    registrationOpen: true,
    type: 'individual_time_trial' as const,
    ageBasis: 'event_date' as const,
    timeResolution: 'milliseconds' as const,
    syncThresholdMs: 100,
    certificatesEnabled: true,
    resultsPublished: false,
    emailConfirmationEnabled: false,
    privacyNotice: '',
  };
  it('keeps upcoming events with open registration, sorted by date', () => {
    const events = [
      { ...base, id: 'b', name: 'Later', date: '2024-07-01' },
      { ...base, id: 'closed', name: 'Closed', date: '2024-06-20', registrationOpen: false },
      { ...base, id: 'past', name: 'Past', date: '2024-05-01' },
      { ...base, id: 'a', name: 'Today', date: '2024-06-15' },
    ];
    expect(upcomingPublicEvents(events, '2024-06-15').map((e) => e.id)).toEqual(['a', 'b']);
  });
});

function suite(kind: DbKind, skip: boolean): void {
  describe.skipIf(skip)(`public events (${kind})`, () => {
    let t: TestApp | undefined;
    afterEach(async () => {
      await t?.cleanup();
      t = undefined;
    });

    const setup = async () => {
      t = await createTestApp(kind, { PUBLIC_URL: 'https://timing.example.org' });
      const tt = t;
      const admin = await setupAdmin(tt);
      await tt.app.inject({
        method: 'POST',
        url: '/api/users',
        headers: { cookie: admin },
        payload: {
          email: 'org@example.org',
          displayName: 'org',
          roles: ['organizer'],
          password: PASSWORD,
        },
      });
      const org = cookieFrom((await login(tt, 'org@example.org', PASSWORD)).headers['set-cookie']);
      const createEvent = async (body: Json) => {
        const res = await tt.app.inject({
          method: 'POST',
          url: '/api/events',
          headers: { cookie: org },
          payload: {
            name: 'Time trial',
            date: '2024-06-15',
            location: 'Town',
            registrationDeadline: tt.clock.time + DAY,
            ...body,
          },
        });
        expect(res.statusCode).toBe(201);
        return res.json<Json>().event.id as string;
      };
      return { tt, org, createEvent };
    };

    it('lists only upcoming events with open registration', async () => {
      const { tt, createEvent } = await setup();
      const open = await createEvent({ name: 'Open', date: '2027-06-15', registrationOpen: true });
      await createEvent({ name: 'Closed', date: '2027-07-15', registrationOpen: false });
      await createEvent({ name: 'Past', date: '2020-01-01', registrationOpen: true });
      const res = await tt.app.inject({ method: 'GET', url: '/api/public/events' });
      expect(res.statusCode).toBe(200);
      const events = res.json<Json>().events as Json[];
      expect(events.map((e) => e.id)).toEqual([open]);
      expect(events[0]).toMatchObject({ name: 'Open', date: '2027-06-15', location: 'Town' });
    });

    it('downloads an event as an iCalendar file', async () => {
      const { tt, createEvent } = await setup();
      const id = await createEvent({ name: 'Zeitfahren, Testhausen', date: '2027-06-15' });
      const res = await tt.app.inject({
        method: 'GET',
        url: `/api/public/events/${id}/calendar.ics`,
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/calendar');
      expect(res.headers['content-disposition']).toContain(`event-${id}.ics`);
      const body = res.body;
      const unfolded = body.replace(/\r\n /g, '');
      expect(body).toContain('BEGIN:VEVENT');
      expect(body).toContain('DTSTART;VALUE=DATE:20270615');
      expect(body).toContain('DTEND;VALUE=DATE:20270616');
      // The comma of the name is escaped.
      expect(body).toContain('SUMMARY:Zeitfahren\\, Testhausen');
      expect(unfolded).toContain(`Event page: https://timing.example.org/events/${id}`);

      const missing = await tt.app.inject({
        method: 'GET',
        url: '/api/public/events/unknown/calendar.ics',
      });
      expect(missing.statusCode).toBe(404);
    });
  });
}

suite('sqlite', false);
suite('postgres', POSTGRES_URL === undefined);
