/**
 * Transactional repositories for all entities (Req 5.1, 11.4, 19.3).
 *
 * Repositories are created over a `Queryable`: either the database (each call on its own) or a
 * transaction handle (all calls atomic). Use {@link Store.transaction} for multi-step writes.
 * Times are integer milliseconds. Optional entity fields are omitted (not `undefined`/`null`)
 * when absent.
 */
import type {
  AgeGroup,
  AssignmentStatus,
  Event,
  EventGrant,
  EventTemplate,
  Registration,
  Result,
  Series,
  Station,
  TimeRecord,
  User,
} from '@open-timing/shared';
import type { Database, Queryable, SqlParam } from './database.js';
import * as schema from './schema.js';
import { snake, type ColumnSpec, type TableSpec } from './schema.js';

type DbValue = SqlParam | boolean | undefined;
type Patch<Row> = { [K in keyof Row]?: Row[K] | null };
type Where<Row> = { [K in keyof Row]?: Row[K] | null };

function toDb(col: ColumnSpec, value: unknown): SqlParam {
  if (value === undefined || value === null) return null;
  switch (col.type) {
    case 'bool':
      return value === true ? 1 : 0;
    case 'json':
      return JSON.stringify(value);
    default:
      return value as string | number;
  }
}

function fromDb(col: ColumnSpec, value: unknown): unknown {
  switch (col.type) {
    case 'bool':
      return Number(value) === 1;
    case 'json':
      return JSON.parse(value as string) as unknown;
    case 'int':
      return Number(value);
    default:
      return value;
  }
}

/** Generic row mapping and CRUD over one table description. */
class Table<Row extends object> {
  private readonly cols: ReadonlyMap<string, ColumnSpec>;
  constructor(readonly spec: TableSpec) {
    this.cols = new Map(spec.columns.map((c) => [c.name, c]));
  }

  private col(name: string): ColumnSpec {
    const c = this.cols.get(name);
    if (c === undefined) throw new Error(`Unknown column ${this.spec.name}.${name}`);
    return c;
  }

  mapRow(raw: Record<string, unknown>): Row {
    const out: Record<string, unknown> = {};
    for (const c of this.spec.columns) {
      const v = raw[snake(c.name)];
      if (v === null || v === undefined) continue;
      out[c.name] = fromDb(c, v);
    }
    return out as Row;
  }

  private where(where: Where<Row>): { sql: string; params: SqlParam[] } {
    const parts: string[] = [];
    const params: SqlParam[] = [];
    for (const [name, value] of Object.entries(where as Record<string, DbValue>)) {
      if (value === undefined) continue;
      const c = this.col(name);
      if (value === null) parts.push(`${snake(name)} IS NULL`);
      else {
        parts.push(`${snake(name)} = ?`);
        params.push(toDb(c, value));
      }
    }
    return { sql: parts.length > 0 ? ` WHERE ${parts.join(' AND ')}` : '', params };
  }

  async insert(
    q: Queryable,
    row: Row,
    options: { ignoreConflict?: boolean } = {},
  ): Promise<boolean> {
    const values = this.spec.columns.map((c) => toDb(c, (row as Record<string, unknown>)[c.name]));
    const names = this.spec.columns.map((c) => snake(c.name)).join(', ');
    const marks = this.spec.columns.map(() => '?').join(', ');
    const conflict = options.ignoreConflict === true ? ' ON CONFLICT DO NOTHING' : '';
    const changes = await q.run(
      `INSERT INTO ${this.spec.name} (${names}) VALUES (${marks})${conflict}`,
      values,
    );
    return changes > 0;
  }

  /**
   * Inserts the row or, when its primary key exists, overwrites the other columns. One statement
   * (valid on SQLite and PostgreSQL), so concurrent writers cannot collide on the key.
   */
  async upsert(q: Queryable, row: Row): Promise<void> {
    const values = this.spec.columns.map((c) => toDb(c, (row as Record<string, unknown>)[c.name]));
    const names = this.spec.columns.map((c) => snake(c.name));
    const key = this.spec.primaryKey.map(snake);
    const updates = names.filter((n) => !key.includes(n)).map((n) => `${n} = excluded.${n}`);
    const action = updates.length > 0 ? `DO UPDATE SET ${updates.join(', ')}` : 'DO NOTHING';
    await q.run(
      `INSERT INTO ${this.spec.name} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')}) ` +
        `ON CONFLICT (${key.join(', ')}) ${action}`,
      values,
    );
  }

