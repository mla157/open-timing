/**
 * Database backups in `DATA_DIR/backups`, written before a migration changes the schema and
 * downloadable from the operations page (Req 11.7).
 *
 * SQLite uses `VACUUM INTO`: a consistent, compact copy that includes data still in the WAL file.
 * PostgreSQL gets a JSON snapshot of every table plus the applied migrations, since `pg_dump`
 * cannot be assumed to be installed. Old generations are pruned after each backup.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Database } from './db/database.js';
import { ALL_TABLES } from './db/schema.js';
import { appliedMigrationIds } from './db/migrations.js';

export const BACKUP_FILE_PREFIX = 'open-timing-';
export const BACKUP_FILE_PATTERN = /^open-timing-[A-Za-z0-9.-]+\.(sqlite|json)$/;

export type BackupFormat = 'sqlite' | 'json';

export interface BackupInfo {
  filename: string;
  createdAt: number;
  sizeBytes: number;
  format: BackupFormat;
}

export function backupsDir(dataDir: string): string {
  return path.join(dataDir, 'backups');
}

function fileInfo(file: string): BackupInfo {
  const stat = fs.statSync(file);
  return {
    filename: path.basename(file),
    createdAt: stat.mtimeMs,
    sizeBytes: stat.size,
    format: file.endsWith('.json') ? 'json' : 'sqlite',
  };
}

function timestampName(now: number): string {
  // Sortable and safe on every file system (no colons).
  return new Date(now).toISOString().replace(/[:.]/g, '-');
}

/** Writes one backup of the database and returns what was written. */
export async function createBackup(
  db: Database,
  dataDir: string,
  now: number = Date.now(),
): Promise<BackupInfo> {
  const dir = backupsDir(dataDir);
  fs.mkdirSync(dir, { recursive: true });
  const extension = db.dialect === 'postgres' ? 'json' : 'sqlite';
  let filename = `${BACKUP_FILE_PREFIX}${timestampName(now)}.${extension}`;
  for (let n = 1; fs.existsSync(path.join(dir, filename)); n += 1) {
    filename = `${BACKUP_FILE_PREFIX}${timestampName(now)}-${n}.${extension}`;
  }
  const file = path.join(dir, filename);

  if (db.dialect === 'sqlite') {
    // The path is quoted as an SQL string literal (single quotes doubled). It comes from the
    // configuration, never from a request.
    await db.run(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    return fileInfo(file);
  }

  const tables: Record<string, unknown[]> = {};
  for (const table of ALL_TABLES) tables[table.name] = await db.all(`SELECT * FROM ${table.name}`);
  const migrations = await appliedMigrationIds(db);
  const snapshot = {
    format: 'open-timing-backup',
    version: 1,
    dialect: db.dialect,
    createdAt: now,
    migrations,
    tables,
  };
  fs.writeFileSync(file, `${JSON.stringify(snapshot, null, 2)}\n`);
  return fileInfo(file);
}

/** All backups, newest first. Missing directory: no backups. */
export function listBackups(dataDir: string): BackupInfo[] {
  const dir = backupsDir(dataDir);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => BACKUP_FILE_PATTERN.test(name))
    .map((name) => fileInfo(path.join(dir, name)))
    .sort((a, b) => b.filename.localeCompare(a.filename));
}

/** Deletes all but the newest `keep` backups; returns the removed file names. */
export function pruneBackups(dataDir: string, keep: number): string[] {
  if (keep < 0) return [];
  const removed: string[] = [];
  for (const backup of listBackups(dataDir).slice(keep)) {
    fs.rmSync(path.join(backupsDir(dataDir), backup.filename), { force: true });
    removed.push(backup.filename);
  }
  return removed;
}

/**
 * Absolute path of a downloadable backup, or undefined when the name is not a backup file name
 * or does not exist. Rejects path traversal: only a file directly inside the backup directory.
 */
export function backupPath(dataDir: string, filename: string): string | undefined {
  if (!BACKUP_FILE_PATTERN.test(filename)) return undefined;
  const dir = path.resolve(backupsDir(dataDir));
  const file = path.resolve(dir, filename);
  if (!file.startsWith(`${dir}${path.sep}`)) return undefined;
  return fs.existsSync(file) && fs.statSync(file).isFile() ? file : undefined;
}
