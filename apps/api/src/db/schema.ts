/**
 * One logical schema for SQLite and PostgreSQL (Req 11.5, 11.7).
 *
 * Tables are described once as data. DDL for each dialect and the row mapping used by the
 * repositories are both derived from these descriptions, so the two databases cannot drift.
 * All times are integer milliseconds (BIGINT on PostgreSQL); booleans are stored as 0/1;
 * enums are text; JSON values are stored as text.
 */

export type Dialect = 'sqlite' | 'postgres';
export type ColumnType = 'text' | 'int' | 'bool' | 'json';

export interface ColumnSpec {
  /** camelCase field name; the SQL column is the snake_case form. */
  readonly name: string;
  readonly type: ColumnType;
  readonly nullable?: boolean;
  /** Migration that adds this column to an existing table. Such columns must be nullable. */
  readonly addedIn?: string;
}

export interface ForeignKeySpec {
  readonly column: string;
  readonly references: string;
  readonly onDelete: 'cascade' | 'set null';
}

export interface TableSpec {
  readonly name: string;
  readonly columns: readonly ColumnSpec[];
  readonly primaryKey: readonly string[];
  readonly unique?: readonly (readonly string[])[];
  readonly indexes?: readonly (readonly string[])[];
  readonly foreignKeys?: readonly ForeignKeySpec[];
  /** Migration that creates this table. Absent: created by the initial migration. */
  readonly addedIn?: string;
}

const text = (name: string, nullable = false): ColumnSpec => ({ name, type: 'text', nullable });
const int = (name: string, nullable = false): ColumnSpec => ({ name, type: 'int', nullable });
const bool = (name: string, nullable = false): ColumnSpec => ({ name, type: 'bool', nullable });
const json = (name: string, nullable = false): ColumnSpec => ({ name, type: 'json', nullable });

/** Migration adding results display options and certificate images. */
export const RESULTS_MIGRATION = '0002_results_and_certificates';

export const users: TableSpec = {
  name: 'users',
  columns: [
    text('id'),
    text('email'),
    text('displayName'),
    text('passwordHash'),
    json('roles'),
    bool('active'),
    int('failedLoginCount'),
    int('lockedUntil', true),
    int('createdAt'),
  ],
  primaryKey: ['id'],
  unique: [['email']],
};

/** `id` is the SHA-256 of the session token; the token itself is never stored. */
export const sessions: TableSpec = {
  name: 'sessions',
  columns: [text('id'), text('userId'), int('createdAt'), int('lastSeenAt')],
  primaryKey: ['id'],
  indexes: [['userId']],
  foreignKeys: [{ column: 'userId', references: 'users', onDelete: 'cascade' }],
};

/** `id` is the SHA-256 of the reset token (Req 10.9). */
export const passwordResetTokens: TableSpec = {
  name: 'password_reset_tokens',
  columns: [text('id'), text('userId'), int('createdAt'), int('expiresAt'), int('usedAt', true)],
  primaryKey: ['id'],
  indexes: [['userId']],
  foreignKeys: [{ column: 'userId', references: 'users', onDelete: 'cascade' }],
};

export const events: TableSpec = {
  name: 'events',
  columns: [
    text('id'),
    text('ownerId'),
    text('name'),
    text('date'),
    text('location'),
    int('registrationDeadline'),
    int('participantLimit', true),
    bool('registrationOpen'),
    text('type'),
    int('startInterval', true),
    text('ageBasis'),
    text('timeResolution'),
    int('maxRecordsPerNumber', true),
    int('syncThresholdMs'),
    int('transponderIntervalMs', true),
    text('accessPasswordHash', true),
    bool('certificatesEnabled'),
    text('certificateTemplate', true),
    bool('resultsPublished'),
    bool('emailConfirmationEnabled'),
    text('privacyNotice'),
    { ...bool('abbreviateNames', true), addedIn: RESULTS_MIGRATION },
  ],
  primaryKey: ['id'],
  indexes: [['ownerId']],
  foreignKeys: [{ column: 'ownerId', references: 'users', onDelete: 'cascade' }],
};

export const eventGrants: TableSpec = {
  name: 'event_grants',
  columns: [text('userId'), text('eventId'), int('grantedAt')],
  primaryKey: ['userId', 'eventId'],
  indexes: [['eventId']],
  foreignKeys: [
    { column: 'userId', references: 'users', onDelete: 'cascade' },
    { column: 'eventId', references: 'events', onDelete: 'cascade' },
  ],
};

export const ageGroups: TableSpec = {
  name: 'age_groups',
  columns: [
    text('id'),
    text('eventId'),
    text('name'),
    text('genderFilter'),
    int('minValue'),
    int('maxValue'),
  ],
  primaryKey: ['id'],
  indexes: [['eventId']],
  foreignKeys: [{ column: 'eventId', references: 'events', onDelete: 'cascade' }],
};

export const registrations: TableSpec = {
  name: 'registrations',
  columns: [
    text('id'),
    text('eventId'),
    text('firstName'),
    text('lastName'),
    text('birthDate'),
    text('gender'),
    text('contact'),
    int('consentAt', true),
    text('ageGroupId', true),
    text('assignmentStatus'),
    int('startNumber', true),
    int('startTime', true),
    text('transponderCode', true),
    text('participationStatus'),
    bool('anonymized'),
    int('createdAt'),
  ],
  primaryKey: ['id'],
  unique: [
    ['eventId', 'startNumber'],
    ['eventId', 'transponderCode'],
  ],
  indexes: [['eventId']],
  foreignKeys: [
    { column: 'eventId', references: 'events', onDelete: 'cascade' },
    { column: 'ageGroupId', references: 'age_groups', onDelete: 'set null' },
  ],
};