  async select(
    q: Queryable,
    where: Where<Row> = {},
    options: { orderBy?: string; limit?: number; offset?: number } = {},
  ): Promise<Row[]> {
    const w = this.where(where);
    let sql = `SELECT * FROM ${this.spec.name}${w.sql}`;
    if (options.orderBy !== undefined) sql += ` ORDER BY ${options.orderBy}`;
    const params = [...w.params];
    if (options.limit !== undefined) {
      sql += ' LIMIT ?';
      params.push(options.limit);
      if (options.offset !== undefined) {
        sql += ' OFFSET ?';
        params.push(options.offset);
      }
    }
    return (await q.all(sql, params)).map((r) => this.mapRow(r));
  }

  async first(q: Queryable, where: Where<Row>): Promise<Row | undefined> {
    return (await this.select(q, where, { limit: 1 }))[0];
  }

  async update(q: Queryable, where: Where<Row>, patch: Patch<Row>): Promise<number> {
    const sets: string[] = [];
    const params: SqlParam[] = [];
    for (const [name, value] of Object.entries(patch as Record<string, unknown>)) {
      if (value === undefined) continue;
      sets.push(`${snake(name)} = ?`);
      params.push(toDb(this.col(name), value));
    }
    if (sets.length === 0) return 0;
    const w = this.where(where);
    return q.run(`UPDATE ${this.spec.name} SET ${sets.join(', ')}${w.sql}`, [
      ...params,
      ...w.params,
    ]);
  }

  async delete(q: Queryable, where: Where<Row>): Promise<number> {
    const w = this.where(where);
    return q.run(`DELETE FROM ${this.spec.name}${w.sql}`, w.params);
  }

  async count(q: Queryable, where: Where<Row> = {}): Promise<number> {
    const w = this.where(where);
    const rows = await q.all<{ n: number | string }>(
      `SELECT COUNT(*) AS n FROM ${this.spec.name}${w.sql}`,
      w.params,
    );
    return Number(rows[0]?.n ?? 0);
  }
}

export type UserRow = User & { createdAt: number };
export interface SessionRow {
  /** SHA-256 of the session token. */
  id: string;
  userId: string;
  createdAt: number;
  lastSeenAt: number;
}
export interface PasswordResetTokenRow {
  /** SHA-256 of the reset token. */
  id: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
  usedAt?: number;
}
export type EventGrantRow = EventGrant & { grantedAt: number };
export type RegistrationRow = Registration & { createdAt: number };
/** Time record without audit entries; read them with `audit.listFor('time_record', id)`. */
export type TimeRecordRow = Omit<TimeRecord, 'auditTrail'>;
export type ResultRow = Result & { eventId: string };
export interface CertificateImageRow {
  eventId: string;
  kind: 'logo' | 'background';
  mimeType: 'image/png' | 'image/jpeg';
  /** Base64 of the image bytes. */
  data: string;
  createdAt: number;
}
export interface AuditRow {
  id: string;
  entity: string;
  entityId: string;
  action: string;
  previousValue?: unknown;
  details?: unknown;
  userId?: string;
  changedAt: number;
}

/** Filters of the audit log listing; every one narrows the entries. */
export interface AuditListOptions {
  limit?: number;
  offset?: number;
  entity?: string;
  action?: string;
  userId?: string;
  /** Entries at or after this time (epoch ms). */
  from?: number;
  /** Entries at or before this time (epoch ms). */
  to?: number;
  /** Free text, matched case-insensitively against action, entity id and the JSON values. */
  q?: string;
}

/** A persisted attempt counter of one limiter key (Req 10.5). */
export interface RateLimitRow {
  key: string;
  /** Timestamps (epoch ms) of the failures still inside the window. */
  failures: number[];
  lockedUntil?: number;
  updatedAt: number;
}

