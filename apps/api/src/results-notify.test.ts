/** Integration tests for emailing the results link to participants (roadmap 3.2). */
import { afterEach, describe, expect, it } from 'vitest';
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

function suite(kind: DbKind, skip: boolean): void {
  describe.skipIf(skip)(`results notification (${kind})`, () => {
    let t: TestApp | undefined;
    afterEach(async () => {
      await t?.cleanup();
      t = undefined;
    });

    const setup = async () => {
      t = await createTestApp(kind, { PUBLIC_URL: 'https://timing.example.org' });
      const tt = t;
      const admin = await setupAdmin(tt);
      const mkUser = async (email: string, roles: string[]) => {
        const res = await tt.app.inject({
          method: 'POST',
          url: '/api/users',
          headers: { cookie: admin },
          payload: { email, displayName: email, roles, password: PASSWORD },
        });
        expect(res.statusCode).toBe(201);
        return cookieFrom((await login(tt, email, PASSWORD)).headers['set-cookie']);
      };
      const org = await mkUser('org@example.org', ['organizer']);
      const other = await mkUser('other@example.org', ['organizer']);
      const keeper = await mkUser('keeper@example.org', ['timekeeper']);

      const call = async (
        method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
        url: string,
        cookie?: string,
        payload?: unknown,
      ) => {
        const res = await tt.app.inject({
          method,
          url,
          headers: cookie !== undefined ? { cookie } : {},
          ...(payload !== undefined ? { payload: payload as object } : {}),
        });
        return { status: res.statusCode, json: () => res.json<Json>() };
      };

      const createEvent = async () => {
        const created = await call('POST', '/api/events', org, {
          name: 'Time trial',
          date: '2024-06-15',
          location: 'Town',
          registrationDeadline: tt.clock.time + DAY,
          registrationOpen: true,
        });
        expect(created.status).toBe(201);
        return created.json().event.id as string;
      };

      const addRegistration = async (eventId: string, firstName: string, contact: string) => {
        const res = await call('POST', `/api/events/${eventId}/registrations`, org, {
          firstName,
          lastName: 'Muster',
          birthDate: '1990-01-01',
          gender: 'female',
          contact,
          consent: true,
        });
        expect(res.status).toBe(201);
      };

      return { tt, org, other, keeper, call, createEvent, addRegistration };
    };

    it('emails the results link once per address and counts the rest', async () => {
      const { tt, org, call, createEvent, addRegistration } = await setup();
      const eventId = await createEvent();
      await addRegistration(eventId, 'Anna', 'anna@example.org');
      await addRegistration(eventId, 'Bernd', 'anna@example.org');
      await addRegistration(eventId, 'Cara', '0170 1234567');

      const unpublished = await call('POST', `/api/events/${eventId}/results/notify`, org);
      expect(unpublished.status).toBe(409);
      expect(unpublished.json().error).toBe('results_not_published');
      expect(tt.mailer.sent).toHaveLength(0);

      await call('POST', `/api/events/${eventId}/results/publish`, org);
      const notified = await call('POST', `/api/events/${eventId}/results/notify`, org);
      expect(notified.status).toBe(200);
      expect(notified.json()).toEqual({ sent: 1, skipped: 2, failed: 0 });
      expect(tt.mailer.sent).toHaveLength(1);
      expect(tt.mailer.sent[0]?.to).toBe('anna@example.org');
      expect(tt.mailer.sent[0]?.text).toContain(
        `https://timing.example.org/events/${eventId}/results`,
      );
    });

    it('counts a failing mailer without aborting, and restricts who may notify', async () => {
      const { tt, org, other, keeper, call, createEvent, addRegistration } = await setup();
      const eventId = await createEvent();
      await addRegistration(eventId, 'Anna', 'anna@example.org');
      await addRegistration(eventId, 'Bernd', 'bernd@example.org');
      await call('POST', `/api/events/${eventId}/results/publish`, org);

      expect((await call('POST', `/api/events/${eventId}/results/notify`, other)).status).toBe(403);
      expect((await call('POST', `/api/events/${eventId}/results/notify`, keeper)).status).toBe(
        403,
      );

      tt.mailer.failWith = new Error('SMTP down');
      const failed = await call('POST', `/api/events/${eventId}/results/notify`, org);
      expect(failed.status).toBe(200);
      expect(failed.json()).toEqual({ sent: 0, skipped: 0, failed: 2 });
      tt.mailer.failWith = undefined;
      const again = await call('POST', `/api/events/${eventId}/results/notify`, org);
      expect(again.json()).toEqual({ sent: 2, skipped: 0, failed: 0 });
    });
  });
}

suite('sqlite', false);
suite('postgres', POSTGRES_URL === undefined);
