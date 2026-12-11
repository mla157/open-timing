/**
 * Integration tests for results publishing, the access password, exports, certificates and
 * privacy operations (tasks 13.1-13.5).
 */
import { Buffer } from 'node:buffer';
import { PDFArray, PDFDocument, PDFContentStream, PDFRawStream, decodePDFRawStream } from 'pdf-lib';
import { afterEach, describe, expect, it } from 'vitest';
import type { Env } from './config.js';
import { CERTIFICATE_RATE_LIMIT } from './routes/certificates.js';
import {
  cookieFrom,
  createTestApp,
  hexOf,
  login,
  pdfText,
  POSTGRES_URL,
  setupAdmin,
  type DbKind,
  type TestApp,
} from './test-helpers.js';

const PASSWORD = 'a long enough password';
const DAY = 24 * 60 * 60 * 1000;
const T0 = 1_700_000_000_000;
const TEN_MINUTES = 10 * 60 * 1000;

/** A valid 1x1 PNG. */
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

interface Json {
  [key: string]: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

function suite(kind: DbKind, skip: boolean): void {
  describe.skipIf(skip)(`results, certificates and privacy (${kind})`, () => {
    let t: TestApp | undefined;
    afterEach(async () => {
      await t?.cleanup();
      t = undefined;
    });

    const setup = async (env: Env = {}) => {
      t = await createTestApp(kind, env);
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
        return {
          status: res.statusCode,
          json: () => res.json<Json>(),
          body: res.body,
          headers: res.headers,
          raw: res.rawPayload,
        };
      };

      /**
       * Event with tenths resolution, one age group and five participants:
       * 1 Alice Anders 60.123 s (rank 1), 2 Bob Brown 65.456 s (rank 2), 3 Cara Cole DNF,
       * 4 Dan Dale finish without start (incomplete), 5 Eve Evans not finished (not listed).
       */
      const createEvent = async () => {
        const created = await call('POST', '/api/events', org, {
          name: 'Time trial',
          date: '2024-06-15',
          location: 'Town',
          registrationDeadline: tt.clock.time + DAY,
          registrationOpen: true,
          timeResolution: 'tenths',
        });
        expect(created.status).toBe(201);
        const eventId = created.json().event.id as string;
        const group = await call('POST', `/api/events/${eventId}/age-groups`, org, {
          name: 'Open',
          genderFilter: 'any',
          minValue: 0,
          maxValue: 120,
        });
        expect(group.status).toBe(201);
        const ids: string[] = [];
        const names: [string, string][] = [
          ['Alice', 'Anders'],
          ['Bob', 'Brown'],
          ['Cara', 'Cole'],
          ['Dan', 'Dale'],
          ['Eve', 'Evans'],
        ];
        for (const [i, [firstName, lastName]] of names.entries()) {
          const res = await call('POST', `/api/events/${eventId}/registrations`, org, {
            firstName,
            lastName,
            birthDate: '1990-01-01',
            gender: i % 2 === 0 ? 'female' : 'male',
            contact: `${firstName.toLowerCase()}@example.org`,
            consent: true,
          });
          expect(res.status).toBe(201);
          const id = res.json().registration.id as string;
          const patched = await call('PATCH', `/api/events/${eventId}/registrations/${id}`, org, {
            startNumber: i + 1,
            ...(i === 2 ? { participationStatus: 'DNF' } : {}),
          });
          expect(patched.status).toBe(200);
          ids.push(id);
        }
        const rec = (id: string, type: 'start' | 'finish', startNumber: number, tap: number) => ({
          recordIdentifier: id,
          type,
          source: 'online',
          deviceTapMs: tap,
          appliedOffsetMs: 0,
          offsetUncertaintyMs: 5,
          startNumber,
        });
        const upload = await call('POST', `/api/events/${eventId}/time-records`, org, {
          records: [
            rec('s1', 'start', 1, T0),
            rec('f1', 'finish', 1, T0 + 60_123),
            rec('s2', 'start', 2, T0),
            rec('f2', 'finish', 2, T0 + 65_456),
            rec('s3', 'start', 3, T0),
            rec('f4', 'finish', 4, T0 + 70_000),
            rec('s5', 'start', 5, T0),
          ],
        });
        expect(upload.status).toBe(200);
        return { eventId, ids };
      };

      const publish = async (eventId: string) => {
        const res = await call('POST', `/api/events/${eventId}/results/publish`, org);
        expect(res.status).toBe(200);
      };
      const publicResults = (eventId: string, query = '', cookie?: string) =>
        call('GET', `/api/public/events/${eventId}/results${query}`, cookie);
      const lookup = (eventId: string, startNumber: number, year: string, cookie?: string) =>
        call(
          'GET',
          `/api/public/events/${eventId}/lookup?startNumber=${startNumber}&birthYear=${year}`,
          cookie,
        );
      const setPassword = async (eventId: string, password = 'secret-pw') => {
        const res = await call('PUT', `/api/events/${eventId}/access-password`, org, { password });
        expect(res.status).toBe(200);
      };
      const enter = (eventId: string, password: string) =>
        call('POST', `/api/public/events/${eventId}/access`, undefined, { password });

      return {
        tt,
        admin,
        org,
        other,
        keeper,
        call,
        createEvent,
        publish,
        publicResults,
        lookup,
        setPassword,
        enter,
      };
    };

    describe('publishing and the public results page (Req 7.4-7.7, 7.9, 8.7, 19.8)', () => {
      it('shows "not yet published" until the organizer publishes, with or without password', async () => {
        const { createEvent, publish, publicResults, setPassword, call, org } = await setup();
        const { eventId } = await createEvent();

        let res = await publicResults(eventId);
        expect(res.status).toBe(200);
        expect(res.json()).toEqual({ state: 'not_published' });

        await setPassword(eventId);
        res = await publicResults(eventId);
        expect(res.status).toBe(200);
        expect(res.json()).toEqual({ state: 'not_published' });

        await publish(eventId);
        expect((await publicResults(eventId)).status).toBe(401);

        const off = await call('POST', `/api/events/${eventId}/results/unpublish`, org);
        expect(off.json().event.resultsPublished).toBe(false);
        expect((await publicResults(eventId)).json()).toEqual({ state: 'not_published' });
        expect((await publicResults('missing')).status).toBe(404);
      });

      it('lists ranks, start numbers, names, age groups and times at the event resolution', async () => {
        const { createEvent, publish, publicResults } = await setup();
        const { eventId, ids } = await createEvent();
        await publish(eventId);

        const res = await publicResults(eventId);
        expect(res.status).toBe(200);
        const body = res.json();
        expect(body.state).toBe('published');
        expect(body.locale).toBe('de');
        expect(body.event).toMatchObject({ name: 'Time trial', timeResolution: 'tenths' });
        expect(body.results).toEqual([
          expect.objectContaining({
            registrationId: ids[0],
            rank: 1,
            ageGroupRank: 1,
            startNumber: 1,
            name: 'Alice Anders',
            ageGroup: 'Open',
            status: 'ok',
            // Truncated to tenths, never rounded: 60.123 s -> 1:00,1 (German separator).
            elapsed: '01:00,1',
            certificateAvailable: true,
          }),
          expect.objectContaining({ rank: 2, name: 'Bob Brown', elapsed: '01:05,4' }),
          expect.objectContaining({
            name: 'Dan Dale',
            status: 'incomplete',
            certificateAvailable: false,
          }),
          expect.objectContaining({
            name: 'Cara Cole',
            status: 'DNF',
            certificateAvailable: false,
          }),
        ]);
        // Nothing but the displayed fields is exposed (no contact, birth date, gender).
        expect(res.body).not.toContain('example.org');
        expect(res.body).not.toContain('1990');

        const en = await publicResults(eventId, '?locale=en-GB');
        expect(en.json().results[0].elapsed).toBe('01:00.1');
      });

      it('looks up one participant by start number and birth year (roadmap 1.5)', async () => {
        const { createEvent, publish, lookup, setPassword, enter } = await setup();
        const { eventId } = await createEvent();

        // Unpublished: no information at all (the same answer as an unknown number).
        expect((await lookup(eventId, 1, '1990')).status).toBe(404);
        await publish(eventId);

        // The birth year is the privacy factor: wrong or missing year behaves like not found.
        const found = await lookup(eventId, 1, '1990');
        expect(found.status).toBe(200);
        expect(found.json()).toMatchObject({
          startNumber: 1,
          name: 'Alice Anders',
          rank: 1,
          ageGroup: 'Open',
          ageGroupRank: 1,
          status: 'ok',
          time: '01:00,1',
          certificateAvailable: true,
        });
        // The response never carries more than the results page shows (no birth date, contact).
        expect(found.body).not.toContain('1990-01-01');
        expect(found.body).not.toContain('example.org');

        expect((await lookup(eventId, 1, '1991')).status).toBe(404);
        expect((await lookup(eventId, 1, 'ab90')).status).toBe(404);
        expect((await lookup(eventId, 99, '1990')).status).toBe(404);

        // With an access password the lookup needs the access like the results page.
        await setPassword(eventId);
        expect((await lookup(eventId, 1, '1990')).status).toBe(401);
        const ok = await enter(eventId, 'secret-pw');
        const cookie = cookieFrom(ok.headers['set-cookie']);
        expect((await lookup(eventId, 1, '1990', cookie)).status).toBe(200);

        // Five wrong years block the address for a while (429); a correct year does not clear it.
        for (let i = 0; i < 4; i++) {
          expect((await lookup(eventId, 1, '1944', cookie)).status).toBe(404);
        }
        const blocked = await lookup(eventId, 1, '1944', cookie);
        expect(blocked.status).toBe(429);
        expect(blocked.json().error).toBe('too_many_attempts');
        expect((await lookup(eventId, 1, '1990', cookie)).status).toBe(200);
      });

      it('filters by age group and abbreviates names on request', async () => {
        const { createEvent, publish, publicResults, call, org } = await setup();
        const { eventId } = await createEvent();
        await publish(eventId);
        const groups = (await publicResults(eventId)).json().ageGroups as Json[];
        const filtered = await publicResults(eventId, `?ageGroupId=${groups[0]?.['id']}`);
        expect(filtered.json().results).toHaveLength(4);
        expect((await publicResults(eventId, '?ageGroupId=nope')).status).toBe(404);

        const patched = await call('PATCH', `/api/events/${eventId}`, org, {
          abbreviateNames: true,
        });
        expect(patched.json().event.abbreviateNames).toBe(true);
        const res = await publicResults(eventId);
        expect(res.json().results[0].name).toBe('Alice A.');
        expect(res.body).not.toContain('Anders');
      });

      it('exports CSV and PDF for organizers only, at the event resolution', async () => {
        const { createEvent, call, org, other, keeper } = await setup();
        const { eventId } = await createEvent();

        const csv = await call('GET', `/api/events/${eventId}/results.csv?locale=en`, org);
        expect(csv.status).toBe(200);
        expect(csv.headers['content-type']).toContain('text/csv');
        const lines = csv.body.trim().split('\r\n');
        expect(lines[0]).toBe(
          'rank,age_group_rank,start_number,first_name,last_name,age_group,gender,status,time',
        );
        expect(lines[1]).toBe('1,1,1,Alice,Anders,Open,female,ok,01:00.1');
        expect(lines[2]).toBe('2,2,2,Bob,Brown,Open,male,ok,01:05.4');
        expect(lines).toHaveLength(5);
        // Default locale: German decimal comma, quoted inside the CSV.
        const de = await call('GET', `/api/events/${eventId}/results.csv`, org);
        expect(de.body).toContain('"01:00,1"');

        const pdf = await call('GET', `/api/events/${eventId}/results.pdf`, org);
        expect(pdf.status).toBe(200);
        expect(pdf.headers['content-type']).toBe('application/pdf');
        expect(pdf.raw.subarray(0, 5).toString('latin1')).toBe('%PDF-');
        expect((await PDFDocument.load(pdf.raw)).getPageCount()).toBe(1);
        expect(pdfText(pdf.raw)).toContain(hexOf('Alice Anders'));
        expect(pdfText(pdf.raw)).toContain(hexOf('01:00,1'));

        for (const url of ['results.csv', 'results.pdf']) {
          expect((await call('GET', `/api/events/${eventId}/${url}`)).status).toBe(401);
          expect((await call('GET', `/api/events/${eventId}/${url}`, other)).status).toBe(403);
          expect((await call('GET', `/api/events/${eventId}/${url}`, keeper)).status).toBe(403);
        }
      });

      it('lets only the owner publish and audits it', async () => {
        const { createEvent, call, other, keeper, tt } = await setup();
        const { eventId } = await createEvent();
        for (const cookie of [other, keeper]) {
          expect(
            (await call('POST', `/api/events/${eventId}/results/publish`, cookie)).status,
          ).toBe(403);
        }
        expect((await call('POST', `/api/events/${eventId}/results/publish`)).status).toBe(401);
        const rows = await tt.db.all<Json>(
          "SELECT action FROM audit_entries WHERE entity = 'event' AND entity_id = ?",
          [eventId],
        );
        expect(rows.map((r) => r['action'])).not.toContain('results.publish');
      });
    });

    describe('results access password (Req 8.1-8.6)', () => {
      it('stores only a salted Argon2id hash and never returns it', async () => {
        const { createEvent, setPassword, call, org, tt } = await setup();
        const { eventId } = await createEvent();
        await setPassword(eventId, 'secret-pw');
        const [row] = await tt.db.all<Json>(
          'SELECT access_password_hash FROM events WHERE id = ?',
          [eventId],
        );
        const stored = row?.['access_password_hash'] as string;
        expect(stored.startsWith('$argon2id$')).toBe(true);
        expect(stored).not.toContain('secret-pw');
        const view = await call('GET', `/api/events/${eventId}`, org);
        expect(view.json().event.hasAccessPassword).toBe(true);
        expect(view.body).not.toContain('argon2');

        await setPassword(eventId, 'secret-pw');
        const [again] = await tt.db.all<Json>(
          'SELECT access_password_hash FROM events WHERE id = ?',
          [eventId],
        );
        expect(again?.['access_password_hash']).not.toBe(stored);
      });

      it('requires the password for results and certificates, then grants session access', async () => {
        const { createEvent, publish, setPassword, publicResults, enter, call } = await setup();
        const { eventId, ids } = await createEvent();
        await publish(eventId);
        await setPassword(eventId);

        const blocked = await publicResults(eventId);
        expect(blocked.status).toBe(401);
        expect(blocked.json().error).toBe('access_password_required');
        const certUrl = `/api/public/events/${eventId}/certificates/${ids[0]}`;
        expect((await call('POST', certUrl)).status).toBe(401);

        const wrong = await enter(eventId, 'guess');
        expect(wrong.status).toBe(401);
        expect(wrong.json().error).toBe('invalid_access_password');
        expect(wrong.body).not.toContain('secret-pw');
        expect(wrong.headers['set-cookie']).toBeUndefined();

        const ok = await enter(eventId, 'secret-pw');
        expect(ok.status).toBe(204);
        const setCookie = String(ok.headers['set-cookie']);
        expect(setCookie).toContain('HttpOnly');
        // A session cookie: no expiry, so it ends with the browser session (Req 8.2).
        expect(setCookie).not.toMatch(/Max-Age|Expires/i);
        const cookie = cookieFrom(ok.headers['set-cookie']);

        expect((await publicResults(eventId, '', cookie)).status).toBe(200);
        const cert = await call('POST', certUrl, cookie);
        expect(cert.status).toBe(200);
        // A forged cookie value does not help.
        const name = cookie.split('=')[0] as string;
        expect((await publicResults(eventId, '', `${name}=forged`)).status).toBe(401);
      });

      it('blocks an address after more than 5 wrong attempts for 10 minutes (Req 8.4)', async () => {
        const { createEvent, publish, setPassword, enter, publicResults, tt } = await setup();
        const { eventId } = await createEvent();
        await publish(eventId);
        await setPassword(eventId);

        for (let i = 0; i < 5; i++) expect((await enter(eventId, `bad${i}`)).status).toBe(401);
        // The 6th failure is the one over the limit.
        const sixth = await enter(eventId, 'bad5');
        expect(sixth.status).toBe(429);
        expect(Number(sixth.headers['retry-after'])).toBeGreaterThan(0);

        // Even the correct password is rejected while blocked.
        const during = await enter(eventId, 'secret-pw');
        expect(during.status).toBe(429);
        expect(during.headers['set-cookie']).toBeUndefined();
        tt.clock.advance(TEN_MINUTES - 1000);
        expect((await enter(eventId, 'secret-pw')).status).toBe(429);

        tt.clock.advance(2000);
        const after = await enter(eventId, 'secret-pw');
        expect(after.status).toBe(204);
        expect(
          (await publicResults(eventId, '', cookieFrom(after.headers['set-cookie']))).status,
        ).toBe(200);
      });

      it('counts a burst of parallel guesses against the limit and audits the lockout (Req 8.4)', async () => {
        const { createEvent, publish, setPassword, enter, tt } = await setup();
        const { eventId } = await createEvent();
        await publish(eventId);
        await setPassword(eventId);

        // Twelve guesses at once: only five may be answered as wrong, the rest are blocked.
        const burst = await Promise.all(
          Array.from({ length: 12 }, (_, i) => enter(eventId, `bad${i}`)),
        );
        const statuses = burst.map((r) => r.status);
        expect(statuses.filter((s) => s === 401)).toHaveLength(5);
        expect(statuses.filter((s) => s === 429)).toHaveLength(7);
        expect((await enter(eventId, 'secret-pw')).status).toBe(429);

        const audits = await tt.db.all<Json>(
          "SELECT * FROM audit_entries WHERE action = 'results.access.lockout'",
        );
        expect(audits).toHaveLength(1);
        expect(audits[0]?.['entity_id']).toBe(eventId);
        // The client address is personal data and not part of the entry.
        expect(JSON.stringify(audits)).not.toContain('127.0.0.1');
      });

      it('does not clear the failure count when a correct password is entered', async () => {
        const { createEvent, publish, setPassword, enter } = await setup();
        const { eventId } = await createEvent();
        await publish(eventId);
        await setPassword(eventId);

        for (let i = 0; i < 4; i++) expect((await enter(eventId, `bad${i}`)).status).toBe(401);
        expect((await enter(eventId, 'secret-pw')).status).toBe(204);
        // Without a reset, these are the 5th and 6th failure within the window.
        expect((await enter(eventId, 'bad4')).status).toBe(401);
        expect((await enter(eventId, 'bad5')).status).toBe(429);
      });

      it('sets a session cookie that is HttpOnly and SameSite=Strict, and Secure behind HTTPS', async () => {
        for (const [publicUrl, secure] of [
          ['http://localhost:3000', false],
          ['https://timing.example.org', true],
        ] as const) {
          const { createEvent, publish, setPassword, enter, tt } = await setup({
            PUBLIC_URL: publicUrl,
          });
          const { eventId } = await createEvent();
          await publish(eventId);
          await setPassword(eventId);
          const header = String((await enter(eventId, 'secret-pw')).headers['set-cookie']);
          expect(header).toContain(`ot_results_${eventId}=`);
          expect(header).toMatch(/;\s*HttpOnly/);
          expect(header).toMatch(/;\s*SameSite=Strict/i);
          expect(header).toContain('Path=/api/public/events');
          expect(/;\s*Secure/.test(header)).toBe(secure);
          expect(header).not.toMatch(/Max-Age|Expires/i);
          await tt.cleanup();
          t = undefined;
        }
      });

      it('gates the results data, the certificates and the exports; an access cookie is no login', async () => {
        const { createEvent, publish, setPassword, enter, publicResults, call, org } =
          await setup();
        const { eventId, ids } = await createEvent();
        await setPassword(eventId);
        const cookie = cookieFrom((await enter(eventId, 'secret-pw')).headers['set-cookie']);
        const certUrl = `/api/public/events/${eventId}/certificates/${ids[0]}`;

        // Unpublished: "not yet published" and no certificate, even with access.
        expect((await publicResults(eventId, '', cookie)).json()).toEqual({
          state: 'not_published',
        });
        const early = await call('POST', certUrl, cookie);
        expect(early.status).toBe(404);
        expect(early.json().error).toBe('not_published');

        await publish(eventId);
        expect((await publicResults(eventId)).status).toBe(401);
        expect((await publicResults(eventId, '?ageGroupId=x')).status).toBe(401);
        expect((await call('POST', certUrl)).status).toBe(401);
        expect((await publicResults(eventId, '', cookie)).status).toBe(200);
        expect((await call('POST', certUrl, cookie)).status).toBe(200);

        // The organizer exports need a login with ownership, not the results password.
        for (const url of ['results.csv', 'results.pdf', 'certificates.pdf']) {
          const path = `/api/events/${eventId}/${url}`;
          expect((await call('GET', path)).status).toBe(401);
          expect((await call('GET', path, cookie)).status).toBe(401);
          expect((await call('GET', path, org)).status).toBe(200);
        }
        // A cookie of another event does not open this one.
        const second = await createEvent();
        await setPassword(second.eventId, 'other-pw');
        await publish(second.eventId);
        expect((await publicResults(second.eventId, '', cookie)).status).toBe(401);
      });

      it('changes and removes the password; only the owner may', async () => {
        const {
          createEvent,
          publish,
          setPassword,
          enter,
          publicResults,
          call,
          org,
          other,
          keeper,
        } = await setup();
        const { eventId } = await createEvent();
        await publish(eventId);
        await setPassword(eventId, 'first-pw');
        const cookie = cookieFrom((await enter(eventId, 'first-pw')).headers['set-cookie']);
        expect((await publicResults(eventId, '', cookie)).status).toBe(200);

        // A new password ends sessions that had access.
        await setPassword(eventId, 'second-pw');
        expect((await publicResults(eventId, '', cookie)).status).toBe(401);
        expect((await enter(eventId, 'first-pw')).status).toBe(401);

        const url = `/api/events/${eventId}/access-password`;
        for (const c of [other, keeper]) {
          expect((await call('PUT', url, c, { password: 'hijack-pw' })).status).toBe(403);
          expect((await call('DELETE', url, c)).status).toBe(403);
        }
        expect((await call('PUT', url, org, { password: 'abc' })).status).toBe(400);

        const removed = await call('DELETE', url, org);
        expect(removed.json().event.hasAccessPassword).toBe(false);
        expect((await publicResults(eventId)).status).toBe(200);
        // Entering a password for an event without one is harmless.
        expect((await enter(eventId, 'anything')).status).toBe(204);
      });
    });

    describe('certificates (Req 9)', () => {
      it('generates a single certificate PDF for a ranked result', async () => {
        const { createEvent, publish, call } = await setup();
        const { eventId, ids } = await createEvent();
        const url = `/api/public/events/${eventId}/certificates/${ids[0]}`;
        const early = await call('POST', url);
        expect(early.status).toBe(404);
        expect(early.json().error).toBe('not_published');
        await publish(eventId);

        const started = Date.now();
        const res = await call('POST', url);
        expect(Date.now() - started).toBeLessThan(5000);
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('application/pdf');
        expect(res.raw.subarray(0, 5).toString('latin1')).toBe('%PDF-');
        expect((await PDFDocument.load(res.raw)).getPageCount()).toBe(1);
        const text = pdfText(res.raw);
        // Default German text: name, event, date, ranks and time (Req 9.2).
        // The date follows the language of the document (Req 13.5).
        for (const expected of ['Alice Anders', 'Time trial', '15. Juni 2024', '01:00,1']) {
          expect(text).toContain(hexOf(expected));
        }
        expect(text).toContain(hexOf('Gesamtplatz: 1'));

        const en = await call('POST', `${url}?locale=en`);
        expect(pdfText(en.raw)).toContain(hexOf('Overall rank: 1'));
        expect(pdfText(en.raw)).toContain(hexOf('01:00.1'));
        expect(pdfText(en.raw)).toContain(hexOf('June 15, 2024'));
      });

      it('refuses DNS, DNF, DSQ, incomplete and unknown registrations', async () => {
        const { createEvent, publish, call } = await setup();
        const { eventId, ids } = await createEvent();
        await publish(eventId);
        // ids[2] DNF, ids[3] incomplete, ids[4] not finished.
        for (const id of [ids[2], ids[3], ids[4], 'unknown']) {
          const res = await call('POST', `/api/public/events/${eventId}/certificates/${id}`);
          expect(res.status).toBe(404);
          expect(res.json().error).toBe('certificate_not_available');
        }
      });

      it('rate limits downloads per client address, counting unsuccessful probes', async () => {
        const { createEvent, publish, call, tt } = await setup();
        const { eventId, ids } = await createEvent();
        await publish(eventId);
        const url = `/api/public/events/${eventId}/certificates/${ids[0]}`;

        // Every request counts, also the ones that find no certificate.
        for (let i = 0; i < CERTIFICATE_RATE_LIMIT; i++) {
          const probe = await call('POST', `/api/public/events/${eventId}/certificates/unknown`);
          expect(probe.status).toBe(404);
        }
        const blocked = await call('POST', url);
        expect(blocked.status).toBe(429);
        expect(blocked.json().error).toBe('too_many_requests');
        expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

        // After the lockout ends, the same download works again.
        tt.clock.advance(TEN_MINUTES + 1000);
        expect((await call('POST', url)).status).toBe(200);
      });

      it('can be disabled per event (Req 9.7)', async () => {
        const { createEvent, publish, call, publicResults, org } = await setup();
        const { eventId, ids } = await createEvent();
        await publish(eventId);
        const off = await call('PATCH', `/api/events/${eventId}`, org, {
          certificatesEnabled: false,
        });
        expect(off.json().event.certificatesEnabled).toBe(false);
        const body = (await publicResults(eventId)).json();
        expect(body.event.certificatesEnabled).toBe(false);
        expect(body.results.every((r: Json) => r['certificateAvailable'] === false)).toBe(true);
        const res = await call('POST', `/api/public/events/${eventId}/certificates/${ids[0]}`);
        expect(res.status).toBe(404);
        expect(res.json().error).toBe('certificates_disabled');
      });

      it('renders the configured text with placeholders replaced (Req 9.5)', async () => {
        const { createEvent, publish, call, org } = await setup();
        const { eventId, ids } = await createEvent();
        await publish(eventId);
        const set = await call('PATCH', `/api/events/${eventId}`, org, {
          certificateTemplate:
            '# Well done\n{firstName} {lastName} ({unknown}) place {rank}/{ageGroupRank} in {ageGroup}: {time}',
        });
        expect(set.status).toBe(200);
        const res = await call('POST', `/api/public/events/${eventId}/certificates/${ids[1]}`);
        const text = pdfText(res.raw);
        expect(text).toContain(hexOf('Well done'));
        expect(text).toContain(hexOf('Bob Brown ({unknown}) place 2/2 in Open: 01:05,4'));

        const cleared = await call('PATCH', `/api/events/${eventId}`, org, {
          certificateTemplate: null,
        });
        expect(cleared.json().event.certificateTemplate).toBeUndefined();
      });

      it('uses abbreviated names on public certificates when the event abbreviates', async () => {
        const { createEvent, publish, call, org } = await setup();
        const { eventId, ids } = await createEvent();
        await publish(eventId);
        await call('PATCH', `/api/events/${eventId}`, org, { abbreviateNames: true });
        const res = await call('POST', `/api/public/events/${eventId}/certificates/${ids[0]}`);
        const text = pdfText(res.raw);
        expect(text).toContain(hexOf('Alice A.'));
        expect(text).not.toContain(hexOf('Anders'));
      });

      it('builds one combined PDF of all ranked registrations for organizers (Req 9.8)', async () => {
        const { createEvent, call, org, other, keeper } = await setup();
        const { eventId } = await createEvent();
        const url = `/api/events/${eventId}/certificates.pdf`;
        const res = await call('GET', url, org);
        expect(res.status).toBe(200);
        expect(res.raw.subarray(0, 5).toString('latin1')).toBe('%PDF-');
        // Alice and Bob only: DNF, incomplete and unfinished are excluded.
        expect((await PDFDocument.load(res.raw)).getPageCount()).toBe(2);
        const text = pdfText(res.raw);
        expect(text).toContain(hexOf('Alice Anders'));
        expect(text).toContain(hexOf('Bob Brown'));
        expect(text).not.toContain(hexOf('Cara Cole'));
        expect(text).not.toContain(hexOf('Dan Dale'));

        expect((await call('GET', url)).status).toBe(401);
        expect((await call('GET', url, other)).status).toBe(403);
        expect((await call('GET', url, keeper)).status).toBe(403);
      });

      it('prints portrait certificates when the event asks for it (roadmap 3.4)', async () => {
        const { createEvent, call, org } = await setup();
        const { eventId } = await createEvent();
        const pdfUrl = `/api/events/${eventId}/certificates.pdf`;
        const landscape = (await PDFDocument.load((await call('GET', pdfUrl, org)).raw))
          .getPage(0)
          .getSize();
        // Landscape is the historical default.
        expect(landscape.width).toBeGreaterThan(landscape.height);

        const patched = await call('PATCH', `/api/events/${eventId}`, org, {
          certificateLayout: 'portrait',
        });
        expect(patched.status).toBe(200);
        expect(patched.json().event.certificateLayout).toBe('portrait');
        const portrait = (await PDFDocument.load((await call('GET', pdfUrl, org)).raw))
          .getPage(0)
          .getSize();
        expect(portrait.height).toBeGreaterThan(portrait.width);
        expect(portrait.height).toBeCloseTo(841.89, 1);

        const invalid = await call('PATCH', `/api/events/${eventId}`, org, {
          certificateLayout: 'diagonal',
        });
        expect(invalid.status).toBe(400);
        // null restores the default.
        const cleared = await call('PATCH', `/api/events/${eventId}`, org, {
          certificateLayout: null,
        });
        expect(cleared.json().event.certificateLayout).toBeUndefined();
      });

      it('reports an event without ranked results', async () => {
        const { call, org } = await setup();
        const created = await call('POST', '/api/events', org, {
          name: 'Empty',
          date: '2024-06-15',
          location: 'Town',
          registrationDeadline: 1,
        });
        const eventId = created.json().event.id as string;
        const res = await call('GET', `/api/events/${eventId}/certificates.pdf`, org);
        expect(res.status).toBe(409);
        expect(res.json().error).toBe('no_ranked_results');
      });

      it('prints start-number cards with the number, name and QR (roadmap 1.5)', async () => {
        const { createEvent, call, org, other, tt } = await setup();
        const { eventId } = await createEvent();

        // Without start numbers there is nothing to print (a fresh event).
        const empty = await call('POST', '/api/events', org, {
          name: 'No numbers yet',
          date: '2024-06-15',
          location: 'Town',
          registrationDeadline: 1,
        });
        const emptyId = empty.json().event.id as string;
        expect((await call('GET', `/api/events/${emptyId}/start-numbers.pdf`, org)).status).toBe(
          409,
        );
        expect((await call('GET', `/api/events/${eventId}/start-numbers.pdf`, other)).status).toBe(
          403,
        );

        // The setup numbers every registration: five cards, one page each.
        const res = await call('GET', `/api/events/${eventId}/start-numbers.pdf`, org);
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toBe('application/pdf');
        const doc = await PDFDocument.load(res.raw);
        expect(doc.getPageCount()).toBe(5);
        expect(pdfText(res.raw)).toContain(hexOf('Alice Anders'));
        // The QR of the public lookup link is drawn as filled paths.
        const contents = doc.getPage(0).node.normalizedEntries().Contents;
        const array = contents instanceof PDFArray ? contents : undefined;
        const operators = (array?.asArray() ?? [])
          .map((ref) => doc.context.lookup(ref))
          .map((stream) => {
            if (stream instanceof PDFRawStream) {
              return Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
            }
            if (stream instanceof PDFContentStream) return stream.getContentsString();
            return '';
          })
          .join('');
        expect((operators.match(/\nf\n/g) ?? []).length).toBeGreaterThan(100);
        const rows = await tt.db.all<Json>(
          "SELECT action FROM audit_entries WHERE action = 'start_numbers.print'",
        );
        expect(rows).toHaveLength(1);
      });

      it('accepts a logo or background image and renders with it (Req 9.4)', async () => {
        const { createEvent, publish, call, org, other, tt } = await setup();
        const { eventId, ids } = await createEvent();
        await publish(eventId);
        const certUrl = `/api/public/events/${eventId}/certificates/${ids[0]}`;
        const plain = await call('POST', certUrl);

        const url = `/api/events/${eventId}/certificate-image`;
        const put = (kind: string, body: Buffer, type: string, cookie = org) =>
          tt.app.inject({
            method: 'PUT',
            url: `${url}?kind=${kind}`,
            headers: { cookie, 'content-type': type },
            payload: body,
          });

        expect((await put('background', PNG_1X1, 'image/png')).statusCode).toBe(204);
        const withImage = await call('POST', certUrl);
        expect(withImage.status).toBe(200);
        expect((await PDFDocument.load(withImage.raw)).getPageCount()).toBe(1);
        expect(withImage.raw.length).toBeGreaterThan(plain.raw.length);

        // Replaced, not accumulated.
        expect((await put('logo', PNG_1X1, 'image/png')).statusCode).toBe(204);
        expect(
          await tt.db.all<Json>('SELECT kind FROM certificate_images WHERE event_id = ?', [
            eventId,
          ]),
        ).toEqual([{ kind: 'logo' }]);
        const preview = await call('GET', url, org);
        expect(preview.status).toBe(200);
        expect(preview.headers['content-type']).toBe('image/png');
        expect(preview.headers['x-certificate-image-kind']).toBe('logo');
        expect(preview.raw.equals(PNG_1X1)).toBe(true);

        expect((await call('GET', url, other)).status).toBe(403);
        expect((await put('logo', PNG_1X1, 'image/png', other)).statusCode).toBe(403);
        expect((await call('DELETE', url, org)).status).toBe(204);
        expect((await call('GET', url, org)).status).toBe(404);
        expect((await call('POST', certUrl)).status).toBe(200);
      });

      it('validates the type, content and size of template images', async () => {
        const { createEvent, tt, org } = await setup();
        const { eventId } = await createEvent();
        const put = (kind: string, body: Buffer, type: string) =>
          tt.app.inject({
            method: 'PUT',
            url: `/api/events/${eventId}/certificate-image?kind=${kind}`,
            headers: { cookie: org, 'content-type': type },
            payload: body,
          });

        expect((await put('logo', Buffer.from('<svg/>'), 'image/png')).statusCode).toBe(400);
        // Declared JPEG, actual PNG.
        expect((await put('logo', PNG_1X1, 'image/jpeg')).statusCode).toBe(400);
        // PNG signature but undecodable.
        const broken = Buffer.concat([PNG_1X1.subarray(0, 12), Buffer.from('garbage')]);
        expect((await put('logo', broken, 'image/png')).statusCode).toBe(400);
        expect((await put('bad', PNG_1X1, 'image/png')).statusCode).toBe(400);
        // A few bytes that claim a gigapixel image would decode to gigabytes: refused up front.
        const claim = (width: number, height: number): Buffer => {
          const copy = Buffer.from(PNG_1X1);
          copy.writeUInt32BE(width, 16);
          copy.writeUInt32BE(height, 20);
          return copy;
        };
        const bomb = await put('logo', claim(60_000, 60_000), 'image/png');
        expect(bomb.statusCode).toBe(400);
        expect(bomb.json<Json>()['message']).toContain('megapixels');
        expect((await put('logo', claim(0, 0), 'image/png')).statusCode).toBe(400);
        const huge = Buffer.concat([PNG_1X1, Buffer.alloc(2 * 1024 * 1024)]);
        expect((await put('logo', huge, 'image/png')).statusCode).toBe(413);
        const svg = await tt.app.inject({
          method: 'PUT',
          url: `/api/events/${eventId}/certificate-image?kind=logo`,
          headers: { cookie: org, 'content-type': 'image/svg+xml' },
          payload: '<svg/>',
        });
        expect(svg.statusCode).toBe(415);
        expect(
          await tt.db.all<Json>('SELECT * FROM certificate_images WHERE event_id = ?', [eventId]),
        ).toEqual([]);
      });
    });

    describe('output with special characters (Req 7.7, 9.2)', () => {
      it('prints umlauts and ß, and replaces letters the PDF fonts cannot encode, without failing', async () => {
        const { createEvent, publish, publicResults, call, org } = await setup();
        const { eventId, ids } = await createEvent();
        const rename = (id: string | undefined, firstName: string, lastName: string) =>
          call('PATCH', `/api/events/${eventId}/registrations/${id}`, org, { firstName, lastName });
        expect((await rename(ids[0], 'Jürgen', 'Weiß-Müller')).status).toBe(200);
        expect((await rename(ids[1], 'Ёжик', '山田 😀')).status).toBe(200);
        const patched = await call('PATCH', `/api/events/${eventId}`, org, {
          name: 'Münchner Zeitfahren Größe',
          location: 'Köln 山',
          certificateTemplate: '# Urkunde ✓\n{name}\n{event} ({location})\n{ageGroup}',
        });
        expect(patched.status).toBe(200);
        await publish(eventId);

        const first = await call('POST', `/api/public/events/${eventId}/certificates/${ids[0]}`);
        expect(first.status).toBe(200);
        expect(first.raw.subarray(0, 5).toString('latin1')).toBe('%PDF-');
        expect((await PDFDocument.load(first.raw)).getPageCount()).toBe(1);
        let text = pdfText(first.raw);
        expect(text).toContain(hexOf('Jürgen Weiß-Müller'));
        expect(text).toContain(hexOf('Münchner Zeitfahren Größe (Köln ?)'));
        expect(text).toContain(hexOf('Urkunde ?'));

        const second = await call('POST', `/api/public/events/${eventId}/certificates/${ids[1]}`);
        expect(second.status).toBe(200);
        expect(pdfText(second.raw)).toContain(hexOf('???? ?? ?'));

        const combined = await call('GET', `/api/events/${eventId}/certificates.pdf`, org);
        expect(combined.status).toBe(200);
        expect((await PDFDocument.load(combined.raw)).getPageCount()).toBe(2);

        const pdf = await call('GET', `/api/events/${eventId}/results.pdf`, org);
        expect(pdf.status).toBe(200);
        expect((await PDFDocument.load(pdf.raw)).getPageCount()).toBe(1);
        text = pdfText(pdf.raw);
        expect(text).toContain(hexOf('Jürgen Weiß-Müller'));
        expect(text).toContain(hexOf('???? ?? ?'));

        // CSV and the JSON of the public page keep the real characters.
        const csv = await call('GET', `/api/events/${eventId}/results.csv`, org);
        expect(csv.body).toContain('Jürgen,Weiß-Müller');
        expect(csv.body).toContain('Ёжик,山田 😀');
        expect((await publicResults(eventId)).json().results[1].name).toBe('Ёжик 山田 😀');
      });

      it('accepts a JPEG image', async () => {
        const { createEvent, publish, call, org, tt } = await setup();
        const { eventId, ids } = await createEvent();
        await publish(eventId);
        const jpeg = Buffer.from(
          '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
          'base64',
        );
        const put = await tt.app.inject({
          method: 'PUT',
          url: `/api/events/${eventId}/certificate-image?kind=background`,
          headers: { cookie: org, 'content-type': 'image/jpeg' },
          payload: jpeg,
        });
        expect(put.statusCode).toBe(204);
        const res = await call('POST', `/api/public/events/${eventId}/certificates/${ids[0]}`);
        expect(res.status).toBe(200);
        expect((await PDFDocument.load(res.raw)).getPageCount()).toBe(1);
        const preview = await call('GET', `/api/events/${eventId}/certificate-image`, org);
        expect(preview.headers['content-type']).toBe('image/jpeg');
        expect(preview.raw.equals(jpeg)).toBe(true);
      });
    });

    describe('event export (Req 8.5, 15.5)', () => {
      it('never contains the access password hash and keeps the display option', async () => {
        const { createEvent, setPassword, call, org } = await setup();
        const { eventId } = await createEvent();
        await setPassword(eventId);
        await call('PATCH', `/api/events/${eventId}`, org, { abbreviateNames: true });

        const exported = await call('GET', `/api/events/${eventId}/export`, org);
        expect(exported.status).toBe(200);
        expect(exported.body).not.toContain('argon2');
        expect(exported.body).not.toContain('accessPasswordHash');
        expect(exported.json().event.abbreviateNames).toBe(true);

        const imported = await call('POST', '/api/events/import', org, exported.json());
        expect(imported.status).toBe(201);
        expect(imported.json().event).toMatchObject({
          abbreviateNames: true,
          hasAccessPassword: false,
          resultsPublished: false,
        });

        // The hash is also absent from every other representation of the event.
        for (const url of ['/api/events', `/api/events/${eventId}`]) {
          const res = await call('GET', url, org);
          expect(res.body).not.toContain('argon2');
          expect(res.body).not.toContain('accessPasswordHash');
        }
      });
    });

    describe('privacy (Req 4.3, 12.4, 12.5, 12.7-12.9)', () => {
      it('tells connected timekeeping views which records were removed', async () => {
        const { createEvent, call, org, tt } = await setup();
        const { eventId, ids } = await createEvent();
        const messages: { event: string; data: Json }[] = [];
        tt.bus.subscribe(eventId, {
          send: (message) => messages.push(message as { event: string; data: Json }),
          close: () => {},
        });
        const url = `/api/events/${eventId}/registrations/${ids[0]}?confirm=true`;
        expect((await call('DELETE', url, org)).status).toBe(204);
        expect(messages.map((m) => m.event)).toEqual([
          'record.deleted',
          'record.deleted',
          'results.updated',
        ]);
        expect(messages[0]?.data).toMatchObject({ deleted: true, startNumber: 1, type: 'start' });
      });

      it('deletes a registration with its time records and result, and audits without personal data', async () => {
        const { createEvent, call, org, tt } = await setup();
        const { eventId, ids } = await createEvent();
        const deletedId = ids[0];
        const survivorId = ids[1];
        if (deletedId === undefined || survivorId === undefined) throw new Error('missing ids');
        const url = `/api/events/${eventId}/registrations/${deletedId}`;

        const unconfirmed = await call('DELETE', url, org);
        expect(unconfirmed.status).toBe(409);
        expect(unconfirmed.json().timeRecordCount).toBe(2);
        expect((await call('DELETE', `${url}?confirm=true`, org)).status).toBe(204);

        const count = async (table: string, column: string) =>
          Number(
            (
              await tt.db.all<Json>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`, [
                deletedId,
              ])
            )[0]?.['n'],
          );
        expect(await count('registrations', 'id')).toBe(0);
        expect(await count('time_records', 'registration_id')).toBe(0);
        expect(await count('results', 'registration_id')).toBe(0);
        // The remaining participants are ranked again.
        const bob = (
          await tt.db.all<Json>('SELECT overall_rank FROM results WHERE registration_id = ?', [
            survivorId,
          ])
        )[0];
        expect(Number(bob?.['overall_rank'])).toBe(1);

        const audits = await tt.db.all<Json>('SELECT * FROM audit_entries');
        const deletion = audits.filter((a) => a['action'] === 'registration.delete');
        expect(deletion).toHaveLength(1);
        expect(deletion[0]?.['entity_id']).toBe(deletedId);
        expect(deletion[0]?.['user_id']).toBeDefined();
        const dump = JSON.stringify(audits);
        for (const personal of ['Alice', 'Anders', 'alice@example.org', '1990-01-01']) {
          expect(dump).not.toContain(personal);
        }
        // Not even a stray copy in any table.
        for (const table of ['registrations', 'time_records', 'results']) {
          expect(JSON.stringify(await tt.db.all<Json>(`SELECT * FROM ${table}`))).not.toContain(
            'Alice',
          );
        }
        expect((await call('DELETE', `${url}?confirm=true`, org)).status).toBe(404);
      });

      it('anonymizes an event for administrators only and keeps the results (Req 12.5, 12.8, 12.9)', async () => {
        const { createEvent, publish, publicResults, call, admin, org, other, tt } = await setup();
        const { eventId, ids } = await createEvent();
        await publish(eventId);
        const before = await tt.db.all<Json>(
          'SELECT * FROM results WHERE event_id = ? ORDER BY registration_id',
          [eventId],
        );
        const url = `/api/events/${eventId}/anonymize`;

        expect((await call('POST', `${url}?confirm=true`)).status).toBe(401);
        expect((await call('POST', `${url}?confirm=true`, org)).status).toBe(403);
        expect((await call('POST', `${url}?confirm=true`, other)).status).toBe(403);
        expect((await call('POST', `${url}?confirm=true`, admin)).status).toBe(200);
        // Second run changes nothing.
        const again = await call('POST', `${url}?confirm=true`, admin);
        expect(again.json()).toEqual({ anonymized: 0 });

        const rows = await tt.db.all<Json>('SELECT * FROM registrations WHERE event_id = ?', [
          eventId,
        ]);
        expect(rows).toHaveLength(5);
        for (const row of rows) {
          expect(row['first_name']).toBe('Anonymous');
          expect(row['last_name']).toBe(`anon-${row['id']}`);
          expect(row['contact']).toBe('');
          expect(Number(row['anonymized'])).toBe(1);
        }
        const dump = JSON.stringify(rows);
        for (const personal of ['Alice', 'Anders', 'Bob', 'Brown', 'example.org']) {
          expect(dump).not.toContain(personal);
        }

        const after = await tt.db.all<Json>(
          'SELECT * FROM results WHERE event_id = ? ORDER BY registration_id',
          [eventId],
        );
        expect(after).toEqual(before);
        expect(after.map((r) => r['registration_id']).sort()).toEqual(
          [ids[0], ids[1], ids[2], ids[3], ids[4]].sort(),
        );

        const pub = (await publicResults(eventId)).json();
        expect(pub.results[0]).toMatchObject({ rank: 1, elapsed: '01:00,1' });
        expect(JSON.stringify(pub)).not.toContain('Alice');

        const audits = await tt.db.all<Json>(
          "SELECT * FROM audit_entries WHERE action = 'event.anonymize'",
        );
        expect(audits).toHaveLength(2);
        expect(audits[0]?.['entity_id']).toBe(eventId);
        expect(audits[0]?.['user_id']).toBeDefined();
        expect(audits.map((a) => JSON.parse(a['details'] as string))).toEqual([
          { anonymized: 5 },
          { anonymized: 0 },
        ]);
      });

      it('asks for confirmation before anonymizing', async () => {
        const { createEvent, call, admin, tt } = await setup();
        const { eventId } = await createEvent();
        const res = await call('POST', `/api/events/${eventId}/anonymize`, admin);
        expect(res.status).toBe(409);
        expect(res.json()).toMatchObject({ error: 'confirmation_required', registrationCount: 5 });
        const [row] = await tt.db.all<Json>(
          'SELECT first_name FROM registrations WHERE event_id = ? LIMIT 1',
          [eventId],
        );
        expect(row?.['first_name']).not.toBe('Anonymous');
        expect(
          (await call('POST', '/api/events/missing/anonymize?confirm=true', admin)).status,
        ).toBe(404);
      });
    });
  });
}

suite('sqlite', false);
suite('postgres', POSTGRES_URL === undefined);
