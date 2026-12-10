import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { backupPath, createBackup, listBackups, pruneBackups } from './backup.js';
import { loadConfig } from './config.js';
import { openDatabase } from './db/database.js';
import { appliedMigrationIds, migrate, MIGRATIONS } from './db/migrations.js';
import { createTestDb, openMigratedDatabase, POSTGRES_URL } from './test-helpers.js';

let dir: string | undefined;

function dataDir(): string {
  dir ??= fs.mkdtempSync(path.join(os.tmpdir(), 'open-timing-backup-'));
  return dir;
}

afterEach(() => {
  if (dir !== undefined) fs.rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

const USER_INSERT = `INSERT INTO users (id, email, display_name, password_hash, roles, active, failed_login_count, created_at)
   VALUES (?, ?, ?, ?, ?, 1, 0, 1)`;

describe('database backups', () => {
  it('copies a SQLite database, lists it and prunes old generations', async () => {
    const db = await openMigratedDatabase(await createTestDb('sqlite'));
    try {
      await db.run(USER_INSERT, ['u1', 'a@example.org', 'A', 'hash', '["administrator"]']);
      const first = await createBackup(db, dataDir(), 1000);
      const second = await createBackup(db, dataDir(), 2000);

      expect(first.filename).toMatch(/^open-timing-.*\.sqlite$/);
      expect(first.sizeBytes).toBeGreaterThan(0);
      expect(listBackups(dataDir()).map((backup) => backup.filename)).toEqual([
        second.filename,
        first.filename,
      ]);

      // The copy is a complete database, not just a file with the right name.
      const copy = openDatabase({
        kind: 'sqlite',
        file: backupPath(dataDir(), first.filename) ?? '',
      });
      try {
        expect(await copy.all('SELECT email FROM users')).toEqual([{ email: 'a@example.org' }]);
      } finally {
        await copy.close();
      }

      expect(pruneBackups(dataDir(), 1)).toEqual([first.filename]);
      expect(listBackups(dataDir())).toHaveLength(1);
      expect(backupPath(dataDir(), first.filename)).toBeUndefined();
      expect(backupPath(dataDir(), '../open-timing-x.sqlite')).toBeUndefined();
    } finally {
      await db.close();
    }
  });

  it('backs up an existing database before pending migrations run', async () => {
    const root = dataDir();
    const file = path.join(root, 'open-timing.db');
    const db = openDatabase({ kind: 'sqlite', file });
    try {
      await migrate(db, MIGRATIONS.slice(0, 1));
      await db.run(USER_INSERT, ['u1', 'a@example.org', 'A', 'hash', '["administrator"]']);
    } finally {
      await db.close();
    }

    const app = await buildApp(
      loadConfig({
        DATABASE_URL: `sqlite:${file}`,
        DATA_DIR: root,
        LOG_LEVEL: 'silent',
        WEB_DIST_DIR: path.join(root, 'no-web'),
      }),
    );
    try {
      expect(listBackups(root)).toHaveLength(1);
    } finally {
      await app.close();
    }

    const reopened = openDatabase({ kind: 'sqlite', file });
    try {
      expect(await appliedMigrationIds(reopened)).toContain('0002_results_and_certificates');
    } finally {
      await reopened.close();
    }
  });

  it.skipIf(POSTGRES_URL === undefined)(
    'writes a PostgreSQL JSON snapshot of every table',
    async () => {
      const testDb = await createTestDb('postgres');
      const db = await openMigratedDatabase(testDb);
      try {
        await db.run(USER_INSERT, ['u1', 'pg@example.org', 'A', 'hash', '["administrator"]']);
        const backup = await createBackup(db, dataDir(), 3000);
        expect(backup.format).toBe('json');
        const snapshot = JSON.parse(
          fs.readFileSync(path.join(dataDir(), 'backups', backup.filename), 'utf8'),
        ) as {
          format: string;
          version: number;
          dialect: string;
          migrations: string[];
          tables: Record<string, { email: string }[]>;
        };
        expect(snapshot).toMatchObject({
          format: 'open-timing-backup',
          version: 1,
          dialect: 'postgres',
        });
        expect(snapshot.migrations).toContain('0001_initial');
        expect(snapshot.tables.users).toHaveLength(1);
        expect(snapshot.tables.users?.[0]?.email).toBe('pg@example.org');
      } finally {
        await db.close();
        await testDb.cleanup();
      }
    },
  );
});
