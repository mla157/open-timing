/**
 * Automatic schema migration at startup (Req 11.7).
 * Each pending migration runs in its own transaction together with its bookkeeping row, so a
 * failed migration leaves the schema and the data untouched.
 */
import type { Database, Queryable } from './database.js';
import {
  migrationStatements,
  RESULTS_MIGRATION,
  schemaStatements,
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
];

const PG_MIGRATION_LOCK_ID = 727_274;

async function appliedIds(q: Queryable): Promise<Set<string>> {
  const rows = await q.all<{ id: string }>('SELECT id FROM schema_migrations');
  return new Set(rows.map((r) => r.id));
}

/** Applies all pending migrations. Returns the identifiers applied by this call. */
export async function migrate(
  db: Database,
  migrations: readonly Migration[] = MIGRATIONS,
  now: () => number = Date.now,
): Promise<string[]> {
  await db.run(
    'CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT NOT NULL PRIMARY KEY, applied_at BIGINT NOT NULL)',
  );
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