export interface Repositories {
  users: {
    insert(user: UserRow): Promise<void>;
    findById(id: string): Promise<UserRow | undefined>;
    findByEmail(email: string): Promise<UserRow | undefined>;
    list(): Promise<UserRow[]>;
    count(): Promise<number>;
    update(id: string, patch: Patch<UserRow>): Promise<boolean>;
  };
  sessions: {
    insert(session: SessionRow): Promise<void>;
    find(id: string): Promise<SessionRow | undefined>;
    touch(id: string, now: number): Promise<void>;
    delete(id: string): Promise<void>;
    deleteByUser(userId: string): Promise<number>;
    /** All sessions of a user, oldest first. */
    listForUser(userId: string): Promise<SessionRow[]>;
    /** Ends every session of the user except the one identified by `keepId`. */
    deleteOthers(userId: string, keepId: string): Promise<number>;
    deleteIdleBefore(lastSeenBefore: number): Promise<number>;
  };
  passwordResetTokens: {
    insert(token: PasswordResetTokenRow): Promise<void>;
    find(id: string): Promise<PasswordResetTokenRow | undefined>;
    /** Marks the token used if it was unused. True for exactly one caller (single use). */
    consume(id: string, now: number): Promise<boolean>;
    invalidateForUser(userId: string, now: number): Promise<void>;
  };
  events: {
    insert(event: Event): Promise<void>;
    findById(id: string): Promise<Event | undefined>;
    list(): Promise<Event[]>;
    update(id: string, patch: Patch<Event>): Promise<boolean>;
    delete(id: string): Promise<boolean>;
  };
  eventGrants: {
    /** Idempotent. */
    grant(userId: string, eventId: string, now: number): Promise<void>;
    revoke(userId: string, eventId: string): Promise<boolean>;
    listForUser(userId: string): Promise<EventGrantRow[]>;
    listForEvent(eventId: string): Promise<EventGrantRow[]>;
    /** Every grant with the event name, for the role overview (administrators). */
    listAll(): Promise<(EventGrantRow & { eventName: string })[]>;
  };
  ageGroups: {
    insert(ageGroup: AgeGroup): Promise<void>;
    findById(id: string): Promise<AgeGroup | undefined>;
    listByEvent(eventId: string): Promise<AgeGroup[]>;
    update(id: string, patch: Patch<AgeGroup>): Promise<boolean>;
    delete(id: string): Promise<boolean>;
  };
  registrations: {
    insert(registration: RegistrationRow): Promise<void>;
    findById(id: string): Promise<RegistrationRow | undefined>;
    findByTransponder(eventId: string, code: string): Promise<RegistrationRow | undefined>;
    listByEvent(eventId: string): Promise<RegistrationRow[]>;
    countByEvent(eventId: string, assignmentStatus?: AssignmentStatus): Promise<number>;
    update(id: string, patch: Patch<RegistrationRow>): Promise<boolean>;
    delete(id: string): Promise<boolean>;
  };
  stations: {
    insert(station: Station): Promise<void>;
    findById(id: string): Promise<Station | undefined>;
    listByEvent(eventId: string): Promise<Station[]>;
  };
  timeRecords: {
    /** Inserts unless the (event, recordIdentifier) pair exists. True when inserted (Req 18.12). */
    insertIfAbsent(record: TimeRecordRow): Promise<boolean>;
    findById(id: string): Promise<TimeRecordRow | undefined>;
    findByIdentifier(eventId: string, recordIdentifier: string): Promise<TimeRecordRow | undefined>;
    /** Ordered by effective time, then identifier. Deleted records only when requested. */
    listByEvent(eventId: string, options?: { includeDeleted?: boolean }): Promise<TimeRecordRow[]>;
    update(id: string, patch: Patch<TimeRecordRow>): Promise<boolean>;
    /** Removes all records of a registration (Req 4.3). Returns the number removed. */
    deleteByRegistration(registrationId: string): Promise<number>;
  };
  results: {
    /** Replaces all cached results of an event. */
    replaceForEvent(eventId: string, rows: readonly ResultRow[]): Promise<void>;
    listByEvent(eventId: string): Promise<ResultRow[]>;
  };
  certificateImages: {
    /** Replaces the image of the event (one per event). */
    replace(image: CertificateImageRow): Promise<void>;
    find(eventId: string): Promise<CertificateImageRow | undefined>;
    delete(eventId: string): Promise<boolean>;
  };
  series: {
    insert(series: Series): Promise<void>;
    findById(id: string): Promise<Series | undefined>;
    /** By name. */
    list(): Promise<Series[]>;
    update(id: string, patch: Patch<Series>): Promise<boolean>;
    delete(id: string): Promise<boolean>;
  };
  seriesEvents: {
    /** Idempotent. */
    add(seriesId: string, eventId: string): Promise<void>;
    remove(seriesId: string, eventId: string): Promise<boolean>;
    /** Event ids of the series, sorted by id. */
    listEventIds(seriesId: string): Promise<string[]>;
    /** Series ids that contain the event. */
    listSeriesIds(eventId: string): Promise<string[]>;
  };
  audit: {
    append(entry: AuditRow): Promise<void>;
    listFor(entity: string, entityId: string): Promise<AuditRow[]>;
    /** Newest first, with optional filters. */
    list(options?: AuditListOptions): Promise<AuditRow[]>;
  };
  rateLimits: {
    list(): Promise<RateLimitRow[]>;
    upsert(entry: RateLimitRow): Promise<void>;
    delete(key: string): Promise<void>;
    /** Removes entries last changed before `before` whose lockout ended before `now`. */
    deleteStale(before: number, now: number): Promise<number>;
  };
  eventTemplates: {
    insert(template: EventTemplate): Promise<void>;
    findById(id: string): Promise<EventTemplate | undefined>;
    /** Oldest first. */
    listByOwner(ownerId: string): Promise<EventTemplate[]>;
    delete(id: string): Promise<boolean>;
  };
}

