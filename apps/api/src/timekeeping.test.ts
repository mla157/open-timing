/**
 * Integration tests for the timekeeping API: ingestion, corrections, results recalculation,
 * concurrency, replay and SSE propagation (tasks 12.1-12.4).
 */
import type { AddressInfo } from 'node:net';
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
const T0 = 1_700_000_000_000;

interface Json {
  [key: string]: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

interface Frame {
  event?: string;
  data?: Json;
  comment?: string;
}

/** A real SSE connection (inject cannot stream). */
async function openStream(url: string, cookie: string) {
  const ctrl = new AbortController();
  const res = await fetch(url, {
    headers: { cookie, accept: 'text/event-stream' },
    signal: ctrl.signal,
  });
  const frames: Frame[] = [];
  let ended = false;
  const pump = (async () => {
    if (res.body === null) return;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let end: number;
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const frame: Frame = {};
          for (const line of block.split('\n')) {
            if (line.startsWith(':')) frame.comment = line.slice(1).trim();
            else if (line.startsWith('event:')) frame.event = line.slice(6).trim();
            else if (line.startsWith('data:')) frame.data = JSON.parse(line.slice(5)) as Json;
          }
          frames.push(frame);
        }
      }
    } catch {
      // Aborted by the test.
    }
    ended = true;
  })();
  return {
    status: res.status,
    contentType: res.headers.get('content-type'),
    frames,
    async waitFor(predicate: (f: Frame) => boolean, timeoutMs = 2000): Promise<Frame> {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const found = frames.find(predicate);
        if (found !== undefined) return found;
        if (Date.now() > deadline || ended) throw new Error('Timed out waiting for stream frame');
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
    },
    isEnded: () => ended,
    async close(): Promise<void> {
      ctrl.abort();
      await pump;
    },
  };
}

