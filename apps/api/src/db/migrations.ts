/**
 * Automatic schema migration at startup (Req 11.7).
 * Each pending migration runs in its own transaction together with its bookkeeping row, so a
 * failed migration leaves the schema and the data untouched.
 */
import type { Database, Queryable } from './database.js';
import {
  migrationStatements,
  CERTIFICATE_LAYOUT_MIGRATION,
  EVENT_TEMPLATES_MIGRATION,
  RATE_LIMIT_MIGRATION,
  RESULTS_MIGRATION,
  schemaStatements,
  SERIES_MIGRATION,
  TRANSPONDER_CODE_LENGTH_MIGRATION,
  type Dialect,
} from './schema.js';

export interface Migration {
  /** Unique, sortable identifier, e.g. `0002_add_x`. Never change after release. */
  readonly id: string;
  /** SQL statements for the dialect. One statement per entry. */
  statements(dialect: Dialect): string[];
}

export const MIGRATIONS: readonly Migration[] = [
  { id: '0001_initial', statements: (dialect) => schemaStatements(dialect) },
  {
    id: RESULTS_MIGRATION,
    statements: (dialect) => migrationStatements(RESULTS_MIGRATION, dialect),
  },
  {
    id: SERIES_MIGRATION,
    statements: (dialect) => migrationStatements(SERIES_MIGRATION, dialect),
  },
  {
    id: TRANSPONDER_CODE_LENGTH_MIGRATION,
    statements: (dialect) => migrationStatements(TRANSPONDER_CODE_LENGTH_MIGRATION, dialect),
  },
  {
    id: RATE_LIMIT_MIGRATION,
    statements: (dialect) => migrationStatements(RATE_LIMIT_MIGRATION, dialect),
  },
  {
    id: EVENT_TEMPLATES_MIGRATION,
    statements: (dialect) => migrationStatements(EVENT_TEMPLATES_MIGRATION, dialect),
  },
  {
    id: CERTIFICATE_LAYOUT_MIGRATION,
    statements: (dialect) => migrationStatements(CERTIFICATE_LAYOUT_MIGRATION, dialect),
  },
];

const PG_MIGRATION_LOCK_ID = 727_274;

const MIGRATION_TABLE_DDL =
  'CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT NOT NULL PRIMARY KEY, applied_at BIGINT NOT NULL)';

async function appliedIds(q: Queryable): Promise<Set<string>> {
  const rows = await q.all<{ id: string }>('SELECT id FROM schema_migrations');
  return new Set(rows.map((r) => r.id));
}

/** Ids of the migrations applied to the database, oldest first. */
export async function appliedMigrationIds(db: Database): Promise<string[]> {
  await db.run(MIGRATION_TABLE_DDL);
  const rows = await db.all<{ id: string }>('SELECT id FROM schema_migrations ORDER BY id');
  return rows.map((row) => row.id);
}

/** The migrations the database does not have yet, in application order (best effort). */
export async function pendingMigrations(
  db: Database,
  migrations: readonly Migration[] = MIGRATIONS,
): Promise<Migration[]> {
  const applied = new Set(await appliedMigrationIds(db));
  return [...migrations]
    .sort((a, b) => a.id.localeCompare(b.id))
    .filter((migration) => !applied.has(migration.id));
}

/** Applies all pending migrations. Returns the identifiers applied by this call. */
export async function migrate(
  db: Database,
  migrations: readonly Migration[] = MIGRATIONS,
  now: () => number = Date.now,
): Promise<string[]> {
  await db.run(MIGRATION_TABLE_DDL);
  const sorted = [...migrations].sort((a, b) => a.id.localeCompare(b.id));
  const ids = new Set<string>();
  for (const m of sorted) {
    if (ids.has(m.id)) throw new Error(`Duplicate migration id ${m.id}`);
    ids.add(m.id);
  }
  const applied: string[] = [];
  for (const migration of sorted) {
    await db.transaction(async (tx) => {
      // Serialize concurrent starters on PostgreSQL; released at commit.
      if (tx.dialect === 'postgres') {
        await tx.run('SELECT pg_advisory_xact_lock(?)', [PG_MIGRATION_LOCK_ID]);
      }
      if ((await appliedIds(tx)).has(migration.id)) return;
      for (const statement of migration.statements(tx.dialect)) await tx.run(statement);
      await tx.run('INSERT INTO schema_migrations (id, applied_at) VALUES (?, ?)', [
        migration.id,
        now(),
      ]);
      applied.push(migration.id);
    });
  }
  return applied;
}
