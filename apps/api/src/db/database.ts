/**
 * Database access for SQLite (default, WAL mode, busy timeout) and PostgreSQL.
 * Both implementations expose the same async interface; SQL uses `?` placeholders.
 */
import fs from 'node:fs';
import path from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import pg from 'pg';
import type { DatabaseConfig } from '../config.js';
import type { Dialect } from './schema.js';

export type SqlParam = string | number | null;

export interface Queryable {
  readonly dialect: Dialect;
  /** Runs a query and returns all rows. */
  all<T = Record<string, unknown>>(sql: string, params?: readonly SqlParam[]): Promise<T[]>;
  /** Runs a statement and returns the number of affected rows. */
  run(sql: string, params?: readonly SqlParam[]): Promise<number>;
}

export interface Database extends Queryable {
  /**
   * Runs `fn` in a transaction: commit when it resolves, roll back when it throws.
   * Only use the `tx` handle inside `fn`; calling the database itself would not take part
   * in the transaction.
   */
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  /** Resolves true when the database answers a trivial query. Never throws. */
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

export const SQLITE_BUSY_TIMEOUT_MS = 5000;

class SqliteDatabase implements Database {
  readonly dialect = 'sqlite' as const;
  private readonly db: BetterSqlite3.Database;
  /** Serializes access: one connection, async callers. */
  private tail: Promise<unknown> = Promise.resolve();

  constructor(file: string) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new BetterSqlite3(file);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma(`busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS}`);
    this.db.pragma('synchronous = NORMAL');
    this.db.pragma('foreign_keys = ON');
  }

  /** Reads a pragma value, for tests and diagnostics. */
  pragma(name: string): unknown {
    return this.db.pragma(name, { simple: true });
  }

  private lock<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.tail.then(fn, fn);
    this.tail = result.catch(() => undefined);
    return result;
  }

  private direct: Queryable = {
    dialect: 'sqlite',
    all: <T>(sql: string, params: readonly SqlParam[] = []) =>
      Promise.resolve(this.db.prepare(sql).all(...params) as T[]),
    run: (sql: string, params: readonly SqlParam[] = []) =>
      Promise.resolve(this.db.prepare(sql).run(...params).changes),
  };

  all<T = Record<string, unknown>>(sql: string, params: readonly SqlParam[] = []): Promise<T[]> {
    return this.lock(() => this.direct.all<T>(sql, params));
  }

  run(sql: string, params: readonly SqlParam[] = []): Promise<number> {
    return this.lock(() => this.direct.run(sql, params));
  }

  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    return this.lock(async () => {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(this.direct);
        this.db.exec('COMMIT');
        return result;
      } catch (err) {
        if (this.db.inTransaction) this.db.exec('ROLLBACK');
        throw err;
      }
    });
  }

  async ping(): Promise<boolean> {
    try {
      await this.all('SELECT 1 AS ok');
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.tail;
    if (this.db.open) this.db.close();
  }
}

/** Converts `?` placeholders to `$1, $2, ...`. Statements here never contain literal `?`. */
export function toPgPlaceholders(sql: string): string {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
}

class PgQueryable implements Queryable {
  readonly dialect = 'postgres' as const;
  constructor(private readonly client: pg.Pool | pg.PoolClient) {}

  async all<T = Record<string, unknown>>(
    sql: string,
    params: readonly SqlParam[] = [],
  ): Promise<T[]> {
    const res = await this.client.query(toPgPlaceholders(sql), [...params]);
    return res.rows as T[];
  }

  async run(sql: string, params: readonly SqlParam[] = []): Promise<number> {
    const res = await this.client.query(toPgPlaceholders(sql), [...params]);
    return res.rowCount ?? 0;
  }
}

class PostgresDatabase extends PgQueryable implements Database {
  constructor(private readonly pool: pg.Pool) {
    super(pool);
  }

  async transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(new PgQueryable(client));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  private closed = false;
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.pool.end();
  }
}

export function openDatabase(config: DatabaseConfig): Database {
  if (config.kind === 'sqlite') return new SqliteDatabase(config.file);
  const pool = new pg.Pool({
    connectionString: config.url,
    // BIGINT columns hold millisecond timestamps; they fit a double exactly.
    types: {
      getTypeParser: ((oid: number, format?: string) =>
        oid === 20
          ? (v: string) => Number(v)
          : pg.types.getTypeParser(oid, format as 'text')) as never,
    },
  });
  pool.on('error', () => {
    // Idle client errors (e.g. server restart) must not crash the process; queries report them.
  });
  return new PostgresDatabase(pool);
}

export type { SqliteDatabase };
