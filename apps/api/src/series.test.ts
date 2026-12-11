/** Integration tests for championship series (roadmap 3.1, docs/spec/series-ranking.md). */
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
  describe.skipIf(skip)(`series (${kind})`, () => {
    let t: TestApp | undefined;
    afterEach(async () => {
      await t?.cleanup();
      t = undefined;
    });

    const setup = async () => {
      t = await createTestApp(kind);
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
        const cookie = cookieFrom((await login(tt, email, PASSWORD)).headers['set-cookie']);
        return { id: res.json<Json>().user.id as string, cookie };
      };
      const org = await mkUser('org@example.org', ['organizer']);
      const other = await mkUser('other@example.org', ['organizer']);
      const keeper = await mkUser('keeper@example.org', ['timekeeper']);

      const call = async (
        method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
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
        tt.clock.advance(1);
        return { status: res.statusCode, json: () => res.json<Json>(), body: res.body };
      };

      const createEvent = async (name: string, cookie = org.cookie) => {
        const res = await call('POST', '/api/events', cookie, {
          name,
          date: '2024-06-15',
          location: 'Town',
          registrationDeadline: tt.clock.time + DAY,
          registrationOpen: true,
        });
        expect(res.status).toBe(201);
        return res.json().event as Json;
      };

      /** Registers a person publicly and gives them a start number. */
      const addParticipant = async (eventId: string, startNumber: number, person: Json) => {
        const registered = await call(
          'POST',
          `/api/public/events/${eventId}/registrations`,
          undefined,
          {
            firstName: person.firstName,
            lastName: person.lastName,
            birthDate: person.birthDate ?? '1990-01-01',
            gender: 'male',
            contact: `${person.firstName}@example.org`,
            consent: true,
          },
        );
        expect(registered.status).toBe(201);
        const registrationId = registered.json().registrationId as string;
        const patched = await call(
          'PATCH',
          `/api/events/${eventId}/registrations/${registrationId}`,
          org.cookie,
          { startNumber },
        );
        expect(patched.status).toBe(200);
        return registrationId;
      };

      const record = (eventId: string, startNumber: number, type: 'start' | 'finish', at: number) =>
        call('POST', `/api/events/${eventId}/time-records`, org.cookie, {
          records: [
            {
              recordIdentifier: `${type}-${startNumber}-${at}`,
              type,
              source: 'online',
              deviceTapMs: at,
              startNumber,
            },
          ],
        });

      const createSeries = async (body: Json = {}, cookie = org.cookie) => {
        const res = await call('POST', '/api/series', cookie, { name: 'Cup', ...body });
        expect(res.status).toBe(201);
        return res.json().series as Json;
      };

      return {
        tt,
        admin,
        org,
        other,
        keeper,
        call,
        createEvent,
        addParticipant,
        record,
        createSeries,
      };
    };

    it('creates and lists series: owners and administrators only', async () => {
      const { call, createSeries, org, other, keeper, admin } = await setup();
      const series = await createSeries({ scoring: 'best_of', bestOf: 2, minEvents: 2 });
      expect(series).toMatchObject({
        name: 'Cup',
        ownerId: org.id,
        scoring: 'best_of',
        bestOf: 2,
        minEvents: 2,
      });

      const own = await call('GET', '/api/series', org.cookie);
      expect(own.status).toBe(200);
      expect(own.json().series).toHaveLength(1);
      expect(own.json().series[0]).toMatchObject({ id: series.id, eventCount: 0 });

      expect((await call('GET', '/api/series', other.cookie)).json().series).toHaveLength(0);
      expect((await call('GET', '/api/series', admin)).json().series).toHaveLength(1);
      // Timekeepers have no series access at all.
      expect((await call('GET', '/api/series', keeper.cookie)).status).toBe(403);
      expect((await call('GET', `/api/series/${series.id}`, keeper.cookie)).status).toBe(403);
      // Another organizer neither sees nor opens it.
      expect((await call('GET', `/api/series/${series.id}`, other.cookie)).status).toBe(403);
      expect((await call('GET', `/api/series/${series.id}`, admin)).status).toBe(200);
    });

    it('validates the scoring rule', async () => {
      const { call, org } = await setup();
      expect((await call('POST', '/api/series', org.cookie, { name: 'Cup' })).status).toBe(201);
      const missing = await call('POST', '/api/series', org.cookie, {
        name: 'Cup',
        scoring: 'best_of',
      });
      expect(missing.status).toBe(400);
      expect(missing.json().error).toBe('invalid_series');
      const blank = await call('POST', '/api/series', org.cookie, { name: '   ' });
      expect(blank.status).toBe(400);
    });

    it('aggregates results across events (sum and best_of, minEvents)', async () => {
      const { call, createEvent, addParticipant, record, createSeries, org } = await setup();
      const e1 = await createEvent('Race 1');
      const e2 = await createEvent('Race 2');
      const max = { firstName: 'Max', lastName: 'Muster' };
      const erika = { firstName: 'Erika', lastName: 'Beispiel' };
      for (const event of [e1, e2]) {
        await addParticipant(event.id, 1, max);
        await addParticipant(event.id, 2, erika);
      }
      // Race 1: Max 10 s (rank 1), Erika 11 s (rank 2).
      await record(e1.id, 1, 'start', 1000);
      await record(e1.id, 1, 'finish', 11000);
      await record(e1.id, 2, 'start', 2000);
      await record(e1.id, 2, 'finish', 13000);
      // Race 2: Erika 10 s (rank 1), Max 12 s (rank 2).
      await record(e2.id, 1, 'start', 1000);
      await record(e2.id, 1, 'finish', 13000);
      await record(e2.id, 2, 'start', 2000);
      await record(e2.id, 2, 'finish', 12000);

      const series = await createSeries();
      for (const event of [e1, e2]) {
        const added = await call('POST', `/api/series/${series.id}/events`, org.cookie, {
          eventId: event.id,
        });
        expect(added.status).toBe(204);
      }

      const detail = await call('GET', `/api/series/${series.id}?locale=en`, org.cookie);
      expect(detail.status).toBe(200);
      const body = detail.json();
      expect(body.events).toHaveLength(2);
      const rows = body.ranking.groups[0].rows as Json[];
      // Sum: Erika 2+1 = 3 points, Max 1+2 = 3 points. Tie: shared rank 1.
      expect(rows).toHaveLength(2);
      expect(rows.map((r) => r.points)).toEqual([3, 3]);
      expect(rows.map((r) => r.rank)).toEqual([1, 1]);
      expect(rows[0]?.cells[0]?.elapsed).toBeDefined();

      // Best of one: both keep their best rank 1.
      const best = await call('PATCH', `/api/series/${series.id}`, org.cookie, {
        scoring: 'best_of',
        bestOf: 1,
      });
      expect(best.status).toBe(200);
      expect(best.json().series).toMatchObject({ scoring: 'best_of', bestOf: 1 });
      const bestDetail = await call('GET', `/api/series/${series.id}`, org.cookie);
      expect((bestDetail.json().ranking.groups[0].rows as Json[]).map((r) => r.points)).toEqual([
        1, 1,
      ]);

      // Two events required: still ranked (both have two scored results).
      await call('PATCH', `/api/series/${series.id}`, org.cookie, { minEvents: 3 });
      const strict = await call('GET', `/api/series/${series.id}`, org.cookie);
      const strictRows = strict.json().ranking.groups[0].rows as Json[];
      expect(strictRows.every((r) => r.rank === undefined)).toBe(true);

      // Switching back to sum clears bestOf.
      const sum = await call('PATCH', `/api/series/${series.id}`, org.cookie, { scoring: 'sum' });
      expect(sum.json().series.bestOf).toBeUndefined();
      expect(
        (await call('PATCH', `/api/series/${series.id}`, org.cookie, { bestOf: 1 })).status,
      ).toBe(400);
    });

    it('publishes standings of the published events only (roadmap: public series standings)', async () => {
      const { call, createEvent, addParticipant, record, createSeries, org, tt } = await setup();
      const e1 = await createEvent('Race 1');
      const e2 = await createEvent('Race 2');
      const max = { firstName: 'Max', lastName: 'Muster' };
      const erika = { firstName: 'Erika', lastName: 'Beispiel' };
      for (const event of [e1, e2]) {
        await addParticipant(event.id, 1, max);
        await addParticipant(event.id, 2, erika);
      }
      await record(e1.id, 1, 'start', 1000);
      await record(e1.id, 1, 'finish', 11000);
      await record(e1.id, 2, 'start', 2000);
      await record(e1.id, 2, 'finish', 13000);
      await record(e2.id, 1, 'start', 1000);
      await record(e2.id, 1, 'finish', 13000);
      await record(e2.id, 2, 'start', 2000);
      await record(e2.id, 2, 'finish', 12000);
      const series = await createSeries();
      for (const event of [e1, e2]) {
        await call('POST', `/api/series/${series.id}/events`, org.cookie, { eventId: event.id });
      }

      const publicUrl = `/api/public/series/${series.id}`;
      // Nothing published yet: the series does not exist for visitors.
      expect((await call('GET', publicUrl)).status).toBe(404);

      await call('POST', `/api/events/${e1.id}/results/publish`, org.cookie);
      const first = await call('GET', `${publicUrl}?locale=en`);
      expect(first.status).toBe(200);
      const firstBody = first.json();
      expect(firstBody.events).toHaveLength(1);
      expect(firstBody.events[0]).toMatchObject({ id: e1.id, name: 'Race 1' });
      expect(firstBody.series).toMatchObject({ id: series.id, name: 'Cup', scoring: 'sum' });
      expect(firstBody.series.ownerId).toBeUndefined();
      const firstRows = firstBody.ranking.groups[0].rows as Json[];
      expect(firstRows.map((r) => [r.lastName, r.points])).toEqual([
        ['Muster', 1],
        ['Beispiel', 2],
      ]);
      expect(firstRows[0]?.key).toBeUndefined();
      expect(first.body).not.toContain('1990-01-01');
      expect(first.body).not.toContain('example.org');
      expect(first.body).not.toContain('ownerId');

      await call('POST', `/api/events/${e2.id}/results/publish`, org.cookie);
      const both = await call('GET', publicUrl);
      expect(both.json().events).toHaveLength(2);
      expect((both.json().ranking.groups[0].rows as Json[]).map((r) => r.points)).toEqual([3, 3]);

      // An event with an access password drops out of the public table until the visitor
      // entered that event's password (its access cookie).
      const passworded = await tt.app.inject({
        method: 'PUT',
        url: `/api/events/${e2.id}/access-password`,
        headers: { cookie: org.cookie },
        payload: { password: 'secret-pw' },
      });
      expect(passworded.statusCode).toBe(200);
      const locked = await call('GET', publicUrl);
      expect(locked.json().events.map((e: Json) => e.id)).toEqual([e1.id]);
      const entered = await tt.app.inject({
        method: 'POST',
        url: `/api/public/events/${e2.id}/access`,
        payload: { password: 'secret-pw' },
      });
      expect(entered.statusCode).toBe(204);
      const accessCookie = cookieFrom(entered.headers['set-cookie']);
      const unlocked = await call('GET', publicUrl, accessCookie);
      expect(unlocked.json().events).toHaveLength(2);

      // One included event abbreviates names: the whole public table follows it.
      await call('PATCH', `/api/events/${e1.id}`, org.cookie, { abbreviateNames: true });
      const abbreviated = await call('GET', publicUrl, accessCookie);
      const rows = abbreviated.json().ranking.groups[0].rows as Json[];
      expect(rows.map((r) => r.lastName).sort()).toEqual(['B.', 'M.']);
      expect(abbreviated.body).not.toContain('Muster');
      expect(abbreviated.body).not.toContain('Beispiel');
    });

    it('records DNS in the table without scoring it', async () => {
      const { call, createEvent, addParticipant, record, createSeries, org } = await setup();
      const e1 = await createEvent('Race 1');
      await addParticipant(e1.id, 1, { firstName: 'Max', lastName: 'Muster' });
      await addParticipant(e1.id, 2, { firstName: 'Erika', lastName: 'Beispiel' });
      await record(e1.id, 1, 'start', 1000);
      await record(e1.id, 1, 'finish', 11000);
      const registrations = (
        await call('GET', `/api/events/${e1.id}/registrations`, org.cookie)
      ).json().registrations as Json[];
      const erika = registrations.find((r) => r.startNumber === 2);
      expect(erika).toBeDefined();
      await call('PATCH', `/api/events/${e1.id}/registrations/${erika?.id ?? ''}`, org.cookie, {
        participationStatus: 'DNS',
      });
      const series = await createSeries();
      await call('POST', `/api/series/${series.id}/events`, org.cookie, { eventId: e1.id });
      const rows = (await call('GET', `/api/series/${series.id}`, org.cookie)).json().ranking
        .groups[0].rows as Json[];
      const dns = rows.find((r) => r.lastName === 'Beispiel');
      expect(dns).toBeDefined();
      expect(dns?.points).toBe(0);
      expect(dns?.scored).toBe(0);
      expect(dns?.cells[0].status).toBe('DNS');
      expect(rows.find((r) => r.lastName === 'Muster')?.rank).toBe(1);
    });

    it('only adds events the caller may view and keeps events when the series is deleted', async () => {
      const { call, createEvent, createSeries, org, other } = await setup();
      const own = await createEvent('Own');
      const foreign = await createEvent('Foreign', other.cookie);
      const series = await createSeries();
      expect(
        (await call('POST', `/api/series/${series.id}/events`, org.cookie, { eventId: foreign.id }))
          .status,
      ).toBe(403);
      expect(
        (await call('POST', `/api/series/${series.id}/events`, org.cookie, { eventId: own.id }))
          .status,
      ).toBe(204);
      // Adding twice is idempotent.
      expect(
        (await call('POST', `/api/series/${series.id}/events`, org.cookie, { eventId: own.id }))
          .status,
      ).toBe(204);
      const detail = await call('GET', `/api/series/${series.id}`, org.cookie);
      expect(detail.json().events).toHaveLength(1);

      const removed = await call('DELETE', `/api/series/${series.id}/events/${own.id}`, org.cookie);
      expect(removed.status).toBe(204);
      expect(
        (await call('DELETE', `/api/series/${series.id}/events/${own.id}`, org.cookie)).status,
      ).toBe(404);

      await call('POST', `/api/series/${series.id}/events`, org.cookie, { eventId: own.id });
      expect((await call('DELETE', `/api/series/${series.id}`, org.cookie)).status).toBe(204);
      expect((await call('GET', `/api/series/${series.id}`, org.cookie)).status).toBe(404);
      // The event is untouched.
      expect((await call('GET', `/api/events/${own.id}`, org.cookie)).status).toBe(200);
    });
  });
}

suite('sqlite', false);
suite('postgres', POSTGRES_URL === undefined);
