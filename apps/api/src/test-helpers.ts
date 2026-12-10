/** Helpers shared by API tests. Not part of the build output. */
import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import pg from 'pg';
import { buildApp, type AppDeps } from './app.js';
import { EventBus } from './events/event-bus.js';
import { loadConfig, type AppConfig, type Env } from './config.js';
import { openDatabase, type Database } from './db/database.js';
import { migrate } from './db/migrations.js';
import { Store } from './db/repositories.js';
import type { Mailer, MailMessage } from './mailer.js';

export const POSTGRES_URL = process.env['TEST_POSTGRES_URL'];

export class CapturingMailer implements Mailer {
  readonly sent: MailMessage[] = [];
  failWith: Error | undefined;
  send(message: MailMessage): Promise<void> {
    if (this.failWith !== undefined) return Promise.reject(this.failWith);
    this.sent.push(message);
    return Promise.resolve();
  }
  /** The reset token in the most recent email. */
  lastToken(): string {
    const text = this.sent.at(-1)?.text ?? '';
    const match = /token=([A-Za-z0-9_-]+)/.exec(text);
    if (match?.[1] === undefined) throw new Error('No token in last email');
    return match[1];
  }
}

export class TestClock {
  constructor(public time = 1_700_000_000_000) {}
  now = (): number => this.time;
  advance(ms: number): void {
    this.time += ms;
  }
}

export type DbKind = 'sqlite' | 'postgres';

export interface TestDb {
  /** Database URL for configuration. */
  env: Env;
  cleanup(): Promise<void>;
}

/** An isolated database: in-memory SQLite, or a fresh schema in the PostgreSQL test database. */
export async function createTestDb(kind: DbKind): Promise<TestDb> {
  if (kind === 'sqlite')
    return { env: { DATABASE_URL: 'sqlite::memory:' }, cleanup: async () => {} };
  if (POSTGRES_URL === undefined) throw new Error('TEST_POSTGRES_URL is not set');
  const schemaName = `ot_test_${randomBytes(6).toString('hex')}`;
  const admin = new pg.Pool({ connectionString: POSTGRES_URL });
  await admin.query(`CREATE SCHEMA ${schemaName}`);
  const url = new URL(POSTGRES_URL);
  url.searchParams.set('options', `-c search_path=${schemaName}`);
  return {
    env: { DATABASE_URL: url.toString() },
    cleanup: async () => {
      await admin.query(`DROP SCHEMA ${schemaName} CASCADE`);
      await admin.end();
    },
  };
}

export async function openMigratedDatabase(testDb: TestDb): Promise<Database> {
  const db = openDatabase(loadConfig(testDb.env).database);
  await migrate(db);
  return db;
}

export interface TestApp {
  app: FastifyInstance;
  db: Database;
  bus: EventBus;
  config: AppConfig;
  mailer: CapturingMailer;
  clock: TestClock;
  cleanup(): Promise<void>;
}

export async function createTestApp(
  kind: DbKind = 'sqlite',
  env: Env = {},
  deps: Pick<AppDeps, 'sseHeartbeatMs'> = {},
): Promise<TestApp> {
  const testDb = await createTestDb(kind);
  // Backups and other files of the app go to a throwaway directory, never into the repository.
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'open-timing-data-'));
  const config = loadConfig({
    ...testDb.env,
    DATA_DIR: dataDir,
    LOG_LEVEL: 'silent',
    WEB_DIST_DIR: path.join(os.tmpdir(), 'open-timing-no-web-dist'),
    ...env,
  });
  const mailer = new CapturingMailer();
  const clock = new TestClock();
  const db = await openMigratedDatabase(testDb);
  const bus = new EventBus();
  const app = await buildApp(config, {
    store: new Store(db),
    mailer,
    now: clock.now,
    bus,
    ...deps,
  });
  return {
    app,
    bus,
    db,
    config,
    mailer,
    clock,
    cleanup: async () => {
      await app.close();
      await db.close();
      await testDb.cleanup();
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export const ADMIN = {
  email: 'admin@example.org',
  displayName: 'Admin',
  password: 'correct horse battery',
};

/** Creates the first administrator and returns the session cookie header value. */
export async function setupAdmin(t: TestApp): Promise<string> {
  const res = await t.app.inject({ method: 'POST', url: '/api/setup/admin', payload: ADMIN });
  if (res.statusCode !== 201) throw new Error(`setup failed: ${res.statusCode} ${res.body}`);
  return cookieFrom(res.headers['set-cookie']);
}

export function cookieFrom(header: string | string[] | number | undefined): string {
  const first = Array.isArray(header) ? header[0] : header;
  if (typeof first !== 'string') throw new Error('No cookie set');
  return first.split(';')[0] ?? '';
}

/** All inflated content streams of a PDF as text (pdf-lib compresses them). */
export function pdfText(pdf: Buffer): string {
  const parts: string[] = [];
  let from = 0;
  for (;;) {
    const start = pdf.indexOf('stream', from, 'latin1');
    if (start < 0) break;
    const end = pdf.indexOf('endstream', start + 6, 'latin1');
    if (end < 0) break;
    from = end + 9;
    if (pdf.subarray(start - 3, start).toString('latin1') === 'end') continue;
    const body = pdf
      .subarray(start + 6, end)
      .toString('latin1')
      .replace(/^\r?\n/, '');
    try {
      parts.push(inflateSync(Buffer.from(body, 'latin1')).toString('latin1'));
    } catch {
      // Not a deflate stream (an image, say).
    }
  }
  return parts.join('\n');
}

/**
 * Hex form of `text` as pdf-lib writes it into content streams: standard fonts use WinAnsi, which
 * equals Latin-1 for letters such as ü and ß.
 */
export const hexOf = (text: string): string =>
  Buffer.from(text, 'latin1').toString('hex').toUpperCase();

export async function login(t: TestApp, email: string, password: string) {
  return t.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } });
}