async function eventually(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error('Condition not met in time');
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function suite(kind: DbKind, skip: boolean): void {
  describe.skipIf(skip)(`timekeeping (${kind})`, () => {
    let t: TestApp | undefined;
    const streams: { close(): Promise<void> }[] = [];
    afterEach(async () => {
      for (const s of streams.splice(0)) await s.close();
      await t?.cleanup();
      t = undefined;
    });

    const setup = async (deps: { sseHeartbeatMs?: number } = {}) => {
      t = await createTestApp(kind, {}, deps);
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
      const stranger = await mkUser('stranger@example.org', ['timekeeper']);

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
        return { status: res.statusCode, json: () => res.json<Json>(), body: res.body };
      };

      const createEvent = async (overrides: Record<string, unknown> = {}) => {
        const res = await call('POST', '/api/events', org.cookie, {
          name: 'Time trial',
          date: '2024-06-15',
          location: 'Town',
          registrationDeadline: tt.clock.time + DAY,
          registrationOpen: true,
          ...overrides,
        });
        expect(res.status).toBe(201);
        const event = res.json().event as Json;
        const granted = await call(
          'PUT',
          `/api/events/${event['id']}/grants/${keeper.id}`,
          org.cookie,
        );
        expect(granted.status).toBe(204);
        return event;
      };

      /** Registers participants with start numbers 1..count. */
      const addRegistrations = async (eventId: string, count: number) => {
        const ids: string[] = [];
        for (let n = 1; n <= count; n++) {
          const res = await call('POST', `/api/events/${eventId}/registrations`, org.cookie, {
            firstName: `First${n}`,
            lastName: `Last${n}`,
            birthDate: '1990-01-01',
            gender: 'male',
            contact: `p${n}@example.org`,
            consent: true,
          });
          expect(res.status).toBe(201);
          const id = res.json().registration.id as string;
          const patched = await call(
            'PATCH',
            `/api/events/${eventId}/registrations/${id}`,
            org.cookie,
            { startNumber: n },
          );
          expect(patched.status).toBe(200);
          ids.push(id);
        }
        return ids;
      };

      const upload = (eventId: string, records: unknown[], cookie = keeper.cookie) =>
        call('POST', `/api/events/${eventId}/time-records`, cookie, { records });

      /** An online record corrected by a measured offset. */
      const rec = (id: string, extra: Record<string, unknown> = {}) => ({
        recordIdentifier: id,
        type: 'start',
        source: 'online',
        deviceTapMs: T0,
        appliedOffsetMs: 0,
        offsetUncertaintyMs: 5,
        ...extra,
      });

      const results = async (eventId: string) =>
        (await tt.db.all<Json>('SELECT * FROM results WHERE event_id = ?', [eventId])).map((r) => ({
          registrationId: r['registration_id'] as string,
          elapsedMsFull: r['elapsed_ms_full'] === null ? undefined : Number(r['elapsed_ms_full']),
          elapsedTruncatedMs:
            r['elapsed_truncated_ms'] === null ? undefined : Number(r['elapsed_truncated_ms']),
          overallRank: r['overall_rank'] === null ? undefined : Number(r['overall_rank']),
          ageGroupRank: r['age_group_rank'] === null ? undefined : Number(r['age_group_rank']),
          status: r['status'] as string,
        }));

      const listen = async () => {
        await tt.app.listen({ port: 0, host: '127.0.0.1' });
        const { port } = tt.app.server.address() as AddressInfo;
        return `http://127.0.0.1:${port}`;
      };
      const stream = async (base: string, eventId: string, cookie: string) => {
        const s = await openStream(`${base}/api/events/${eventId}/stream`, cookie);
        streams.push(s);
        return s;
      };

      return {
        tt,
        admin,
        org,
        other,
        keeper,
        stranger,
        call,
        createEvent,
        addRegistrations,
        upload,
        rec,
        results,
        listen,
        stream,
      };
    };

    describe('ingestion (Req 5.1-5.3, 5.10, 18.2, 18.6, 18.12)', () => {
      it('stores effective time, raw device values, station and server receive time', async () => {
        const { createEvent, addRegistrations, upload, rec, call, tt, keeper } = await setup();
        const event = await createEvent();
        const [reg] = await addRegistrations(event['id'], 1);
        tt.clock.advance(5000);
        const res = await upload(event['id'], [
          rec('r-1', {
            deviceTapMs: T0 + 1000,
            appliedOffsetMs: -250,
            offsetUncertaintyMs: 12,
            stationId: 'station-a',
            stationName: 'Finish line',
            startNumber: 1,
          }),
          // No measurement succeeded: offset 0, flagged uncorrected (Req 18.14).
          {
            recordIdentifier: 'r-2',
            type: 'finish',
            source: 'offline',
            deviceTapMs: T0 + 61_234,
            startNumber: 1,
          },
        ]);
        expect(res.status).toBe(200);
        expect(res.json()).toMatchObject({ stored: 2, duplicates: 0, discarded: 0 });

        const list = await call('GET', `/api/events/${event['id']}/time-records`, keeper.cookie);
        const [first, second] = list.json().records as Json[];
        expect(first).toMatchObject({
          recordIdentifier: 'r-1',
          type: 'start',
          registrationId: reg,
          startNumber: 1,
          effectiveTimeMs: T0 + 750,
          deviceTapMs: T0 + 1000,
          appliedOffsetMs: -250,
          offsetUncertaintyMs: 12,
          uncorrected: false,
          stationId: 'station-a',
          source: 'online',
          serverReceivedAt: T0 + 5000,
          flaggedForReview: false,
          deleted: false,
        });
        expect(second).toMatchObject({
          recordIdentifier: 'r-2',
          effectiveTimeMs: T0 + 61_234,
          appliedOffsetMs: 0,
          uncorrected: true,
          source: 'offline',
        });
        const stations = await tt.db.all<Json>('SELECT * FROM stations');
        expect(stations).toEqual([{ id: 'station-a', event_id: event['id'], name: 'Finish line' }]);
      });

      it('is idempotent by record identifier, also within a batch (Req 18.12, 18.13)', async () => {
        const { createEvent, addRegistrations, upload, rec, call, keeper, tt } = await setup();
        const event = await createEvent();
        await addRegistrations(event['id'], 1);
        const batch = [
          rec('a', { startNumber: 1 }),
          rec('b', { type: 'finish', deviceTapMs: T0 + 5000 }),
        ];
        const first = await upload(event['id'], [...batch, rec('a', { deviceTapMs: T0 + 999 })]);
        expect(first.json()).toMatchObject({ stored: 2, duplicates: 1 });
        const replay = await upload(event['id'], batch);
        expect(replay.status).toBe(200);
        expect(replay.json()).toMatchObject({ stored: 0, duplicates: 2 });
        expect(replay.json().results.map((r: Json) => r['status'])).toEqual([
          'duplicate',
          'duplicate',
        ]);
        const list = (
          await call('GET', `/api/events/${event['id']}/time-records`, keeper.cookie)
        ).json().records as Json[];
        expect(list).toHaveLength(2);
        // The stored record is unchanged by the conflicting repeat.
        expect(list.find((r) => r['recordIdentifier'] === 'a')?.['deviceTapMs']).toBe(T0);
        expect(await tt.db.all('SELECT id FROM time_records')).toHaveLength(2);
      });

      it('stores unassigned records, links transponders and flags records above the maximum', async () => {
        const { createEvent, addRegistrations, upload, rec, call, keeper, org } = await setup();
        const event = await createEvent({ transponderIntervalMs: 2000 });
        const [reg1] = await addRegistrations(event['id'], 2);
        const chip = await call(
          'PATCH',
          `/api/events/${event['id']}/registrations/${reg1}`,
          org.cookie,
          { transponderCode: 'CHIP-1' },
        );
        expect(chip.status).toBe(200);

        const res = await upload(event['id'], [
          rec('s1', { startNumber: 1 }),
          rec('s1-again', { startNumber: 1, deviceTapMs: T0 + 10 }), // exceeds max 1 (Req 16.7)
          rec('unknown', { startNumber: 99 }),
          rec('empty', { type: 'finish' }),
          rec('chip-a', { type: 'finish', source: 'transponder', transponderCode: 'CHIP-1' }),
          rec('chip-b', {
            type: 'finish',
            source: 'transponder',
            transponderCode: 'CHIP-1',
            deviceTapMs: T0 + 500,
          }), // within the read interval: discarded (Req 17.14)
          rec('chip-x', {
            type: 'finish',
            source: 'transponder',
            transponderCode: 'NOBODY',
            deviceTapMs: T0 + 9000,
          }),
        ]);
        expect(res.json()).toMatchObject({ stored: 6, duplicates: 0, discarded: 1 });
        const statuses = Object.fromEntries(
          (res.json().results as Json[]).map((r) => [r['recordIdentifier'], r['status']]),
        );
        expect(statuses['chip-b']).toBe('discarded');

        const records = (
          await call('GET', `/api/events/${event['id']}/time-records`, keeper.cookie)
        ).json().records as Json[];
        const byId = Object.fromEntries(records.map((r) => [r['recordIdentifier'], r]));
        expect(byId['s1'].flaggedForReview).toBe(false);
        expect(byId['s1-again'].flaggedForReview).toBe(true);
        expect(byId['unknown'].registrationId).toBeUndefined();
        expect(byId['empty'].registrationId).toBeUndefined();
        expect(byId['chip-a'].registrationId).toBe(reg1);
        expect(byId['chip-x']).toMatchObject({ transponderCode: 'NOBODY' });
        expect(byId['chip-x'].registrationId).toBeUndefined();
        expect(byId['chip-b']).toBeUndefined();

        const flagged = await call(
          'GET',
          `/api/events/${event['id']}/time-records?flagged=true`,
          keeper.cookie,
        );
        expect(flagged.json().records.map((r: Json) => r['recordIdentifier'])).toEqual([
          's1-again',
        ]);
        const unassigned = await call(
          'GET',
          `/api/events/${event['id']}/time-records?unassigned=true`,
          keeper.cookie,
        );
        expect(unassigned.json().records).toHaveLength(3);
      });

      it('flags transponder reads whose code length differs from the reader setting', async () => {
        const { createEvent, upload, rec, call, keeper } = await setup();
        const event = await createEvent({ transponderCodeLength: 8 });
        const res = await upload(event['id'], [
          rec('ok', { type: 'finish', source: 'transponder', transponderCode: 'ABCD1234' }),
          rec('short', {
            type: 'finish',
            source: 'transponder',
            transponderCode: 'ABCD',
            deviceTapMs: T0 + 9000,
          }),
        ]);
        expect(res.json()).toMatchObject({ stored: 2 });
        const records = (
          await call('GET', `/api/events/${event['id']}/time-records`, keeper.cookie)
        ).json().records as Json[];
        const byId = Object.fromEntries(records.map((r) => [r['recordIdentifier'], r]));
        expect(byId['ok'].flaggedForReview).toBe(false);
        expect(byId['short'].flaggedForReview).toBe(true);
      });

      it('enforces roles and event grants (Req 10.8)', async () => {
        const { createEvent, upload, rec, call, stranger, other, org, admin } = await setup();
        const event = await createEvent();
        const url = `/api/events/${event['id']}/time-records`;
        expect((await call('POST', url, undefined, { records: [rec('x')] })).status).toBe(401);
        expect((await upload(event['id'], [rec('x')], stranger.cookie)).status).toBe(403);
        expect((await upload(event['id'], [rec('x')], other.cookie)).status).toBe(403);
        expect((await call('GET', url, stranger.cookie)).status).toBe(403);
        expect((await upload(event['id'], [rec('x1')], org.cookie)).status).toBe(200);
        expect((await upload(event['id'], [rec('x2')], admin)).status).toBe(200);
        expect((await call('GET', '/api/events/missing/time-records', admin)).status).toBe(404);
        // Validation names the invalid field.
        const bad = await upload(event['id'], [{ recordIdentifier: '', type: 'lap' }]);
        expect(bad.status).toBe(400);
        expect((await upload(event['id'], [])).status).toBe(400);
      });
    });

    describe('corrections, assignment and status (Req 5.3, 5.5, 5.8)', () => {
      it('corrects, assigns and deletes records with audit entries and updated results', async () => {
        const { createEvent, addRegistrations, upload, rec, call, keeper, results, tt } =
          await setup();
        const event = await createEvent({ timeResolution: 'seconds' });
        const [reg1, reg2] = await addRegistrations(event['id'], 2);
        await upload(event['id'], [
          rec('s1', { startNumber: 1 }),
          rec('f1', { type: 'finish', deviceTapMs: T0 + 61_999 }),
          rec('s2', { startNumber: 2 }),
          rec('f2', { type: 'finish', deviceTapMs: T0 + 70_000, startNumber: 2 }),
        ]);
        const base = `/api/events/${event['id']}/time-records`;
        const all = (await call('GET', base, keeper.cookie)).json().records as Json[];
        const f1 = all.find((r) => r['recordIdentifier'] === 'f1') as Json;
        expect(f1['registrationId']).toBeUndefined();

        // Assign the unassigned finish by start number (Req 5.3).
        const assigned = await call('POST', `${base}/${f1['id']}/assign`, keeper.cookie, {
          startNumber: 1,
        });
        expect(assigned.status).toBe(200);
        expect(assigned.json().record).toMatchObject({ registrationId: reg1, startNumber: 1 });
        expect((await call('POST', `${base}/${f1['id']}/assign`, keeper.cookie, {})).status).toBe(
          400,
        );
        expect(
          (await call('POST', `${base}/${f1['id']}/assign`, keeper.cookie, { startNumber: 42 }))
            .status,
        ).toBe(404);
        // 61.999 s truncates to 61 s at the seconds resolution (Req 19.4).
        let rows = await results(event['id']);
        expect(rows.find((r) => r.registrationId === reg1)).toMatchObject({
          elapsedMsFull: 61_999,
          elapsedTruncatedMs: 61_000,
          overallRank: 1,
          status: 'ok',
        });
        expect(rows.find((r) => r.registrationId === reg2)).toMatchObject({
          elapsedTruncatedMs: 70_000,
          overallRank: 2,
        });

        // Correct a time: the previous value is audited (Req 5.5).
        const corrected = await call('PATCH', `${base}/${f1['id']}`, keeper.cookie, {
          effectiveTimeMs: T0 + 80_000,
        });
        expect(corrected.json().record.effectiveTimeMs).toBe(T0 + 80_000);
        expect(corrected.json().record.deviceTapMs).toBe(T0 + 61_999);
        rows = await results(event['id']);
        expect(rows.find((r) => r.registrationId === reg1)).toMatchObject({
          elapsedTruncatedMs: 80_000,
          overallRank: 2,
        });
        const audit = await tt.db.all<Json>(
          "SELECT * FROM audit_entries WHERE entity = 'time_record' AND entity_id = ? ORDER BY changed_at, id",
          [f1['id']],
        );
        expect(audit.map((a) => a['action']).sort()).toEqual([
          'time_record.assign',
          'time_record.correct',
        ]);
        const correction = audit.find((a) => a['action'] === 'time_record.correct') as Json;
        expect(JSON.parse(correction['previous_value'] as string)).toMatchObject({
          effectiveTimeMs: T0 + 61_999,
        });
        expect(correction['user_id']).toBe(keeper.id);

        // Soft delete: kept, audited, excluded from results; repeating changes nothing.
        const del = await call('DELETE', `${base}/${f1['id']}`, keeper.cookie);
        expect(del.json().record.deleted).toBe(true);
        expect((await call('DELETE', `${base}/${f1['id']}`, keeper.cookie)).status).toBe(200);
        const deletions = await tt.db.all(
          "SELECT id FROM audit_entries WHERE action = 'time_record.delete'",
        );
        expect(deletions).toHaveLength(1);
        expect(
          (await call('GET', base, keeper.cookie)).json().records.map((r: Json) => r['id']),
        ).not.toContain(f1['id']);
        expect(
          (await call('GET', `${base}?includeDeleted=true`, keeper.cookie))
            .json()
            .records.map((r: Json) => r['id']),
        ).toContain(f1['id']);
        expect(
          (await call('PATCH', `${base}/${f1['id']}`, keeper.cookie, { flaggedForReview: true }))
            .status,
        ).toBe(409);
        rows = await results(event['id']);
        expect(rows.find((r) => r.registrationId === reg1)).toMatchObject({ status: 'ok' });
        expect(rows.find((r) => r.registrationId === reg1)?.elapsedMsFull).toBeUndefined();
        expect((await call('DELETE', `${base}/nope`, keeper.cookie)).status).toBe(404);
      });

      it('marks DNS, DNF and DSQ, excludes them from the ranking and keeps the status', async () => {
        const { createEvent, addRegistrations, upload, rec, call, keeper, results, stranger } =
          await setup();
        const event = await createEvent();
        const [reg1, reg2] = await addRegistrations(event['id'], 2);
        await upload(event['id'], [
          rec('s1', { startNumber: 1 }),
          rec('f1', { type: 'finish', deviceTapMs: T0 + 60_000, startNumber: 1 }),
          rec('s2', { startNumber: 2 }),
          rec('f2', { type: 'finish', deviceTapMs: T0 + 90_000, startNumber: 2 }),
        ]);
        const url = (id: string) =>
          `/api/events/${event['id']}/registrations/${id}/participation-status`;
        const res = await call('PUT', url(reg1 as string), keeper.cookie, {
          participationStatus: 'DSQ',
        });
        expect(res.status).toBe(200);
        let rows = await results(event['id']);
        expect(rows.find((r) => r.registrationId === reg1)).toMatchObject({
          status: 'DSQ',
          overallRank: undefined,
        });
        expect(rows.find((r) => r.registrationId === reg2)).toMatchObject({ overallRank: 1 });
        expect(
          (await call('PUT', url(reg1 as string), stranger.cookie, { participationStatus: 'ok' }))
            .status,
        ).toBe(403);
        expect(
          (await call('PUT', url('missing'), keeper.cookie, { participationStatus: 'DNF' })).status,
        ).toBe(404);
        expect(
          (await call('PUT', url(reg1 as string), keeper.cookie, { participationStatus: 'late' }))
            .status,
        ).toBe(400);
        await call('PUT', url(reg1 as string), keeper.cookie, { participationStatus: 'ok' });
        rows = await results(event['id']);
        expect(rows.find((r) => r.registrationId === reg1)).toMatchObject({ overallRank: 1 });
      });

      it('marks a finish without a start as incomplete (Req 5.7)', async () => {
        const { createEvent, addRegistrations, upload, rec, results } = await setup();
        const event = await createEvent();
        const [reg1] = await addRegistrations(event['id'], 1);
        await upload(event['id'], [rec('f1', { type: 'finish', startNumber: 1 })]);
        expect((await results(event['id'])).find((r) => r.registrationId === reg1)?.status).toBe(
          'incomplete',
        );
      });
    });

    describe('results recalculation (Req 7.1, 19.7)', () => {
      it('recalculates when the event resolution or the age groups change', async () => {
        const { createEvent, addRegistrations, upload, rec, call, org, results } = await setup();
        const event = await createEvent({ timeResolution: 'milliseconds' });
        const [reg1, reg2] = await addRegistrations(event['id'], 2);
        await upload(event['id'], [
          rec('s1', { startNumber: 1 }),
          rec('f1', { type: 'finish', deviceTapMs: T0 + 60_341, startNumber: 1 }),
          rec('s2', { startNumber: 2 }),
          rec('f2', { type: 'finish', deviceTapMs: T0 + 60_349, startNumber: 2 }),
        ]);
        let rows = await results(event['id']);
        expect(rows.find((r) => r.registrationId === reg1)).toMatchObject({
          elapsedTruncatedMs: 60_341,
          overallRank: 1,
        });
        expect(rows.find((r) => r.registrationId === reg2)).toMatchObject({ overallRank: 2 });

        // Hundredths: both truncate to 60.34 s and tie (Req 19.5, 19.6, 19.7).
        const patched = await call('PATCH', `/api/events/${event['id']}`, org.cookie, {
          timeResolution: 'hundredths',
        });
        expect(patched.status).toBe(200);
        rows = await results(event['id']);
        expect(rows.map((r) => [r.elapsedTruncatedMs, r.overallRank])).toEqual([
          [60_340, 1],
          [60_340, 1],
        ]);
        await call('PATCH', `/api/events/${event['id']}`, org.cookie, {
          timeResolution: 'milliseconds',
        });
        rows = await results(event['id']);
        expect(rows.find((r) => r.registrationId === reg2)).toMatchObject({
          elapsedTruncatedMs: 60_349,
          overallRank: 2,
        });

        // Age group ranks follow age group changes.
        expect(rows.every((r) => r.ageGroupRank === undefined)).toBe(true);
        const group = await call('POST', `/api/events/${event['id']}/age-groups`, org.cookie, {
          name: 'Open',
          genderFilter: 'any',
          minValue: 18,
          maxValue: 99,
        });
        expect(group.status).toBe(201);
        rows = await results(event['id']);
        expect(rows.find((r) => r.registrationId === reg1)?.ageGroupRank).toBe(1);
        expect(rows.find((r) => r.registrationId === reg2)?.ageGroupRank).toBe(2);
        const gid = group.json().ageGroup.id;
        await call('DELETE', `/api/events/${event['id']}/age-groups/${gid}`, org.cookie);
        expect((await results(event['id'])).every((r) => r.ageGroupRank === undefined)).toBe(true);

        // Deleting a registration re-ranks the others.
        const del = await call(
          'DELETE',
          `/api/events/${event['id']}/registrations/${reg1}?confirm=true`,
          org.cookie,
        );
        expect(del.status).toBe(204);
        rows = await results(event['id']);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ registrationId: reg2, overallRank: 1 });
      });

      it('does not use the server receive time (Req 5.11)', async () => {
        const { createEvent, addRegistrations, upload, rec, results, tt } = await setup();
        const event = await createEvent();
        const [reg1] = await addRegistrations(event['id'], 1);
        await upload(event['id'], [rec('s1', { startNumber: 1 })]);
        // The finish arrives ten minutes later but was tapped 45 s after the start.
        tt.clock.advance(10 * 60_000);
        await upload(event['id'], [
          rec('f1', { type: 'finish', deviceTapMs: T0 + 45_000, startNumber: 1 }),
        ]);
        expect((await results(event['id'])).find((r) => r.registrationId === reg1)).toMatchObject({
          elapsedMsFull: 45_000,
        });
      });

      it('uses the scheduled start time unless a start record overrides it (Req 5.4)', async () => {
        const { createEvent, addRegistrations, upload, rec, call, org, results } = await setup();
        const event = await createEvent({ startInterval: 30_000 });
        const [reg1] = await addRegistrations(event['id'], 1);
        await call('PATCH', `/api/events/${event['id']}/registrations/${reg1}`, org.cookie, {
          startTime: T0 + 30_000,
        });
        await upload(event['id'], [
          rec('f1', { type: 'finish', deviceTapMs: T0 + 90_000, startNumber: 1 }),
        ]);
        expect((await results(event['id']))[0]).toMatchObject({
          status: 'ok',
          elapsedMsFull: 60_000,
        });
        await upload(event['id'], [rec('s1', { deviceTapMs: T0 + 31_000, startNumber: 1 })]);
        expect((await results(event['id']))[0]).toMatchObject({ elapsedMsFull: 59_000 });
      });
    });

    describe('concurrency and replay (Req 18.1, 18.12)', () => {
      it('stores concurrent batches from several stations exactly once, also when replayed', async () => {
        const { createEvent, addRegistrations, upload, rec, call, keeper, results } = await setup();
        const event = await createEvent({ maxRecordsPerNumber: 1000 });
        await addRegistrations(event['id'], 3);
        const stations = ['A', 'B', 'C', 'D'];
        const shared = Array.from({ length: 5 }, (_, i) =>
          rec(`shared-${i}`, { deviceTapMs: T0 + i }),
        );
        const batches = stations.map((s, si) => [
          ...Array.from({ length: 20 }, (_, i) =>
            rec(`${s}-${i}`, {
              type: i % 2 === 0 ? 'start' : 'finish',
              deviceTapMs: T0 + 1000 * (si + 1) + i,
              stationId: `station-${s}`,
              stationName: `Station ${s}`,
              startNumber: (i % 3) + 1,
            }),
          ),
          ...shared,
        ]);

        const first = await Promise.all(batches.map((b) => upload(event['id'], b)));
        expect(first.every((r) => r.status === 200)).toBe(true);
        const storedTotal = first.reduce((n, r) => n + (r.json().stored as number), 0);
        const duplicateTotal = first.reduce((n, r) => n + (r.json().duplicates as number), 0);
        expect(storedTotal).toBe(4 * 20 + 5);
        expect(duplicateTotal).toBe(3 * 5);

        const replay = await Promise.all(batches.map((b) => upload(event['id'], b)));
        expect(replay.every((r) => r.status === 200 && r.json().stored === 0)).toBe(true);

        const records = (
          await call('GET', `/api/events/${event['id']}/time-records`, keeper.cookie)
        ).json().records as Json[];
        expect(records).toHaveLength(85);
        expect(new Set(records.map((r) => r['recordIdentifier'])).size).toBe(85);
        expect(new Set(records.map((r) => r['stationId']).filter(Boolean)).size).toBe(4);
        expect((await results(event['id'])).length).toBe(3);
      });
    });

    describe('SSE stream (Req 5.9)', () => {
      it('delivers new, corrected and deleted records to other timekeepers within 2 seconds', async () => {
        const { createEvent, addRegistrations, upload, rec, call, listen, stream, keeper, org } =
          await setup();
        const event = await createEvent();
        await addRegistrations(event['id'], 1);
        const base = await listen();
        const watcher = await stream(base, event['id'], keeper.cookie);
        expect(watcher.status).toBe(200);
        expect(watcher.contentType).toContain('text/event-stream');
        await watcher.waitFor((f) => f.comment === 'connected');

        const started = Date.now();
        const res = await upload(event['id'], [rec('live-1', { startNumber: 1 })], org.cookie);
        expect(res.status).toBe(200);
        const frame = await watcher.waitFor((f) => f.event === 'record.created', 2000);
        expect(Date.now() - started).toBeLessThan(2000);
        expect(frame.data).toMatchObject({
          recordIdentifier: 'live-1',
          startNumber: 1,
          effectiveTimeMs: T0,
        });
        await watcher.waitFor((f) => f.event === 'results.updated');

        // A replay creates nothing new.
        const before = watcher.frames.length;
        await upload(event['id'], [rec('live-1', { startNumber: 1 })]);
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(watcher.frames.length).toBe(before);

        const id = frame.data?.['id'];
        await call('PATCH', `/api/events/${event['id']}/time-records/${id}`, org.cookie, {
          effectiveTimeMs: T0 + 5,
        });
        await watcher.waitFor(
          (f) => f.event === 'record.updated' && f.data?.['effectiveTimeMs'] === T0 + 5,
        );
        await call('DELETE', `/api/events/${event['id']}/time-records/${id}`, org.cookie);
        await watcher.waitFor((f) => f.event === 'record.deleted');

        // Publishing (and unpublishing) also notifies subscribers, so an open scoreboard shows
        // or hides the results without waiting for its next poll (roadmap 2.6).
        const resultsFrames = () =>
          watcher.frames.filter((f) => f.event === 'results.updated').length;
        const beforePublish = resultsFrames();
        await call('POST', `/api/events/${event['id']}/results/publish`, org.cookie);
        await expect.poll(() => resultsFrames()).toBeGreaterThan(beforePublish);
      });

      it('streams only to authorized users and only the subscribed event', async () => {
        const { createEvent, upload, rec, listen, stream, keeper, stranger, call, org } =
          await setup();
        const event = await createEvent();
        const second = await createEvent({ name: 'Other' });
        const base = await listen();
        const url = (id: string) => `${base}/api/events/${id}/stream`;
        expect((await fetch(url(event['id']))).status).toBe(401);
        expect(
          (await fetch(url(event['id']), { headers: { cookie: stranger.cookie } })).status,
        ).toBe(403);
        expect((await call('GET', `/api/events/missing/stream`, org.cookie)).status).toBe(404);

        const watcher = await stream(base, event['id'], keeper.cookie);
        await watcher.waitFor((f) => f.comment === 'connected');
        await upload(second['id'], [rec('elsewhere')]);
        await upload(event['id'], [rec('here')]);
        await watcher.waitFor((f) => f.event === 'record.created');
        expect(
          watcher.frames
            .filter((f) => f.event === 'record.created')
            .map((f) => f.data?.['recordIdentifier']),
        ).toEqual(['here']);
      });

      it('sends heartbeats and cleans up when the client disconnects', async () => {
        const { createEvent, listen, stream, keeper, tt } = await setup({ sseHeartbeatMs: 20 });
        const event = await createEvent();
        const base = await listen();
        const watcher = await stream(base, event['id'], keeper.cookie);
        await watcher.waitFor((f) => f.comment === 'heartbeat');
        expect(tt.bus.subscriberCount(event['id']) as number).toBe(1);
        await watcher.close();
        await eventually(() => tt.bus.subscriberCount(event['id']) === 0);
      });

      it('ends open streams when the server closes', async () => {
        const { createEvent, listen, stream, keeper, tt } = await setup();
        const event = await createEvent();
        const base = await listen();
        const watcher = await stream(base, event['id'], keeper.cookie);
        await watcher.waitFor((f) => f.comment === 'connected');
        await tt.app.close();
        await eventually(() => watcher.isEnded());
      });
    });

    describe('clock offset (Req 18.4)', () => {
      it('returns the server receive and send times to granted users only', async () => {
        const { createEvent, call, keeper, stranger, tt } = await setup();
        const event = await createEvent();
        const url = `/api/events/${event['id']}/clock-offset`;
        const res = await call('POST', url, keeper.cookie);
        expect(res.status).toBe(200);
        expect(res.json()).toEqual({
          serverReceivedMs: tt.clock.time,
          serverSentMs: tt.clock.time,
        });
        expect((await call('POST', url, stranger.cookie)).status).toBe(403);
        expect((await call('POST', url)).status).toBe(401);
      });
    });
  });
}

suite('sqlite', false);
suite('postgres', POSTGRES_URL === undefined);