export const stations: TableSpec = {
  name: 'stations',
  columns: [text('id'), text('eventId'), text('name')],
  primaryKey: ['id'],
  indexes: [['eventId']],
  foreignKeys: [{ column: 'eventId', references: 'events', onDelete: 'cascade' }],
};

export const timeRecords: TableSpec = {
  name: 'time_records',
  columns: [
    text('id'),
    text('eventId'),
    text('registrationId', true),
    text('recordIdentifier'),
    text('type'),
    text('stationId', true),
    int('serverReceivedAt'),
    int('effectiveTimeMs'),
    text('source'),
    int('deviceTapMs', true),
    int('appliedOffsetMs', true),
    int('offsetUncertaintyMs', true),
    bool('uncorrected'),
    text('transponderCode', true),
    bool('flaggedForReview'),
    bool('deleted'),
  ],
  primaryKey: ['id'],
  unique: [['eventId', 'recordIdentifier']],
  indexes: [['eventId'], ['registrationId']],
  foreignKeys: [
    { column: 'eventId', references: 'events', onDelete: 'cascade' },
    { column: 'registrationId', references: 'registrations', onDelete: 'set null' },
    { column: 'stationId', references: 'stations', onDelete: 'set null' },
  ],
};

/** Derived, cached results (Req 7.1). Rebuilt from time records at any time. */
export const results: TableSpec = {
  name: 'results',
  columns: [
    text('registrationId'),
    text('eventId'),
    int('elapsedMsFull', true),
    int('elapsedTruncatedMs', true),
    int('overallRank', true),
    int('ageGroupRank', true),
    text('status'),
  ],
  primaryKey: ['registrationId'],
  indexes: [['eventId']],
  foreignKeys: [
    { column: 'registrationId', references: 'registrations', onDelete: 'cascade' },
    { column: 'eventId', references: 'events', onDelete: 'cascade' },
  ],
};

/**
 * Audit trail for corrections, deletions, authentication and administration (Req 5.5, 12.7).
 * No foreign keys: entries must survive deletion of the audited entity.
 */
export const auditEntries: TableSpec = {
  name: 'audit_entries',
  columns: [
    text('id'),
    text('entity'),
    text('entityId'),
    text('action'),
    json('previousValue', true),
    json('details', true),
    text('userId', true),
    int('changedAt'),
  ],
  primaryKey: ['id'],
  indexes: [['entity', 'entityId'], ['changedAt']],
};

/** Logo or background image of an event's certificate template (Req 9.4). data is base64. */
export const certificateImages: TableSpec = {
  name: 'certificate_images',
  columns: [text('eventId'), text('kind'), text('mimeType'), text('data'), int('createdAt')],
  primaryKey: ['eventId'],
  foreignKeys: [{ column: 'eventId', references: 'events', onDelete: 'cascade' }],
  addedIn: RESULTS_MIGRATION,
};

/** Creation order; respects foreign key dependencies. */
export const ALL_TABLES: readonly TableSpec[] = [
  users,
  sessions,
  passwordResetTokens,
  events,
  eventGrants,
  ageGroups,
  registrations,
  stations,
  timeRecords,
  results,
  auditEntries,
  certificateImages,
];

export function snake(name: string): string {
  return name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

function sqlType(type: ColumnType, dialect: Dialect): string {
  switch (type) {
    case 'text':
    case 'json':
      return 'TEXT';
    case 'int':
      return dialect === 'postgres' ? 'BIGINT' : 'INTEGER';
    case 'bool':
      return dialect === 'postgres' ? 'SMALLINT' : 'INTEGER';
  }
}

/** DDL statements (one per entry) creating the table and its indexes. */
export function createTableStatements(table: TableSpec, dialect: Dialect): string[] {
  const cols = table.columns
    .filter((c) => c.addedIn === undefined || table.addedIn !== undefined)
    .map(
      (c) =>
        `${snake(c.name)} ${sqlType(c.type, dialect)}${c.nullable === true ? '' : ' NOT NULL'}`,
    );
  const constraints = [`PRIMARY KEY (${table.primaryKey.map(snake).join(', ')})`];
  for (const u of table.unique ?? []) constraints.push(`UNIQUE (${u.map(snake).join(', ')})`);
  for (const fk of table.foreignKeys ?? []) {
    constraints.push(
      `FOREIGN KEY (${snake(fk.column)}) REFERENCES ${fk.references} (id) ON DELETE ${fk.onDelete.toUpperCase()}`,
    );
  }
  const statements = [`CREATE TABLE ${table.name} (${[...cols, ...constraints].join(', ')})`];
  for (const idx of table.indexes ?? []) {
    const cols2 = idx.map(snake);
    statements.push(
      `CREATE INDEX ${table.name}_${cols2.join('_')}_idx ON ${table.name} (${cols2.join(', ')})`,
    );
  }
  return statements;
}

/** DDL of the schema as created by the initial migration (tables and columns added later excluded). */
export function schemaStatements(dialect: Dialect): string[] {
  return ALL_TABLES.filter((t) => t.addedIn === undefined).flatMap((t) =>
    createTableStatements(t, dialect),
  );
}

/** DDL of the tables and columns that migration `id` adds (see `addedIn`). */
export function migrationStatements(id: string, dialect: Dialect): string[] {
  const statements: string[] = [];
  for (const table of ALL_TABLES) {
    if (table.addedIn === id) {
      statements.push(...createTableStatements(table, dialect));
      continue;
    }
    for (const c of table.columns.filter((col) => col.addedIn === id)) {
      statements.push(
        `ALTER TABLE ${table.name} ADD COLUMN ${snake(c.name)} ${sqlType(c.type, dialect)}`,
      );
    }
  }
  return statements;
}
