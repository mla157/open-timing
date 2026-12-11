/** Integration tests for events, age groups, registrations, start list and import/export (task 11.4). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REGISTRATION_RATE_LIMIT } from './routes/registrations.js';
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
  describe.skipIf(skip)(`events and registrations (${kind})`, () => {
    let t: TestApp | undefined;
    afterEach(async () => {
      vi.restoreAllMocks();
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
        method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
        url: string,
        cookie?: string,
        payload?: unknown,
        headers: Record<string, string> = {},
      ) => {
        const res = await tt.app.inject({
          method,
          url,
          headers: { ...(cookie !== undefined ? { cookie } : {}), ...headers },
          ...(payload !== undefined ? { payload: payload as object } : {}),
        });
        // Distinct creation times keep the registration order deterministic.
        tt.clock.advance(1);
        return { status: res.statusCode, body: res.body, json: () => res.json<Json>(), res };
      };

      const createEvent = async (overrides: Record<string, unknown> = {}, cookie = org.cookie) => {
        const res = await call('POST', '/api/events', cookie, {
          name: 'Time trial',
          date: '2024-06-15',
          location: 'Town',
          registrationDeadline: tt.clock.time + DAY,
          startInterval: 30_000,
          registrationOpen: true,
          ...overrides,
        });
        expect(res.status).toBe(201);
        return res.json().event as Json;
      };
      const person = (n: number, extra: Record<string, unknown> = {}) => ({
        firstName: `First${n}`,
        lastName: `Last${n}`,
        birthDate: '1990-01-01',
        gender: 'male',
        contact: `p${n}@example.org`,
        consent: true,
        ...extra,
      });
      const publicRegister = (eventId: string, body: unknown) =>
        call('POST', `/api/public/events/${eventId}/registrations`, undefined, body);

      return { tt, admin, org, other, keeper, call, createEvent, person, publicRegister };
    };

    describe('events (Req 2, 19.1, 19.2)', () => {
      it('creates events with the millisecond resolution by default, owned by the creator', async () => {
        const { createEvent, org, call, keeper } = await setup();
        const event = await createEvent();
        expect(event).toMatchObject({
          ownerId: org.id,
          timeResolution: 'milliseconds',
          type: 'individual_time_trial',
          registrationCount: 0,
          unassignedCount: 0,
        });
        const tenths = await createEvent({ timeResolution: 'tenths' });
        expect(tenths['timeResolution']).toBe('tenths');
        // Timekeepers cannot create events; invalid input names each field.
        const denied = await call('POST', '/api/events', keeper.cookie, {
          name: 'x',
          date: '2024-06-15',
          location: 'y',
          registrationDeadline: 1,
        });
        expect(denied.status).toBe(403);
        const bad = await call('POST', '/api/events', org.cookie, { name: '', date: 'nope' });
        expect(bad.status).toBe(400);
        expect(bad.json().fields.map((f: Json) => f.field)).toEqual(
          expect.arrayContaining(['name', 'date', 'location', 'registrationDeadline']),
        );
        expect((await call('GET', '/api/events')).status).toBe(401);
      });

      it('stores transponder reader settings and clears them with null (roadmap 5.3)', async () => {
        const { createEvent, org, call } = await setup();
        const event = await createEvent({ transponderIntervalMs: 2000, transponderCodeLength: 10 });
        expect(event).toMatchObject({ transponderIntervalMs: 2000, transponderCodeLength: 10 });
        const url = `/api/events/${event['id']}`;
        const patched = await call('PATCH', url, org.cookie, {
          transponderIntervalMs: null,
          transponderCodeLength: 24,
        });
        expect(patched.json().event.transponderIntervalMs).toBeUndefined();
        expect(patched.json().event.transponderCodeLength).toBe(24);
        const tooLong = await call('PATCH', url, org.cookie, { transponderCodeLength: 101 });
        expect(tooLong.status).toBe(400);
      });

      it('copies an event with its settings and age groups, but no registrations (clone)', async () => {
        const { createEvent, org, other, call, person, publicRegister } = await setup();
        const event = await createEvent({ name: 'Original', startInterval: 20_000 });
        const id = event['id'] as string;
        await call('POST', `/api/events/${id}/age-groups`, org.cookie, {
          name: 'Men',
          genderFilter: 'male',
          minValue: 0,
          maxValue: 99,
        });
        expect((await publicRegister(id, person(1))).status).toBe(201);

        const cloned = await call('POST', `/api/events/${id}/clone`, org.cookie, {
          name: 'Original (copy)',
        });
        expect(cloned.status).toBe(201);
        const copy = cloned.json().event;
        expect(copy.id).not.toBe(id);
        expect(copy).toMatchObject({
          name: 'Original (copy)',
          startInterval: 20_000,
          ownerId: org.id,
          // A copy starts closed and unpublished, without the registrations of the original.
          registrationOpen: false,
          resultsPublished: false,
          registrationCount: 0,
        });
        const groups = await call('GET', `/api/events/${copy.id}/age-groups`, org.cookie);
        expect(groups.json().ageGroups.map((g: Json) => g.name)).toEqual(['Men']);
        // The original keeps its registration; the copy has none.
        expect((await call('GET', `/api/events/${id}`, org.cookie)).json().event).toMatchObject({
          registrationCount: 1,
        });
        expect(
          (await call('GET', `/api/events/${copy.id}/registrations`, org.cookie)).json()
            .registrations,
        ).toHaveLength(0);
        // Only the owner (or an administrator) may copy it.
        expect((await call('POST', `/api/events/${id}/clone`, other.cookie, {})).status).toBe(403);
        expect((await call('POST', '/api/events/nope/clone', org.cookie, {})).status).toBe(404);
      });

      it('saves an event as a template and creates a new event from it (roadmap 4.6)', async () => {
        const { createEvent, org, other, call } = await setup();
        const event = await createEvent({
          name: 'Original',
          timeResolution: 'tenths',
          abbreviateNames: true,
        });
        const id = event['id'] as string;
        await call('POST', `/api/events/${id}/age-groups`, org.cookie, {
          name: 'Men',
          genderFilter: 'male',
          minValue: 0,
          maxValue: 99,
        });

        const saved = await call('POST', '/api/event-templates', org.cookie, {
          eventId: id,
          name: 'My template',
        });
        expect(saved.status).toBe(201);
        const template = saved.json().template;
        expect(template.settings).toMatchObject({
          timeResolution: 'tenths',
          abbreviateNames: true,
        });
        expect(template.ageGroups).toEqual([
          { name: 'Men', genderFilter: 'male', minValue: 0, maxValue: 99 },
        ]);

        expect(
          (await call('GET', '/api/event-templates', org.cookie))
            .json()
            .templates.map((entry: Json) => entry.name),
        ).toEqual(['My template']);
        // Templates are private to their owner.
        expect((await call('GET', '/api/event-templates', other.cookie)).json().templates).toEqual(
          [],
        );
        expect(
          (await call('POST', '/api/event-templates', other.cookie, { eventId: id, name: 'x' }))
            .status,
        ).toBe(403);

        const created = await call('POST', '/api/events', org.cookie, {
          name: 'From template',
          date: '2024-06-15',
          location: 'Town',
          registrationDeadline: 1,
          templateId: template.id,
        });
        expect(created.status).toBe(201);
        const newEvent = created.json().event;
        // Settings the form does not send come from the template; the age groups are copied.
        expect(newEvent['abbreviateNames']).toBe(true);
        const groups = await call('GET', `/api/events/${newEvent.id}/age-groups`, org.cookie);
        expect(groups.json().ageGroups.map((g: Json) => g.name)).toEqual(['Men']);

        // Another organizer can neither use nor delete the template.
        expect(
          (
            await call('POST', '/api/events', other.cookie, {
              name: 'x',
              date: '2024-06-15',
              location: 'y',
              registrationDeadline: 1,
              templateId: template.id,
            })
          ).status,
        ).toBe(404);
        expect(
          (await call('DELETE', `/api/event-templates/${template.id}`, other.cookie)).status,
        ).toBe(404);
        expect(
          (await call('DELETE', `/api/event-templates/${template.id}`, org.cookie)).status,
        ).toBe(204);
        expect((await call('GET', '/api/event-templates', org.cookie)).json().templates).toEqual(
          [],
        );
      });

      it('lets organizers manage only their own events; administrators all (Req 2.2)', async () => {
        const { createEvent, org, other, admin, call } = await setup();
        const event = await createEvent();
        const url = `/api/events/${event['id']}`;
        for (const [method, payload] of [
          ['GET', undefined],
          ['PATCH', { name: 'Hijacked' }],
          ['DELETE', undefined],
        ] as const) {
          expect((await call(method, url, other.cookie, payload)).status).toBe(403);
        }
        expect((await call('GET', '/api/events', other.cookie)).json().events).toEqual([]);
        expect((await call('GET', '/api/events', org.cookie)).json().events).toHaveLength(1);
        expect((await call('GET', '/api/events', admin)).json().events).toHaveLength(1);
        const patched = await call('PATCH', url, admin, { name: 'Renamed', participantLimit: 5 });
        expect(patched.json().event).toMatchObject({ name: 'Renamed', participantLimit: 5 });
        const cleared = await call('PATCH', url, org.cookie, { participantLimit: null });
        expect(cleared.json().event.participantLimit).toBeUndefined();
        expect((await call('GET', `${url}/grants`, other.cookie)).status).toBe(403);
        expect((await call('GET', '/api/events/missing', org.cookie)).status).toBe(404);
      });

      it('gives granted timekeepers read access only', async () => {
        const { createEvent, org, other, keeper, call } = await setup();
        const event = await createEvent();
        const url = `/api/events/${event['id']}`;
        expect((await call('GET', url, keeper.cookie)).status).toBe(403);
        // Another organizer may not grant or revoke access on an event they do not own.
        expect((await call('PUT', `${url}/grants/${keeper.id}`, other.cookie)).status).toBe(403);
        expect((await call('DELETE', `${url}/grants/${keeper.id}`, other.cookie)).status).toBe(403);
        expect((await call('PUT', `${url}/grants/${keeper.id}`, org.cookie)).status).toBe(204);
        expect((await call('GET', url, keeper.cookie)).status).toBe(200);
        expect((await call('GET', '/api/events', keeper.cookie)).json().events).toHaveLength(1);
        expect((await call('PATCH', url, keeper.cookie, { name: 'x' })).status).toBe(403);
        expect((await call('GET', `${url}/registrations`, keeper.cookie)).status).toBe(403);
      });

      it('opens and closes registration with immediate effect on the public form (Req 2.3)', async () => {
        const { createEvent, org, call, person, publicRegister } = await setup();
        const event = await createEvent();
        const id = event['id'] as string;
        expect((await call('GET', `/api/public/events/${id}`)).json().event.registration).toEqual({
          open: true,
        });
        expect(
          (await call('POST', `/api/events/${id}/registration/close`, org.cookie)).status,
        ).toBe(200);
        const closed = await call('GET', `/api/public/events/${id}`);
        expect(closed.json().event.registration).toEqual({ open: false, reason: 'closed' });
        expect(closed.json().event.accessPasswordHash).toBeUndefined();
        const refused = await publicRegister(id, person(1));
        expect(refused.status).toBe(409);
        expect(refused.json()).toMatchObject({ error: 'registration_closed', reason: 'closed' });
        await call('POST', `/api/events/${id}/registration/open`, org.cookie);
        expect((await publicRegister(id, person(1))).status).toBe(201);
      });

      it('requires confirmation to delete an event that has registrations (Req 2.4)', async () => {
        const { createEvent, org, call, person, publicRegister, tt } = await setup();
        const empty = await createEvent();
        expect((await call('DELETE', `/api/events/${empty['id']}`, org.cookie)).status).toBe(204);
        const event = await createEvent();
        const url = `/api/events/${event['id']}`;
        await publicRegister(event['id'] as string, person(1));
        const ask = await call('DELETE', url, org.cookie);
        expect(ask.status).toBe(409);
        expect(ask.json()).toMatchObject({
          error: 'confirmation_required',
          registrationCount: 1,
          timeRecordCount: 0,
        });
        expect((await call('GET', url, org.cookie)).status).toBe(200);
        expect((await call('DELETE', `${url}?confirm=true`, org.cookie)).status).toBe(204);
        expect((await call('GET', url, org.cookie)).status).toBe(404);
        const rows = await tt.db.all('SELECT id FROM registrations');
        expect(rows).toHaveLength(0);
      });
    });

    describe('age groups (Req 3)', () => {
      it('validates the range and warns about overlaps before saving (Req 3.2, 3.3)', async () => {
        const { createEvent, org, call } = await setup();
        const event = await createEvent();
        const url = `/api/events/${event['id']}/age-groups`;
        const group = { name: 'M 20-29', genderFilter: 'male', minValue: 20, maxValue: 29 };
        const inverted = await call('POST', url, org.cookie, { ...group, minValue: 30 });
        expect(inverted.status).toBe(400);
        expect(inverted.json().fields[0].field).toBe('minValue');
        const first = await call('POST', url, org.cookie, group);
        expect(first.status).toBe(201);
        // Different gender filter: no overlap.
        expect(
          (await call('POST', url, org.cookie, { ...group, name: 'W', genderFilter: 'female' }))
            .status,
        ).toBe(201);
        const overlap = { ...group, name: 'M 25-35', minValue: 25, maxValue: 35 };
        const warned = await call('POST', url, org.cookie, overlap);
        expect(warned.status).toBe(409);
        expect(warned.json()).toMatchObject({ error: 'age_group_overlap' });
        expect(warned.json().overlaps[0].name).toBe('M 20-29');
        expect(
          (await call('POST', url, org.cookie, { ...overlap, confirmOverlap: true })).status,
        ).toBe(201);
        expect((await call('GET', url, org.cookie)).json().ageGroups).toHaveLength(3);
      });

      it('reassigns registrations when age groups or the age basis change (Req 3.4, 3.6)', async () => {
        const { createEvent, org, call, person, publicRegister } = await setup();
        const event = await createEvent();
        const id = event['id'] as string;
        const groups = `/api/events/${id}/age-groups`;
        // Born 1990-12-31: 33 on the event date 2024-06-15, 34 by event year.
        const reg = await publicRegister(id, person(1, { birthDate: '1990-12-31' }));
        expect(reg.json()).toMatchObject({ assignmentStatus: 'unassigned' });
        expect(
          (await call('GET', `/api/events/${id}`, org.cookie)).json().event.unassignedCount,
        ).toBe(1);

        const g34 = await call('POST', groups, org.cookie, {
          name: '34',
          genderFilter: 'any',
          minValue: 34,
          maxValue: 34,
        });
        expect(g34.json().reassigned).toBe(0);
        const list = `/api/events/${id}/registrations`;
        expect((await call('GET', list, org.cookie)).json().registrations[0]).toMatchObject({
          assignmentStatus: 'unassigned',
        });
        await call('PATCH', `/api/events/${id}`, org.cookie, { ageBasis: 'event_year' });
        expect((await call('GET', list, org.cookie)).json().registrations[0]).toMatchObject({
          assignmentStatus: 'assigned',
          ageGroupId: g34.json().ageGroup.id,
        });
        expect(
          (await call('GET', `/api/events/${id}`, org.cookie)).json().event.unassignedCount,
        ).toBe(0);

        // Editing and deleting the group moves the registration again.
        const gid = g34.json().ageGroup.id as string;
        await call('PATCH', `${groups}/${gid}`, org.cookie, { minValue: 40, maxValue: 49 });
        expect((await call('GET', list, org.cookie)).json().registrations[0].assignmentStatus).toBe(
          'unassigned',
        );
        await call('PATCH', `${groups}/${gid}`, org.cookie, { minValue: 30, maxValue: 39 });
        expect((await call('GET', list, org.cookie)).json().registrations[0].assignmentStatus).toBe(
          'assigned',
        );
        const removed = await call('DELETE', `${groups}/${gid}`, org.cookie);
        expect(removed.json().reassigned).toBe(1);
        expect((await call('GET', list, org.cookie)).json().registrations[0].assignmentStatus).toBe(
          'unassigned',
        );
      });

      it('creates the age groups of a template, which can then be edited (Req 3.5)', async () => {
        const { createEvent, org, call } = await setup();
        const event = await createEvent();
        const templates = await call('GET', '/api/age-group-templates', org.cookie);
        const template = templates.json().templates[0];
        const res = await call(
          'POST',
          `/api/events/${event['id']}/age-groups/from-template`,
          org.cookie,
          {
            templateId: template.id,
          },
        );
        expect(res.status).toBe(201);
        expect(res.json().ageGroups).toHaveLength(template.ageGroups.length);
        expect(res.json().overlaps).toEqual([]);
        const first = res.json().ageGroups[0];
        const edited = await call(
          'PATCH',
          `/api/events/${event['id']}/age-groups/${first.id}`,
          org.cookie,
          { name: 'Edited' },
        );
        expect(edited.json().ageGroup.name).toBe('Edited');
        expect(
          (
            await call('POST', `/api/events/${event['id']}/age-groups/from-template`, org.cookie, {
              templateId: 'nope',
            })
          ).status,
        ).toBe(404);
      });
    });

    describe('self-registration (Req 1)', () => {
      it('registers without login, assigns the age group and rejects duplicates (Req 1.1-1.4, 1.7)', async () => {
        const { createEvent, org, call, person, publicRegister } = await setup();
        const event = await createEvent();
        const id = event['id'] as string;
        await call('POST', `/api/events/${id}/age-groups`, org.cookie, {
          name: 'Men 30-39',
          genderFilter: 'male',
          minValue: 30,
          maxValue: 39,
        });
        const ok = await publicRegister(id, person(1));
        expect(ok.status).toBe(201);
        expect(ok.json()).toMatchObject({
          assignmentStatus: 'assigned',
          ageGroupName: 'Men 30-39',
        });
        const stored = (await call('GET', `/api/events/${id}/registrations`, org.cookie)).json()
          .registrations[0];
        expect(stored.consentAt).toBeGreaterThan(1_700_000_000_000);

        const dup = await publicRegister(id, {
          ...person(1),
          firstName: ' FIRST1 ',
          contact: 'x@y.de',
        });
        expect(dup.status).toBe(409);
        expect(dup.json().error).toBe('duplicate_registration');
      });

      it('names every invalid field and requires consent (Req 1.3, 12.3)', async () => {
        const { createEvent, person, publicRegister } = await setup();
        const id = (await createEvent())['id'] as string;
        const bad = await publicRegister(id, {
          firstName: '',
          lastName: '  ',
          birthDate: '1990-02-30',
          gender: 'x',
          consent: false,
        });
        expect(bad.status).toBe(400);
        expect(bad.json().fields.map((f: Json) => f.field)).toEqual(
          expect.arrayContaining([
            'firstName',
            'lastName',
            'birthDate',
            'gender',
            'contact',
            'consent',
          ]),
        );
        const { consent: _consent, ...withoutConsent } = person(1);
        void _consent;
        const missing = await publicRegister(id, withoutConsent);
        expect(missing.status).toBe(400);
        expect(missing.json().fields.map((f: Json) => f.field)).toContain('consent');
        expect((await publicRegister('unknown', person(1))).status).toBe(404);
      });

      it('closes registration after the deadline and at the participant limit (Req 1.6)', async () => {
        const { createEvent, tt, person, publicRegister, call } = await setup();
        const limited = (await createEvent({ participantLimit: 2 }))['id'] as string;
        expect((await publicRegister(limited, person(1))).status).toBe(201);
        expect((await publicRegister(limited, person(2))).status).toBe(201);
        const full = await publicRegister(limited, person(3));
        expect(full.status).toBe(409);
        expect(full.json().reason).toBe('limit_reached');
        expect(
          (await call('GET', `/api/public/events/${limited}`)).json().event.registration,
        ).toEqual({ open: false, reason: 'limit_reached' });

        const timed = (await createEvent())['id'] as string;
        tt.clock.advance(2 * DAY);
        const late = await publicRegister(timed, person(1));
        expect(late.status).toBe(409);
        expect(late.json().reason).toBe('deadline_passed');
      });

      it('creates unassigned registrations and counts them for the organizer (Req 1.5)', async () => {
        const { createEvent, org, call, person, publicRegister } = await setup();
        const id = (await createEvent())['id'] as string;
        const res = await publicRegister(id, person(1));
        expect(res.status).toBe(201);
        expect(res.json().assignmentStatus).toBe('unassigned');
        expect((await call('GET', `/api/events/${id}`, org.cookie)).json().event).toMatchObject({
          registrationCount: 1,
          unassignedCount: 1,
        });
        const filtered = await call(
          'GET',
          `/api/events/${id}/registrations?assignmentStatus=unassigned`,
          org.cookie,
        );
        expect(filtered.json().total).toBe(1);
      });

      it('sends a confirmation email only when enabled, and keeps the registration when sending fails (Req 1.8-1.10)', async () => {
        const { createEvent, tt, org, call, person, publicRegister } = await setup();
        const off = (await createEvent())['id'] as string;
        await publicRegister(off, person(1));
        expect(tt.mailer.sent).toHaveLength(0);

        const on = (await createEvent({ emailConfirmationEnabled: true }))['id'] as string;
        expect((await publicRegister(on, person(1))).status).toBe(201);
        expect(tt.mailer.sent).toHaveLength(1);
        expect(tt.mailer.sent[0]?.to).toBe('p1@example.org');
        // A phone number cannot receive mail: nothing is sent.
        await publicRegister(on, person(2, { contact: '+49 170 1234567' }));
        expect(tt.mailer.sent).toHaveLength(1);

        const logged = vi.spyOn(tt.app.log, 'error');
        tt.mailer.failWith = new Error('SMTP down');
        const failed = await publicRegister(on, person(3));
        expect(failed.status).toBe(201);
        const id = failed.json().registrationId as string;
        const list = (await call('GET', `/api/events/${on}/registrations`, org.cookie)).json();
        expect(list.total).toBe(3);
        expect(logged).toHaveBeenCalledWith(
          expect.objectContaining({ registrationId: id, reason: 'SMTP down' }),
          expect.any(String),
        );
      });

      it('rate limits submissions per client address (Req 12.2)', async () => {
        const { createEvent, tt, publicRegister } = await setup();
        const id = (await createEvent())['id'] as string;
        for (let i = 0; i < REGISTRATION_RATE_LIMIT; i++) {
          // Invalid submissions count too.
          expect((await publicRegister(id, { firstName: '' })).status).toBe(400);
        }
        const limited = await publicRegister(id, { firstName: '' });
        expect(limited.status).toBe(429);
        expect(limited.res.headers['retry-after']).toBeDefined();
        tt.clock.advance(11 * 60 * 1000);
        expect((await publicRegister(id, { firstName: '' })).status).toBe(400);
      });
    });

    describe('registration management (Req 4.1-4.3, 17.9, 17.10)', () => {
      it('validates like the public form, assigns transponders and rejects duplicates and conflicts', async () => {
        const { createEvent, org, other, call, person } = await setup();
        const id = (await createEvent())['id'] as string;
        const url = `/api/events/${id}/registrations`;
        expect((await call('POST', url, other.cookie, person(1))).status).toBe(403);
        const invalid = await call('POST', url, org.cookie, { ...person(1), birthDate: 'x' });
        expect(invalid.status).toBe(400);
        const a = await call('POST', url, org.cookie, person(1, { transponderCode: 'CHIP-1' }));
        expect(a.status).toBe(201);
        expect(a.json().registration.transponderCode).toBe('CHIP-1');
        expect((await call('POST', url, org.cookie, person(1))).json().error).toBe(
          'duplicate_registration',
        );
        const clash = await call('POST', url, org.cookie, person(2, { transponderCode: 'CHIP-1' }));
        expect(clash.status).toBe(409);
        expect(clash.json().error).toBe('transponder_in_use');
        // The error names the registration that holds the code (Req 17.10).
        expect(clash.json().registrationId).toBe(a.json().registration.id);
        expect(clash.json().message).toContain('First1 Last1');
        expect(clash.json().fields[0].field).toBe('transponderCode');

        // A late entry gets a start number and start time right away (roadmap 2.5).
        const late = await call(
          'POST',
          url,
          org.cookie,
          person(3, {
            startNumber: 5,
            startTime: 1_700_000_000_000,
          }),
        );
        expect(late.status).toBe(201);
        expect(late.json().registration).toMatchObject({
          startNumber: 5,
          startTime: 1_700_000_000_000,
        });
        const takenNumber = await call('POST', url, org.cookie, person(4, { startNumber: 5 }));
        expect(takenNumber.status).toBe(409);
        expect(takenNumber.json().error).toBe('start_number_in_use');

        const b = (await call('POST', url, org.cookie, person(2))).json().registration;
        const assign = await call('PATCH', `${url}/${b.id}`, org.cookie, {
          transponderCode: 'CHIP-1',
        });
        expect(assign.status).toBe(409);
        const ok = await call('PATCH', `${url}/${b.id}`, org.cookie, { transponderCode: 'CHIP-2' });
        expect(ok.json().registration.transponderCode).toBe('CHIP-2');
        const cleared = await call('PATCH', `${url}/${b.id}`, org.cookie, {
          transponderCode: null,
        });
        expect(cleared.json().registration.transponderCode).toBeUndefined();
        const sameIdentity = await call('PATCH', `${url}/${b.id}`, org.cookie, {
          firstName: 'First1',
          lastName: 'Last1',
          birthDate: '1990-01-01',
        });
        expect(sameIdentity.json().error).toBe('duplicate_registration');
      });

      it('searches, sorts and edits; editing the birth date re-evaluates the age group (Req 4.1, 4.2)', async () => {
        const { createEvent, org, call, person } = await setup();
        const id = (await createEvent())['id'] as string;
        const url = `/api/events/${id}/registrations`;
        await call('POST', `/api/events/${id}/age-groups`, org.cookie, {
          name: 'U20',
          genderFilter: 'any',
          minValue: 0,
          maxValue: 19,
        });
        const ids: string[] = [];
        for (const [n, last] of [
          [1, 'Meier'],
          [2, 'Albrecht'],
          [3, 'Zimmer'],
        ] as const) {
          const res = await call('POST', url, org.cookie, person(n, { lastName: last }));
          ids.push(res.json().registration.id);
        }
        const names = async (query: string) =>
          (await call('GET', `${url}${query}`, org.cookie))
            .json()
            .registrations.map((r: Json) => r.lastName);
        expect(await names('?sortBy=lastName')).toEqual(['Albrecht', 'Meier', 'Zimmer']);
        expect(await names('?sortBy=lastName&order=desc')).toEqual(['Zimmer', 'Meier', 'Albrecht']);
        expect(await names('?q=zimm')).toEqual(['Zimmer']);
        expect(await names('?q=p2@')).toEqual(['Albrecht']);

        const young = await call('PATCH', `${url}/${ids[0]}`, org.cookie, {
          birthDate: '2010-05-05',
        });
        expect(young.json().registration.assignmentStatus).toBe('assigned');
        expect((await call('PATCH', `${url}/${ids[0]}`, org.cookie, {})).status).toBe(400);
        expect((await call('GET', `${url}/nope`, org.cookie)).status).toBe(404);
      });

      it('deletes a registration and its time records only after confirmation (Req 4.3)', async () => {
        const { createEvent, org, call, person, tt } = await setup();
        const id = (await createEvent())['id'] as string;
        const url = `/api/events/${id}/registrations`;
        const reg = (await call('POST', url, org.cookie, person(1))).json().registration;
        await tt.db.run(
          `INSERT INTO time_records (id, event_id, registration_id, record_identifier, type, server_received_at, effective_time_ms, source, uncorrected, flagged_for_review, deleted)
           VALUES ('tr1', ?, ?, 'rid-1', 'finish', 1, 1, 'online', 0, 0, 0)`,
          [id, reg.id],
        );
        const ask = await call('DELETE', `${url}/${reg.id}`, org.cookie);
        expect(ask.status).toBe(409);
        expect(ask.json()).toMatchObject({ error: 'confirmation_required', timeRecordCount: 1 });
        expect((await call('DELETE', `${url}/${reg.id}?confirm=true`, org.cookie)).status).toBe(
          204,
        );
        expect(await tt.db.all('SELECT id FROM time_records')).toHaveLength(0);
        expect((await call('GET', `${url}/${reg.id}`, org.cookie)).status).toBe(404);
        const entries = (await call('GET', '/api/audit-log', await setupAdminCookie(tt))).json()
          .entries;
        expect(entries.some((e: Json) => e.action === 'registration.delete')).toBe(true);
        expect(JSON.stringify(entries)).not.toContain('First1');
      });
    });

    describe('start list (Req 2.6, 4.4, 4.8, 4.9)', () => {
      it('assigns unique numbers and interval-spaced times, and keeps them on regeneration', async () => {
        const { createEvent, org, call, person } = await setup();
        const id = (await createEvent({ startInterval: 60_000 }))['id'] as string;
        const url = `/api/events/${id}/start-list`;
        for (const n of [1, 2, 3]) {
          await call('POST', `/api/events/${id}/registrations`, org.cookie, person(n));
        }
        expect(
          (await call('POST', url, org.cookie, { order: 'registration_time' })).json().error,
        ).toBe('first_start_time_required');
        const first = await call('POST', url, org.cookie, {
          order: 'registration_time',
          firstStartTime: 1_000_000,
        });
        expect(first.status).toBe(200);
        const list = first.json().startList as Json[];
        expect(list.map((e) => e.startNumber)).toEqual([1, 2, 3]);
        expect(list.map((e) => e.startTime)).toEqual([1_000_000, 1_060_000, 1_120_000]);
        expect(list.map((e) => e.lastName)).toEqual(['Last1', 'Last2', 'Last3']);

        // Late entries get the next numbers; earlier assignments do not change.
        await call('POST', `/api/events/${id}/registrations`, org.cookie, person(4));
        await call('POST', `/api/events/${id}/registrations`, org.cookie, person(5));
        const again = await call('POST', url, org.cookie, { order: 'random' });
        expect(again.json().assigned).toBe(2);
        const next = again.json().startList as Json[];
        expect(next.slice(0, 3)).toEqual(list);
        expect(next.map((e) => e.startNumber)).toEqual([1, 2, 3, 4, 5]);
        expect(next.map((e) => e.startTime)).toEqual([
          1_000_000, 1_060_000, 1_120_000, 1_180_000, 1_240_000,
        ]);
        expect((await call('GET', url, org.cookie)).json().startList).toEqual(next);
        const none = await call('POST', url, org.cookie, { order: 'random' });
        expect(none.json().assigned).toBe(0);
      });

      it('supports manual order and requires an interval', async () => {
        const { createEvent, org, other, call, person } = await setup();
        const noInterval = (await createEvent({ startInterval: undefined }))['id'] as string;
        const bad = await call('POST', `/api/events/${noInterval}/start-list`, org.cookie, {
          order: 'random',
          firstStartTime: 0,
        });
        expect(bad.json().error).toBe('start_interval_required');

        const id = (await createEvent())['id'] as string;
        const regs: string[] = [];
        for (const n of [1, 2, 3]) {
          regs.push(
            (await call('POST', `/api/events/${id}/registrations`, org.cookie, person(n))).json()
              .registration.id,
          );
        }
        const url = `/api/events/${id}/start-list`;
        expect((await call('POST', url, other.cookie, { order: 'random' })).status).toBe(403);
        const res = await call('POST', url, org.cookie, {
          order: 'manual',
          firstStartTime: 0,
          manualOrder: [regs[2], regs[0], regs[1]],
        });
        expect(res.json().startList.map((e: Json) => e.lastName)).toEqual([
          'Last3',
          'Last1',
          'Last2',
        ]);
      });

      it('serves the public start list with abbreviated names and the access password', async () => {
        const { createEvent, org, call, person } = await setup();
        const id = (await createEvent({ abbreviateNames: true }))['id'] as string;
        for (const n of [1, 2]) {
          await call('POST', `/api/events/${id}/registrations`, org.cookie, person(n));
        }
        const url = `/api/public/events/${id}/start-list`;

        // Without start numbers the list is empty, but the event data is already there.
        let res = await call('GET', url);
        expect(res.status).toBe(200);
        expect(res.json().entries).toEqual([]);
        expect(res.json().event).toMatchObject({ id, name: 'Time trial' });

        await call('POST', `/api/events/${id}/start-list`, org.cookie, {
          order: 'registration_time',
          firstStartTime: 1_000_000,
        });
        res = await call('GET', url);
        expect(res.status).toBe(200);
        const entries = res.json().entries as Json[];
        expect(entries.map((e) => e.startNumber)).toEqual([1, 2]);
        expect(entries.map((e) => e.name)).toEqual(['First1 L.', 'First2 L.']);
        expect(entries.map((e) => e.startTime)).toEqual([1_000_000, 1_030_000]);
        // Contact data and full names never leave the server.
        expect(res.body).not.toContain('p1@example.org');
        expect(res.body).not.toContain('Last1');

        await call('PUT', `/api/events/${id}/access-password`, org.cookie, {
          password: 'secret-pw',
        });
        expect((await call('GET', url)).status).toBe(401);
        const entered = await call('POST', `/api/public/events/${id}/access`, undefined, {
          password: 'secret-pw',
        });
        expect(entered.status).toBe(204);
        const cookie = cookieFrom(entered.res.headers['set-cookie']);
        expect((await call('GET', url, cookie)).status).toBe(200);
        expect((await call('GET', '/api/public/events/nope/start-list')).status).toBe(404);
      });
    });

    describe('CSV and JSON (Req 4.5, 4.6, 15)', () => {
      const csv = (lines: string[]) => lines.join('\r\n') + '\r\n';
      const csvHeaders = { 'content-type': 'text/csv' };

      it('imports valid rows and reports each rejected row with its reason (Req 4.5)', async () => {
        const { createEvent, org, call } = await setup();
        const id = (await createEvent())['id'] as string;
        const url = `/api/events/${id}/registrations/import`;
        const body = csv([
          'first_name,last_name,birth_date,gender,contact,start_number,transponder_code',
          'Anna,One,1990-01-01,female,anna@example.org,1,T1',
          'Bad,Date,1990-13-01,female,bad@example.org,,',
          'Anna,One,1990-01-01,female,again@example.org,,',
          'Ben,Two,1985-05-05,male,ben@example.org,1,',
          'Cem,Three,1980-03-03,male,cem@example.org,,T1',
          'Dora,Four,2000-04-04,female,dora@example.org,,T4',
        ]);
        const res = await call('POST', url, org.cookie, body, csvHeaders);
        expect(res.status).toBe(200);
        const report = res.json();
        expect(report).toMatchObject({ total: 6, imported: 2 });
        expect(
          report.rejected.map((r: Json) => [r.row, r.column ?? r.message.slice(0, 9)]),
        ).toEqual([
          [2, 'birth_date'],
          [3, 'A registr'],
          [4, 'The start'],
          [5, 'The trans'],
        ]);
        const stored = (await call('GET', `/api/events/${id}/registrations`, org.cookie)).json();
        expect(stored.registrations.map((r: Json) => r.firstName)).toEqual(['Anna', 'Dora']);
        expect(stored.registrations[0]).toMatchObject({ startNumber: 1, transponderCode: 'T1' });

        // File-level problems reject the whole file.
        const unknown = await call(
          'POST',
          url,
          org.cookie,
          csv(['first_name,nope', 'a,b']),
          csvHeaders,
        );
        expect(unknown.status).toBe(400);
        expect(unknown.json().error).toBe('invalid_csv');
        const badBytes = await t!.app.inject({
          method: 'POST',
          url,
          headers: { cookie: org.cookie, 'content-type': 'text/csv' },
          payload: Buffer.from([0xff, 0xfe, 0x41]),
        });
        expect(badBytes.statusCode).toBe(400);
        expect(badBytes.json<Json>().message).toMatch(/UTF-8/);
        expect((await call('POST', url, org.cookie, { a: 1 })).status).toBe(400);
      });

      it('previews an import without writing anything (roadmap 1.7)', async () => {
        const { createEvent, org, call } = await setup();
        const id = (await createEvent())['id'] as string;
        const url = `/api/events/${id}/registrations/import?dryRun=true`;
        const body = csv([
          'first_name,last_name,birth_date,gender,contact,start_number',
          'Anna,One,1990-01-01,female,anna@example.org,1',
          'Ben,Two,1990-13-01,male,ben@example.org,',
          // A duplicate within the file is only found because the preview counts the rows.
          'Anna,One,1990-01-01,female,again@example.org,2',
        ]);
        const res = await call('POST', url, org.cookie, body, csvHeaders);
        expect(res.status).toBe(200);
        expect(res.json()).toMatchObject({ total: 3, imported: 1 });
        expect(
          res.json().rejected.map((r: Json) => [r.row, r.column ?? r.message.slice(0, 9)]),
        ).toEqual([
          [2, 'birth_date'],
          [3, 'A registr'],
        ]);

        // Nothing was created, and the real import behaves the same.
        const stored = (await call('GET', `/api/events/${id}/registrations`, org.cookie)).json();
        expect(stored.registrations).toHaveLength(0);
        const real = await call(
          'POST',
          `/api/events/${id}/registrations/import`,
          org.cookie,
          body,
          csvHeaders,
        );
        expect(real.json()).toMatchObject({ total: 3, imported: 1 });
        const after = (await call('GET', `/api/events/${id}/registrations`, org.cookie)).json();
        expect(after.registrations.map((r: Json) => r.firstName)).toEqual(['Anna']);
      });

      it('imports a club export through a column mapping (roadmap 5.2)', async () => {
        const { createEvent, org, call } = await setup();
        const id = (await createEvent())['id'] as string;
        const mapping = {
          first_name: 'Vorname',
          last_name: 'Nachname',
          birth_date: 'Geburtsdatum',
          gender: 'Geschlecht',
          contact: 'E-Mail',
          start_number: 'Startnummer',
        };
        const query = `mapping=${encodeURIComponent(JSON.stringify(mapping))}`;
        const body = csv([
          'Startnummer,Vorname,Nachname,Geburtsdatum,Geschlecht,E-Mail,Verein',
          '5,Anna,One,1990-01-01,female,anna@example.org,Club',
        ]);
        const res = await call(
          'POST',
          `/api/events/${id}/registrations/import?${query}`,
          org.cookie,
          body,
          csvHeaders,
        );
        expect(res.status).toBe(200);
        expect(res.json()).toMatchObject({ total: 1, imported: 1, rejected: [] });
        const stored = (await call('GET', `/api/events/${id}/registrations`, org.cookie)).json();
        expect(stored.registrations[0]).toMatchObject({ firstName: 'Anna', startNumber: 5 });

        const notJson = await call(
          'POST',
          `/api/events/${id}/registrations/import?mapping=nope`,
          org.cookie,
          body,
          csvHeaders,
        );
        expect(notJson.status).toBe(400);
        expect(notJson.json().error).toBe('invalid_mapping');
      });

      it('exports registrations as CSV that imports again (Req 4.6, 15.2)', async () => {
        const { createEvent, org, call, person } = await setup();
        const source = (await createEvent())['id'] as string;
        await call('POST', `/api/events/${source}/registrations`, org.cookie, {
          ...person(1, { lastName: 'Müller, "Jr."' }),
          transponderCode: 'CHIP-9',
        });
        await call('POST', `/api/events/${source}/registrations`, org.cookie, person(2));
        const exported = await call(
          'GET',
          `/api/events/${source}/registrations/export`,
          org.cookie,
        );
        expect(exported.status).toBe(200);
        expect(exported.res.headers['content-type']).toMatch(/^text\/csv/);
        expect(exported.res.headers['content-disposition']).toMatch(/attachment/);
        expect(exported.body.split('\r\n')[0]).toBe(
          'first_name,last_name,birth_date,gender,contact,start_number,start_time,transponder_code,participation_status',
        );

        const target = (await createEvent())['id'] as string;
        const imported = await call(
          'POST',
          `/api/events/${target}/registrations/import`,
          org.cookie,
          exported.body,
          csvHeaders,
        );
        expect(imported.json()).toMatchObject({ total: 2, imported: 2, rejected: [] });
        const back = (await call('GET', `/api/events/${target}/registrations`, org.cookie)).json();
        expect(back.registrations[0]).toMatchObject({
          lastName: 'Müller, "Jr."',
          transponderCode: 'CHIP-9',
        });
      });

      it('exports and imports an event as JSON (Req 15.5, 15.6)', async () => {
        const { createEvent, org, other, call, person, publicRegister, tt } = await setup();
        const source = await createEvent({ timeResolution: 'hundredths' });
        const id = source['id'] as string;
        await call('POST', `/api/events/${id}/age-groups`, org.cookie, {
          name: 'Open',
          genderFilter: 'any',
          minValue: 0,
          maxValue: 120,
        });
        await publicRegister(id, person(1));
        await call(
          'POST',
          `/api/events/${id}/registrations`,
          org.cookie,
          person(2, { transponderCode: 'C2' }),
        );
        await call('POST', `/api/events/${id}/start-list`, org.cookie, {
          order: 'registration_time',
          firstStartTime: 5000,
        });
        const regs = (await call('GET', `/api/events/${id}/registrations`, org.cookie)).json()
          .registrations as Json[];
        await tt.db.run(
          `INSERT INTO time_records (id, event_id, registration_id, record_identifier, type, server_received_at, effective_time_ms, source, uncorrected, flagged_for_review, deleted)
           VALUES ('tr1', ?, ?, 'rid-1', 'finish', 1, 99000, 'online', 0, 0, 0)`,
          [id, regs[0]?.['id']],
        );
        await tt.db.run('UPDATE events SET access_password_hash = ? WHERE id = ?', [
          'secret-hash',
          id,
        ]);

        expect((await call('GET', `/api/events/${id}/export`, other.cookie)).status).toBe(403);
        const exported = await call('GET', `/api/events/${id}/export`, org.cookie);
        expect(exported.status).toBe(200);
        expect(exported.body).not.toContain('secret-hash');
        const doc = JSON.parse(exported.body) as Json;
        expect(doc['formatVersion']).toBe(1);
        expect(doc['registrations']).toHaveLength(2);
        expect(doc['timeRecords']).toHaveLength(1);

        const imported = await call('POST', '/api/events/import', other.cookie, doc);
        expect(imported.status).toBe(201);
        const copy = imported.json();
        expect(copy.imported).toEqual({ ageGroups: 1, registrations: 2, timeRecords: 1 });
        const newId = copy.event.id as string;
        expect(newId).not.toBe(id);
        expect(copy.event).toMatchObject({
          name: 'Time trial',
          timeResolution: 'hundredths',
          registrationCount: 2,
          ownerId: (await call('GET', '/api/auth/me', other.cookie)).json().user.id,
        });
        const copied = (
          await call('GET', `/api/events/${newId}/registrations`, other.cookie)
        ).json().registrations as Json[];
        expect(
          copied.map((r) => [r.lastName, r.startNumber, r.startTime, r.transponderCode]),
        ).toEqual([
          ['Last1', 1, 5000, undefined],
          ['Last2', 2, 35000, 'C2'],
        ]);
        expect(copied[0]?.['ageGroupId']).toBeDefined();
        expect(copied[0]?.['ageGroupId']).not.toBe(regs[0]?.['ageGroupId']);
        // Round trip: exporting the copy gives the same data apart from identifiers.
        const again = JSON.parse(
          (await call('GET', `/api/events/${newId}/export`, other.cookie)).body,
        ) as Json;
        const strip = (d: Json) =>
          JSON.stringify(d, (k, v) =>
            [
              'id',
              'eventId',
              'ownerId',
              'ageGroupId',
              'registrationId',
              'serverReceivedAt',
            ].includes(k)
              ? undefined
              : v,
          );
        expect(strip(again)).toBe(strip(doc));
        // The original is untouched and may be imported again.
        expect((await call('POST', '/api/events/import', org.cookie, doc)).status).toBe(201);
      });

      it('does not trust the audit attribution inside an imported event file', async () => {
        const { createEvent, org, other, call, person, tt } = await setup();
        const source = await createEvent();
        const id = source['id'] as string;
        await call('POST', `/api/events/${id}/registrations`, org.cookie, person(1));
        await call('POST', `/api/events/${id}/start-list`, org.cookie, {
          order: 'registration_time',
          firstStartTime: 5000,
        });
        const regs = (await call('GET', `/api/events/${id}/registrations`, org.cookie)).json()
          .registrations as Json[];
        await tt.db.run(
          `INSERT INTO time_records (id, event_id, registration_id, record_identifier, type, server_received_at, effective_time_ms, source, uncorrected, flagged_for_review, deleted)
           VALUES ('tr1', ?, ?, 'rid-1', 'finish', 1, 99000, 'online', 0, 0, 0)`,
          [id, regs[0]?.['id']],
        );
        // A correction creates a genuine audit entry to tamper with below.
        await call('PATCH', `/api/events/${id}/time-records/tr1`, org.cookie, {
          flaggedForReview: true,
        });
        const doc = JSON.parse(
          (await call('GET', `/api/events/${id}/export`, org.cookie)).body,
        ) as Json;
        const trail = doc['timeRecords'][0]['auditTrail'] as Json[];
        expect(trail).toHaveLength(1);
        trail[0]!['userId'] = 'forged-admin-id';
        trail[0]!['changedAt'] = 946684800000;

        const imported = await call('POST', '/api/events/import', other.cookie, doc);
        expect(imported.status).toBe(201);
        const otherId = (await call('GET', '/api/auth/me', other.cookie)).json().user.id as string;
        const copy = JSON.parse(
          (
            await call(
              'GET',
              `/api/events/${imported.json().event.id as string}/export`,
              other.cookie,
            )
          ).body,
        ) as Json;
        const copiedTrail = copy['timeRecords'][0]['auditTrail'] as Json[];
        expect(copiedTrail).toHaveLength(1);
        // Stamped with the importer and the import time, not the file's claims.
        expect(copiedTrail[0]!['userId']).toBe(otherId);
        expect(copiedTrail[0]!['changedAt']).not.toBe(946684800000);
        expect(copiedTrail[0]!['changedAt']).toBeGreaterThan(946684800000);
        // The recorded previous value is carried over as history data.
        expect(copiedTrail[0]!['previousValue']).toEqual(trail[0]!['previousValue']);
      });

      it('rejects invalid event files and unauthorized imports', async () => {
        const { org, keeper, call } = await setup();
        const bad = await call('POST', '/api/events/import', org.cookie, { formatVersion: 99 });
        expect(bad.status).toBe(400);
        expect(bad.json().error).toBe('invalid_event_json');
        expect((await call('POST', '/api/events/import', keeper.cookie, {})).status).toBe(403);
        expect((await call('POST', '/api/events/import', undefined, {})).status).toBe(401);
      });
    });
  });
}

async function setupAdminCookie(tt: TestApp): Promise<string> {
  const res = await login(tt, 'admin@example.org', 'correct horse battery');
  return cookieFrom(res.headers['set-cookie']);
}

suite('sqlite', false);
suite('postgres', POSTGRES_URL === undefined);