export function createRepositories(q: Queryable): Repositories {
  const t = {
    users: new Table<UserRow>(schema.users),
    sessions: new Table<SessionRow>(schema.sessions),
    resets: new Table<PasswordResetTokenRow>(schema.passwordResetTokens),
    events: new Table<Event>(schema.events),
    grants: new Table<EventGrantRow>(schema.eventGrants),
    ageGroups: new Table<AgeGroup>(schema.ageGroups),
    registrations: new Table<RegistrationRow>(schema.registrations),
    stations: new Table<Station>(schema.stations),
    timeRecords: new Table<TimeRecordRow>(schema.timeRecords),
    results: new Table<ResultRow>(schema.results),
    audit: new Table<AuditRow>(schema.auditEntries),
    images: new Table<CertificateImageRow>(schema.certificateImages),
    series: new Table<Series>(schema.series),
    seriesEvents: new Table<{ seriesId: string; eventId: string }>(schema.seriesEvents),
    rateLimits: new Table<RateLimitRow>(schema.rateLimitEntries),
    eventTemplates: new Table<EventTemplate>(schema.eventTemplates),
  };
  const ins = async <R extends object>(table: Table<R>, row: R): Promise<void> => {
    await table.insert(q, row);
  };

  return {
    users: {
      insert: (u) => ins(t.users, u),
      findById: (id) => t.users.first(q, { id }),
      findByEmail: (email) => t.users.first(q, { email }),
      list: () => t.users.select(q, {}, { orderBy: 'created_at, id' }),
      count: () => t.users.count(q),
      update: async (id, patch) => (await t.users.update(q, { id }, patch)) > 0,
    },
    sessions: {
      insert: (s) => ins(t.sessions, s),
      find: (id) => t.sessions.first(q, { id }),
      touch: async (id, now) => {
        await t.sessions.update(q, { id }, { lastSeenAt: now });
      },
      delete: async (id) => {
        await t.sessions.delete(q, { id });
      },
      deleteByUser: (userId) => t.sessions.delete(q, { userId }),
      listForUser: (userId) => t.sessions.select(q, { userId }, { orderBy: 'created_at, id' }),
      deleteOthers: (userId, keepId) =>
        q.run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', [userId, keepId]),
      deleteIdleBefore: (before) => q.run('DELETE FROM sessions WHERE last_seen_at < ?', [before]),
    },
    passwordResetTokens: {
      insert: (r) => ins(t.resets, r),
      find: (id) => t.resets.first(q, { id }),
      consume: async (id, now) =>
        (await q.run(
          'UPDATE password_reset_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL',
          [now, id],
        )) > 0,
      invalidateForUser: async (userId, now) => {
        await q.run(
          'UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL',
          [now, userId],
        );
      },
    },
    events: {
      insert: (e) => ins(t.events, e),
      findById: (id) => t.events.first(q, { id }),
      list: () => t.events.select(q, {}, { orderBy: 'date DESC, id' }),
      update: async (id, patch) => (await t.events.update(q, { id }, patch)) > 0,
      delete: async (id) => (await t.events.delete(q, { id })) > 0,
    },
    eventGrants: {
      grant: async (userId, eventId, now) => {
        await t.grants.insert(q, { userId, eventId, grantedAt: now }, { ignoreConflict: true });
      },
      revoke: async (userId, eventId) => (await t.grants.delete(q, { userId, eventId })) > 0,
      listForUser: (userId) => t.grants.select(q, { userId }, { orderBy: 'granted_at, event_id' }),
      listForEvent: (eventId) =>
        t.grants.select(q, { eventId }, { orderBy: 'granted_at, user_id' }),
      listAll: () =>
        q.all<EventGrantRow & { eventName: string }>(
          `SELECT g.user_id AS "userId", g.event_id AS "eventId", g.granted_at AS "grantedAt",
                  e.name AS "eventName"
             FROM event_grants g
             JOIN events e ON e.id = g.event_id
            ORDER BY e.name, e.id, g.user_id`,
        ),
    },
    ageGroups: {
      insert: (a) => ins(t.ageGroups, a),
      findById: (id) => t.ageGroups.first(q, { id }),
      listByEvent: (eventId) => t.ageGroups.select(q, { eventId }, { orderBy: 'min_value, id' }),
      update: async (id, patch) => (await t.ageGroups.update(q, { id }, patch)) > 0,
      delete: async (id) => (await t.ageGroups.delete(q, { id })) > 0,
    },
    registrations: {
      insert: (r) => ins(t.registrations, r),
      findById: (id) => t.registrations.first(q, { id }),
      findByTransponder: (eventId, transponderCode) =>
        t.registrations.first(q, { eventId, transponderCode }),
      listByEvent: (eventId) =>
        t.registrations.select(q, { eventId }, { orderBy: 'created_at, id' }),
      countByEvent: (eventId, assignmentStatus) =>
        t.registrations.count(q, {
          eventId,
          ...(assignmentStatus !== undefined ? { assignmentStatus } : {}),
        }),
      update: async (id, patch) => (await t.registrations.update(q, { id }, patch)) > 0,
      delete: async (id) => (await t.registrations.delete(q, { id })) > 0,
    },
    stations: {
      insert: (s) => ins(t.stations, s),
      findById: (id) => t.stations.first(q, { id }),
      listByEvent: (eventId) => t.stations.select(q, { eventId }, { orderBy: 'name, id' }),
    },
    timeRecords: {
      insertIfAbsent: (r) => t.timeRecords.insert(q, r, { ignoreConflict: true }),
      findById: (id) => t.timeRecords.first(q, { id }),
      findByIdentifier: (eventId, recordIdentifier) =>
        t.timeRecords.first(q, { eventId, recordIdentifier }),
      listByEvent: (eventId, options = {}) =>
        t.timeRecords.select(
          q,
          options.includeDeleted === true ? { eventId } : { eventId, deleted: false },
          { orderBy: 'effective_time_ms, record_identifier' },
        ),
      update: async (id, patch) => (await t.timeRecords.update(q, { id }, patch)) > 0,
      deleteByRegistration: (registrationId) => t.timeRecords.delete(q, { registrationId }),
    },
    results: {
      replaceForEvent: async (eventId, rows) => {
        await t.results.delete(q, { eventId });
        for (const row of rows) await t.results.insert(q, { ...row, eventId });
      },
      listByEvent: (eventId) => t.results.select(q, { eventId }, { orderBy: 'registration_id' }),
    },
    certificateImages: {
      replace: (image) => t.images.upsert(q, image),
      find: (eventId) => t.images.first(q, { eventId }),
      delete: async (eventId) => (await t.images.delete(q, { eventId })) > 0,
    },
    series: {
      insert: (s) => ins(t.series, s),
      findById: (id) => t.series.first(q, { id }),
      list: () => t.series.select(q, {}, { orderBy: 'name, id' }),
      update: async (id, patch) => (await t.series.update(q, { id }, patch)) > 0,
      delete: async (id) => (await t.series.delete(q, { id })) > 0,
    },
    seriesEvents: {
      add: async (seriesId, eventId) => {
        await t.seriesEvents.insert(q, { seriesId, eventId }, { ignoreConflict: true });
      },
      remove: async (seriesId, eventId) =>
        (await t.seriesEvents.delete(q, { seriesId, eventId })) > 0,
      listEventIds: async (seriesId) =>
        (await t.seriesEvents.select(q, { seriesId }, { orderBy: 'event_id' })).map(
          (r) => r.eventId,
        ),
      listSeriesIds: async (eventId) =>
        (await t.seriesEvents.select(q, { eventId })).map((r) => r.seriesId),
    },
    audit: {
      append: (e) => ins(t.audit, e),
      listFor: (entity, entityId) =>
        t.audit.select(q, { entity, entityId }, { orderBy: 'changed_at, id' }),
      list: async (options = {}) => {
        const conditions: string[] = [];
        const params: SqlParam[] = [];
        const equals = (column: string, value: string | undefined): void => {
          if (value === undefined) return;
          conditions.push(`${column} = ?`);
          params.push(value);
        };
        equals('entity', options.entity);
        equals('action', options.action);
        equals('user_id', options.userId);
        if (options.from !== undefined) {
          conditions.push('changed_at >= ?');
          params.push(options.from);
        }
        if (options.to !== undefined) {
          conditions.push('changed_at <= ?');
          params.push(options.to);
        }
        if (options.q !== undefined && options.q !== '') {
          // `%`, `_` and the escape character itself are literal parts of the search text.
          const like = `%${options.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
          conditions.push(
            "(LOWER(action) LIKE LOWER(?) ESCAPE '\\' OR LOWER(entity_id) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(details, '')) LIKE LOWER(?) ESCAPE '\\' OR LOWER(COALESCE(previous_value, '')) LIKE LOWER(?) ESCAPE '\\')",
          );
          params.push(like, like, like, like);
        }
        const where = conditions.length > 0 ? ` WHERE ${conditions.join(' AND ')}` : '';
        const rows = await q.all(
          `SELECT * FROM audit_entries${where} ORDER BY changed_at DESC, id DESC LIMIT ? OFFSET ?`,
          [...params, options.limit ?? 100, options.offset ?? 0],
        );
        return rows.map((row) => t.audit.mapRow(row));
      },
    },
    rateLimits: {
      list: () => t.rateLimits.select(q, {}, { orderBy: 'updated_at, key' }),
      upsert: (entry) => t.rateLimits.upsert(q, entry),
      delete: async (key) => {
        await t.rateLimits.delete(q, { key });
      },
      deleteStale: (before, now) =>
        q.run(
          'DELETE FROM rate_limit_entries WHERE updated_at < ? AND (locked_until IS NULL OR locked_until < ?)',
          [before, now],
        ),
    },
    eventTemplates: {
      insert: (template) => ins(t.eventTemplates, template),
      findById: (id) => t.eventTemplates.first(q, { id }),
      listByOwner: (ownerId) =>
        t.eventTemplates.select(q, { ownerId }, { orderBy: 'created_at, id' }),
      delete: async (id) => (await t.eventTemplates.delete(q, { id })) > 0,
    },
  };
}

/**
 * A database with its repositories. `repos` runs each call on its own; `transaction` runs a
 * group of calls atomically. For SQLite, writers are serialized on the single connection.
 */
export class Store {
  readonly repos: Repositories;
  constructor(readonly db: Database) {
    this.repos = createRepositories(db);
  }

  transaction<T>(fn: (repos: Repositories) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => fn(createRepositories(tx)));
  }

  close(): Promise<void> {
    return this.db.close();
  }
}
