import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Event, User } from '@open-timing/shared';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createTestDb,
  openMigratedDatabase,
  POSTGRES_URL,
  type DbKind,
  type TestDb,
} from '../test-helpers.js';
import { openDatabase, toPgPlaceholders, type Database } from './database.js';
import { migrate, MIGRATIONS, type Migration } from './migrations.js';
import { ALL_TABLES } from './schema.js';
import { Store, type RegistrationRow, type TimeRecordRow } from './repositories.js';

const USER: User & { createdAt: number } = {
  id: 'u1',
  email: 'a@example.org',
  displayName: 'A',
  passwordHash: 'hash',
  roles: ['organizer', 'timekeeper'],
  active: true,
  failedLoginCount: 0,
  createdAt: 1,
};

const EVENT: Event = {
  id: 'e1',
  ownerId: 'u1',
  name: 'Time trial',
  date: '2026-06-01',
  location: 'Town',
  registrationDeadline: 1_780_000_000_000,
  registrationOpen: true,
  type: 'individual_time_trial',
  ageBasis: 'event_date',
  timeResolution: 'milliseconds',
  syncThresholdMs: 100,
  certificatesEnabled: true,
  resultsPublished: false,
  emailConfirmationEnabled: false,
  privacyNotice: 'notice',
};

const REGISTRATION: RegistrationRow = {
  id: 'r1',
  eventId: 'e1',
  firstName: 'Ann',
  lastName: 'Rider',
  birthDate: '1990-01-01',
  gender: 'female',
  contact: 'ann@example.org',
  assignmentStatus: 'unassigned',
  participationStatus: 'ok',
  anonymized: false,
  createdAt: 5,
};

const RECORD: TimeRecordRow = {
  id: 't1',
  eventId: 'e1',
  registrationId: 'r1',
  recordIdentifier: 'rec-1',
  type: 'finish',
  serverReceivedAt: 1_780_000_000_123,
  effectiveTimeMs: 1_780_000_000_100,
  source: 'online',
  deviceTapMs: 1_780_000_000_090,
  appliedOffsetMs: 10,
  offsetUncertaintyMs: 4,
  uncorrected: false,
  flaggedForReview: false,
  deleted: false,
};

describe('toPgPlaceholders', () => {
  it('numbers placeholders', () => {
    expect(toPgPlaceholders('a = ? AND b = ?')).toBe('a = $1 AND b = $2');
  });
});

