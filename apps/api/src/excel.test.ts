/** Integration tests for the Excel (.xlsx) import and exports (roadmap 3.4). */
import { afterEach, describe, expect, it } from 'vitest';
import { readExcelRows, writeExcelRows, XLSX_CONTENT_TYPE } from './excel.js';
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
  describe.skipIf(skip)(`Excel import and export (${kind})`, () => {
    let t: TestApp | undefined;
    afterEach(async () => {
      await t?.cleanup();
      t = undefined;
    });

    const setup = async () => {
      t = await createTestApp(kind);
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
      const createEvent = async (name = 'Time trial') => {
        const res = await tt.app.inject({
          method: 'POST',
          url: '/api/events',
          headers: { cookie: org },
          payload: {
            name,
            date: '2024-06-15',
            location: 'Town',
            registrationDeadline: tt.clock.time + DAY,
            registrationOpen: true,
          },
        });
        expect(res.statusCode).toBe(201);
        return res.json<Json>().event.id as string;
      };
      const register = async (eventId: string, person: Json) => {
        const res = await tt.app.inject({
          method: 'POST',
          url: `/api/events/${eventId}/registrations`,
          headers: { cookie: org },
          payload: {
            birthDate: '1990-01-01',
            gender: 'female',
            consent: true,
            ...person,
          },
        });
        expect(res.statusCode).toBe(201);
        return res.json<Json>().registration.id as string;
      };
      return { tt, org, createEvent, register };
    };

    it('exports registrations as Excel with the CSV columns', async () => {
      const { tt, org, createEvent, register } = await setup();
      const eventId = await createEvent();
      await register(eventId, {
        firstName: 'Anna',
        lastName: 'Muster',
        contact: 'anna@example.org',
      });
      await register(eventId, {
        firstName: 'Bernd',
        lastName: 'Beispiel',
        contact: 'bernd@example.org',
      });
      const res = await tt.app.inject({
        method: 'GET',
        url: `/api/events/${eventId}/registrations/export.xlsx`,
        headers: { cookie: org },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain(XLSX_CONTENT_TYPE);
      expect(res.headers['content-disposition']).toContain('registrations-');
      const rows = await readExcelRows(res.rawPayload);
      expect(rows[0]).toEqual([
        'first_name',
        'last_name',
        'birth_date',
        'gender',
        'contact',
        'start_number',
        'start_time',
        'transponder_code',
        'participation_status',
      ]);
      expect(
        rows
          .slice(1)
          .map((row) => row[0])
          .sort(),
      ).toEqual(['Anna', 'Bernd']);
      expect(rows.slice(1).find((row) => row[0] === 'Anna')?.[4]).toBe('anna@example.org');
    });

    it('imports an Excel file into registrations, reusing the CSV row rules', async () => {
      const { tt, org, createEvent } = await setup();
      const eventId = await createEvent();
      const file = await writeExcelRows([
        ['first_name', 'last_name', 'birth_date', 'gender', 'contact'],
        ['Anna', 'Muster', '1990-04-12', 'female', 'anna@example.org'],
        ['Bernd', 'Beispiel', '1985-02-03', 'male', 'bernd@example.org'],
        ['Cara', 'Missing', '', 'female', 'cara@example.org'],
      ]);
      const res = await tt.app.inject({
        method: 'POST',
        url: `/api/events/${eventId}/registrations/import`,
        headers: { cookie: org, 'content-type': XLSX_CONTENT_TYPE },
        payload: file,
      });
      expect(res.statusCode).toBe(200);
      const report = res.json<Json>();
      expect(report.total).toBe(3);
      expect(report.imported).toBe(2);
      expect(report.rejected).toHaveLength(1);
      expect(report.rejected[0]).toMatchObject({ row: 3, column: 'birth_date' });

      const list = await tt.app.inject({
        method: 'GET',
        url: `/api/events/${eventId}/registrations`,
        headers: { cookie: org },
      });
      expect((list.json<Json>().registrations as Json[]).map((r) => r.firstName).sort()).toEqual([
        'Anna',
        'Bernd',
      ]);
    });

    it('round-trips an Excel export back into another event', async () => {
      const { tt, org, createEvent, register } = await setup();
      const source = await createEvent('Source');
      await register(source, {
        firstName: 'Anna',
        lastName: 'Muster',
        contact: 'anna@example.org',
      });
      const exported = await tt.app.inject({
        method: 'GET',
        url: `/api/events/${source}/registrations/export.xlsx`,
        headers: { cookie: org },
      });
      const target = await createEvent('Target');
      const imported = await tt.app.inject({
        method: 'POST',
        url: `/api/events/${target}/registrations/import`,
        headers: { cookie: org, 'content-type': XLSX_CONTENT_TYPE },
        payload: exported.rawPayload,
      });
      expect(imported.statusCode).toBe(200);
      expect(imported.json<Json>().imported).toBe(1);
    });

    it('exports the results as Excel', async () => {
      const { tt, org, createEvent, register } = await setup();
      const eventId = await createEvent();
      const registrationId = await register(eventId, {
        firstName: 'Anna',
        lastName: 'Muster',
        contact: 'anna@example.org',
      });
      await tt.app.inject({
        method: 'PATCH',
        url: `/api/events/${eventId}/registrations/${registrationId}`,
        headers: { cookie: org },
        payload: { startNumber: 1 },
      });
      await tt.app.inject({
        method: 'POST',
        url: `/api/events/${eventId}/time-records`,
        headers: { cookie: org },
        payload: {
          records: [
            {
              recordIdentifier: 's1',
              type: 'start',
              source: 'online',
              deviceTapMs: 1000,
              startNumber: 1,
            },
            {
              recordIdentifier: 'f1',
              type: 'finish',
              source: 'online',
              deviceTapMs: 11000,
              startNumber: 1,
            },
          ],
        },
      });
      const res = await tt.app.inject({
        method: 'GET',
        url: `/api/events/${eventId}/results.xlsx?locale=en`,
        headers: { cookie: org },
      });
      expect(res.statusCode).toBe(200);
      const rows = await readExcelRows(res.rawPayload);
      expect(rows[0]).toEqual([
        'rank',
        'age_group_rank',
        'start_number',
        'first_name',
        'last_name',
        'age_group',
        'gender',
        'status',
        'time',
      ]);
      expect(rows[1]?.slice(0, 6)).toEqual(['1', '', '1', 'Anna', 'Muster', '']);
      expect(rows[1]?.[8]).toBe('00:10.000');
    });
  });
}

suite('sqlite', false);
suite('postgres', POSTGRES_URL === undefined);