function suite(kind: DbKind, skip: boolean): void {
  describe.skipIf(skip)(`database (${kind})`, () => {
    let testDb: TestDb | undefined;
    let db: Database | undefined;
    afterEach(async () => {
      await db?.close();
      await testDb?.cleanup();
      db = undefined;
      testDb = undefined;
    });

    async function open(migrated = true): Promise<Database> {
      testDb = await createTestDb(kind);
      db = migrated
        ? await openMigratedDatabase(testDb)
        : openDatabase((await import('../config.js')).loadConfig(testDb.env).database);
      return db;
    }

    async function seed(store: Store): Promise<void> {
      await store.repos.users.insert(USER);
      await store.repos.events.insert(EVENT);
      await store.repos.registrations.insert(REGISTRATION);
    }

    it('creates every table and records the migration (Req 11.7)', async () => {
      const d = await open();
      for (const table of ALL_TABLES) {
        await expect(d.all(`SELECT COUNT(*) AS n FROM ${table.name}`)).resolves.toBeDefined();
      }
      const rows = await d.all<{ id: string }>('SELECT id FROM schema_migrations');
      expect(rows.map((r) => r.id)).toEqual(MIGRATIONS.map((m) => m.id));
    });

    it('is idempotent: a second run applies nothing', async () => {
      const d = await open();
      expect(await migrate(d)).toEqual([]);
    });

    it('keeps existing data when newer migrations are applied (Req 11.7)', async () => {
      const d = await open(false);
      const [initial, ...later] = MIGRATIONS as readonly [Migration, ...Migration[]];
      expect(await migrate(d, [initial])).toEqual([initial.id]);

      // Rows as written by the initial schema: later columns such as abbreviate_names do not
      // exist yet, so the repositories (which target the latest schema) cannot be used here.
      await d.run(
        'INSERT INTO users (id, email, display_name, password_hash, roles, active, failed_login_count, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        ['u1', 'a@example.org', 'A', 'hash', '["organizer"]', 1, 0, 1],
      );
      await d.run(
        'INSERT INTO events (id, owner_id, name, date, location, registration_deadline, registration_open, type, age_basis, time_resolution, sync_threshold_ms, certificates_enabled, results_published, email_confirmation_enabled, privacy_notice) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          'e1',
          'u1',
          'Time trial',
          '2026-06-01',
          'Town',
          1_780_000_000_000,
          1,
          'individual_time_trial',
          'event_date',
          'milliseconds',
          100,
          1,
          0,
          0,
          'notice',
        ],
      );
      await d.run(
        'INSERT INTO registrations (id, event_id, first_name, last_name, birth_date, gender, contact, assignment_status, participation_status, anonymized, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          'r1',
          'e1',
          'Ann',
          'Rider',
          '1990-01-01',
          'female',
          'ann@example.org',
          'unassigned',
          'ok',
          0,
          5,
        ],
      );

      const next: Migration = {
        id: '0099_add_note',
        statements: () => ['ALTER TABLE events ADD COLUMN note TEXT'],
      };
      expect(await migrate(d, [initial, ...later, next])).toEqual([
        ...later.map((m) => m.id),
        next.id,
      ]);

      const store = new Store(d);
      const event = await store.repos.events.findById('e1');
      expect(event?.name).toBe('Time trial');
      expect(event?.abbreviateNames ?? false).toBe(false);
      expect((await store.repos.registrations.findById('r1'))?.firstName).toBe('Ann');
    });

    it('rolls back a failed migration completely (Req 11.7)', async () => {
      const d = await open();
      const bad: Migration = {
        id: '0002_bad',
        statements: () => ['CREATE TABLE should_not_exist (id TEXT)', 'THIS IS NOT SQL'],
      };
      await expect(migrate(d, [...MIGRATIONS, bad])).rejects.toThrow();
      await expect(d.all('SELECT * FROM should_not_exist')).rejects.toThrow();
      const ids = (await d.all<{ id: string }>('SELECT id FROM schema_migrations')).map(
        (r) => r.id,
      );
      expect(ids).not.toContain('0002_bad');
    });

    it('round-trips entities with integer milliseconds, booleans, JSON and omitted optionals', async () => {
      const store = new Store(await open());
      await seed(store);
      expect(await store.repos.users.findByEmail('a@example.org')).toEqual(USER);
      expect(await store.repos.events.findById('e1')).toEqual(EVENT);
      expect(await store.repos.registrations.findById('r1')).toEqual(REGISTRATION);
      expect(await store.repos.timeRecords.insertIfAbsent(RECORD)).toBe(true);
      const stored = await store.repos.timeRecords.findById('t1');
      expect(stored).toEqual(RECORD);
      expect(Number.isInteger(stored?.effectiveTimeMs)).toBe(true);
    });

    it('updates fields and clears optional ones with null', async () => {
      const store = new Store(await open());
      await seed(store);
      await store.repos.registrations.update('r1', { startNumber: 7, startTime: 1000 });
      expect((await store.repos.registrations.findById('r1'))?.startNumber).toBe(7);
      await store.repos.registrations.update('r1', { startNumber: null, anonymized: true });
      const r = await store.repos.registrations.findById('r1');
      expect(r?.startNumber).toBeUndefined();
      expect(r?.anonymized).toBe(true);
    });

    it('inserts a time record once per record identifier (Req 18.12)', async () => {
      const store = new Store(await open());
      await seed(store);
      expect(await store.repos.timeRecords.insertIfAbsent(RECORD)).toBe(true);
      expect(
        await store.repos.timeRecords.insertIfAbsent({ ...RECORD, id: 't2', effectiveTimeMs: 5 }),
      ).toBe(false);
      const list = await store.repos.timeRecords.listByEvent('e1');
      expect(list).toHaveLength(1);
      expect(list[0]?.effectiveTimeMs).toBe(RECORD.effectiveTimeMs);
    });

    it('hides deleted time records unless requested', async () => {
      const store = new Store(await open());
      await seed(store);
      await store.repos.timeRecords.insertIfAbsent(RECORD);
      await store.repos.timeRecords.update('t1', { deleted: true });
      expect(await store.repos.timeRecords.listByEvent('e1')).toHaveLength(0);
      expect(
        await store.repos.timeRecords.listByEvent('e1', { includeDeleted: true }),
      ).toHaveLength(1);
    });

    it('commits a transaction and rolls back on error (Req 11.4)', async () => {
      const store = new Store(await open());
      await seed(store);
      await store.transaction(async (repos) => {
        await repos.stations.insert({ id: 's1', eventId: 'e1', name: 'Finish' });
      });
      await expect(
        store.transaction(async (repos) => {
          await repos.stations.insert({ id: 's2', eventId: 'e1', name: 'Start' });
          throw new Error('boom');
        }),
      ).rejects.toThrow('boom');
      expect((await store.repos.stations.listByEvent('e1')).map((s) => s.id)).toEqual(['s1']);
    });

    it('enforces unique start numbers per event and foreign keys', async () => {
      const store = new Store(await open());
      await seed(store);
      await store.repos.registrations.update('r1', { startNumber: 1 });
      await expect(
        store.repos.registrations.insert({ ...REGISTRATION, id: 'r2', startNumber: 1 }),
      ).rejects.toThrow();
      await expect(
        store.repos.registrations.insert({ ...REGISTRATION, id: 'r3', eventId: 'missing' }),
      ).rejects.toThrow();
    });

    it('deleting an event cascades; deleting a registration unlinks its time records', async () => {
      const store = new Store(await open());
      await seed(store);
      await store.repos.timeRecords.insertIfAbsent(RECORD);
      await store.repos.registrations.delete('r1');
      expect((await store.repos.timeRecords.findById('t1'))?.registrationId).toBeUndefined();
      await store.repos.events.delete('e1');
      expect(await store.repos.timeRecords.findById('t1')).toBeUndefined();
    });

    it('replaces cached results per event and grants access idempotently', async () => {
      const store = new Store(await open());
      await seed(store);
      await store.repos.results.replaceForEvent('e1', [
        {
          registrationId: 'r1',
          eventId: 'e1',
          status: 'ok',
          elapsedMsFull: 1234,
          elapsedTruncatedMs: 1230,
          overallRank: 1,
        },
      ]);
      await store.repos.results.replaceForEvent('e1', [
        { registrationId: 'r1', eventId: 'e1', status: 'DNF' },
      ]);
      expect((await store.repos.results.listByEvent('e1')).map((r) => r.status)).toEqual(['DNF']);
      await store.repos.eventGrants.grant('u1', 'e1', 10);
      await store.repos.eventGrants.grant('u1', 'e1', 20);
      expect(await store.repos.eventGrants.listForUser('u1')).toHaveLength(1);
      expect(await store.repos.eventGrants.revoke('u1', 'e1')).toBe(true);
    });

    it('stores and lists audit entries, newest first', async () => {
      const store = new Store(await open());
      await store.repos.audit.append({
        id: 'a1',
        entity: 'user',
        entityId: 'u1',
        action: 'x',
        changedAt: 1,
        details: { k: 1 },
      });
      await store.repos.audit.append({
        id: 'a2',
        entity: 'user',
        entityId: 'u1',
        action: 'y',
        changedAt: 2,
        previousValue: { v: 1 },
      });
      expect((await store.repos.audit.list()).map((a) => a.id)).toEqual(['a2', 'a1']);
      expect((await store.repos.audit.listFor('user', 'u1'))[0]?.details).toEqual({ k: 1 });
    });
  });
}

suite('sqlite', false);
suite('postgres', POSTGRES_URL === undefined);

describe('SQLite file database', () => {
  it('uses WAL mode and a busy timeout (Req 11.5)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ot-db-'));
    const db = openDatabase({ kind: 'sqlite', file: path.join(dir, 'nested', 'test.db') });
    try {
      const mode = await db.all<{ journal_mode: string }>('PRAGMA journal_mode');
      const timeout = await db.all<{ timeout: number }>('PRAGMA busy_timeout');
      expect(mode[0]?.journal_mode).toBe('wal');
      expect(timeout[0]?.timeout).toBeGreaterThanOrEqual(1000);
    } finally {
      await db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serializes interleaved transactions from concurrent callers', async () => {
    const db = openDatabase({ kind: 'sqlite', file: ':memory:' });
    await migrate(db);
    const store = new Store(db);
    await store.repos.users.insert(USER);
    await store.repos.events.insert(EVENT);
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        store.transaction(async (repos) => {
          await repos.stations.insert({ id: `s${i}`, eventId: 'e1', name: `S${i}` });
        }),
      ),
    );
    expect(await store.repos.stations.listByEvent('e1')).toHaveLength(20);
    await db.close();
  });

  it('reports an unreachable database through ping', async () => {
    const db = openDatabase({ kind: 'sqlite', file: ':memory:' });
    expect(await db.ping()).toBe(true);
    await db.close();
    expect(await db.ping()).toBe(false);
  });
});
