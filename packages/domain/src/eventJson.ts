import {
  AGE_BASES,
  ASSIGNMENT_STATUSES,
  EVENT_TYPES,
  GENDERS,
  GENDER_FILTERS,
  PARTICIPATION_STATUSES,
  RECORD_SOURCES,
  RECORD_TYPES,
  TIME_RESOLUTIONS,
} from '@open-timing/shared';
import type { AgeGroup, AuditEntry, Event, Registration, TimeRecord } from '@open-timing/shared';

/**
 * Event JSON export format (Req 15.5, 15.6).
 *
 * ```json
 * {
 *   "formatVersion": 1,
 *   "event": { ...Event settings... },
 *   "ageGroups": [ ...AgeGroup... ],
 *   "registrations": [ ...Registration... ],
 *   "timeRecords": [ ...TimeRecord... ]
 * }
 * ```
 *
 * Field names and types follow the shared types. Optional fields are omitted
 * when unset. The results access password hash is never exported. Import
 * rejects unsupported versions, wrong types and unknown enum values, and
 * ignores unknown properties.
 */
export const EVENT_JSON_FORMAT_VERSION = 1;

export type ExportedEvent = Omit<Event, 'accessPasswordHash'>;

export interface EventExport {
  formatVersion: typeof EVENT_JSON_FORMAT_VERSION;
  event: ExportedEvent;
  ageGroups: AgeGroup[];
  registrations: Registration[];
  timeRecords: TimeRecord[];
}

export type EventImportResult = { ok: true; data: EventExport } | { ok: false; errors: string[] };

type Obj = Record<string, unknown>;

/** Builds the export document. Output key order is deterministic. */
export function exportEvent(input: {
  event: Event | ExportedEvent;
  ageGroups: readonly AgeGroup[];
  registrations: readonly Registration[];
  timeRecords: readonly TimeRecord[];
}): EventExport {
  const data = normalize(
    {
      formatVersion: EVENT_JSON_FORMAT_VERSION,
      event: input.event,
      ageGroups: input.ageGroups,
      registrations: input.registrations,
      timeRecords: input.timeRecords,
    },
    [],
  );
  // Validation guarantees the document is importable; throw on programming errors.
  if (!data.ok) throw new Error(`Cannot export invalid event: ${data.errors.join('; ')}`);
  return data.data;
}

/** Serializes the export document to JSON text. */
export function exportEventJson(input: Parameters<typeof exportEvent>[0]): string {
  return JSON.stringify(exportEvent(input), null, 2);
}

/** Parses and validates Event JSON text or an already parsed value. */
export function importEventJson(input: unknown): EventImportResult {
  let value = input;
  if (typeof input === 'string') {
    try {
      value = JSON.parse(input);
    } catch (e) {
      return { ok: false, errors: [`Invalid JSON: ${e instanceof Error ? e.message : String(e)}`] };
    }
  }
  return normalize(value, []);
}

// ---------------------------------------------------------------------------
// Validation. Each reader returns a value built from known keys only.

class Reader {
  readonly errors: string[] = [];
  constructor(
    private readonly o: Obj,
    private readonly path: string,
  ) {}

  private fail(key: string, expected: string): void {
    this.errors.push(`${this.path}.${key}: expected ${expected}`);
  }
  private raw(key: string): unknown {
    return Object.hasOwn(this.o, key) ? this.o[key] : undefined;
  }
  string(key: string): string {
    const v = this.raw(key);
    if (typeof v !== 'string') {
      this.fail(key, 'a string');
      return '';
    }
    return v;
  }
  boolean(key: string): boolean {
    const v = this.raw(key);
    if (typeof v !== 'boolean') {
      this.fail(key, 'a boolean');
      return false;
    }
    return v;
  }
  int(key: string, min?: number): number {
    const v = this.raw(key);
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || (min !== undefined && v < min)) {
      this.fail(key, min === undefined ? 'an integer' : `an integer >= ${min}`);
      return 0;
    }
    return v;
  }
  oneOf<T extends string>(key: string, values: readonly T[]): T {
    const v = this.raw(key);
    if (typeof v !== 'string' || !(values as readonly string[]).includes(v)) {
      this.fail(key, `one of ${values.join(', ')}`);
      return values[0] as T;
    }
    return v as T;
  }
  has(key: string): boolean {
    const v = this.raw(key);
    return v !== undefined && v !== null;
  }
  optString(key: string): string | undefined {
    return this.has(key) ? this.string(key) : undefined;
  }
  optBoolean(key: string): boolean | undefined {
    return this.has(key) ? this.boolean(key) : undefined;
  }
  optInt(key: string, min?: number): number | undefined {
    return this.has(key) ? this.int(key, min) : undefined;
  }
  json(key: string): unknown {
    const v = this.raw(key);
    return v === undefined ? null : v;
  }
  array(key: string): unknown[] {
    const v = this.raw(key);
    if (!Array.isArray(v)) {
      this.fail(key, 'an array');
      return [];
    }
    return v;
  }
  object(key: string): Obj {
    const v = this.raw(key);
    if (typeof v !== 'object' || v === null || Array.isArray(v)) {
      this.fail(key, 'an object');
      return {};
    }
    return v as Obj;
  }
}

const opt = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } =>
  value === undefined ? {} : ({ [key]: value } as { [P in K]?: V });

function isIsoDate(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(2000, mo - 1, d));
  date.setUTCFullYear(y);
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

function readIsoDate(r: Reader, key: string): string {
  const v = r.string(key);
  if (!isIsoDate(v)) r.errors.push(`${key}: expected a date in the form YYYY-MM-DD`);
  return v;
}

function readEvent(o: Obj): { value: ExportedEvent; errors: string[] } {
  const r = new Reader(o, 'event');
  const value: ExportedEvent = {
    id: r.string('id'),
    ownerId: r.string('ownerId'),
    name: r.string('name'),
    date: readIsoDate(r, 'date'),
    location: r.string('location'),
    registrationDeadline: r.int('registrationDeadline'),
    ...opt('participantLimit', r.optInt('participantLimit', 0)),
    registrationOpen: r.boolean('registrationOpen'),
    type: r.oneOf('type', EVENT_TYPES),
    ...opt('startInterval', r.optInt('startInterval', 0)),
    ageBasis: r.oneOf('ageBasis', AGE_BASES),
    timeResolution: r.oneOf('timeResolution', TIME_RESOLUTIONS),
    ...opt('maxRecordsPerNumber', r.optInt('maxRecordsPerNumber', 0)),
    syncThresholdMs: r.int('syncThresholdMs', 0),
    ...opt('transponderIntervalMs', r.optInt('transponderIntervalMs', 0)),
    ...opt('transponderCodeLength', r.optInt('transponderCodeLength', 1)),
    certificatesEnabled: r.boolean('certificatesEnabled'),
    ...opt('certificateTemplate', r.optString('certificateTemplate')),
    resultsPublished: r.boolean('resultsPublished'),
    emailConfirmationEnabled: r.boolean('emailConfirmationEnabled'),
    privacyNotice: r.string('privacyNotice'),
    ...opt('abbreviateNames', r.optBoolean('abbreviateNames')),
  };
  return { value, errors: r.errors };
}

function readAgeGroup(o: Obj, path: string): { value: AgeGroup; errors: string[] } {
  const r = new Reader(o, path);
  const value: AgeGroup = {
    id: r.string('id'),
    eventId: r.string('eventId'),
    name: r.string('name'),
    genderFilter: r.oneOf('genderFilter', GENDER_FILTERS),
    minValue: r.int('minValue'),
    maxValue: r.int('maxValue'),
  };
  return { value, errors: r.errors };
}

function readRegistration(o: Obj, path: string): { value: Registration; errors: string[] } {
  const r = new Reader(o, path);
  const value: Registration = {
    id: r.string('id'),
    eventId: r.string('eventId'),
    firstName: r.string('firstName'),
    lastName: r.string('lastName'),
    birthDate: readIsoDate(r, 'birthDate'),
    gender: r.oneOf('gender', GENDERS),
    contact: r.string('contact'),
    ...opt('consentAt', r.optInt('consentAt')),
    ...opt('ageGroupId', r.optString('ageGroupId')),
    assignmentStatus: r.oneOf('assignmentStatus', ASSIGNMENT_STATUSES),
    ...opt('startNumber', r.optInt('startNumber', 1)),
    ...opt('startTime', r.optInt('startTime')),
    ...opt('transponderCode', r.optString('transponderCode')),
    participationStatus: r.oneOf('participationStatus', PARTICIPATION_STATUSES),
    anonymized: r.boolean('anonymized'),
  };
  return { value, errors: r.errors };
}

function readAudit(o: unknown, path: string, errors: string[]): AuditEntry {
  if (typeof o !== 'object' || o === null || Array.isArray(o)) {
    errors.push(`${path}: expected an object`);
    return { entity: '', entityId: '', previousValue: null, userId: '', changedAt: 0 };
  }
  const r = new Reader(o as Obj, path);
  const value: AuditEntry = {
    entity: r.string('entity'),
    entityId: r.string('entityId'),
    previousValue: r.json('previousValue'),
    userId: r.string('userId'),
    changedAt: r.int('changedAt'),
  };
  errors.push(...r.errors);
  return value;
}

function readTimeRecord(o: Obj, path: string): { value: TimeRecord; errors: string[] } {
  const r = new Reader(o, path);
  const errors: string[] = [];
  const value: TimeRecord = {
    id: r.string('id'),
    eventId: r.string('eventId'),
    ...opt('registrationId', r.optString('registrationId')),
    recordIdentifier: r.string('recordIdentifier'),
    type: r.oneOf('type', RECORD_TYPES),
    ...opt('stationId', r.optString('stationId')),
    serverReceivedAt: r.int('serverReceivedAt'),
    effectiveTimeMs: r.int('effectiveTimeMs'),
    source: r.oneOf('source', RECORD_SOURCES),
    ...opt('deviceTapMs', r.optInt('deviceTapMs')),
    ...opt('appliedOffsetMs', r.optInt('appliedOffsetMs')),
    ...opt('offsetUncertaintyMs', r.optInt('offsetUncertaintyMs', 0)),
    uncorrected: r.boolean('uncorrected'),
    ...opt('transponderCode', r.optString('transponderCode')),
    flaggedForReview: r.boolean('flaggedForReview'),
    deleted: r.boolean('deleted'),
    auditTrail: r
      .array('auditTrail')
      .map((a, i) => readAudit(a, `${path}.auditTrail[${i}]`, errors)),
  };
  return { value, errors: [...r.errors, ...errors] };
}

function normalize(input: unknown, errors: string[]): EventImportResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, errors: ['The document must be a JSON object'] };
  }
  const root = new Reader(input as Obj, 'document');
  const version = (input as Obj)['formatVersion'];
  if (version !== EVENT_JSON_FORMAT_VERSION) {
    return {
      ok: false,
      errors: [
        `Unsupported formatVersion ${JSON.stringify(version)}; supported: ${EVENT_JSON_FORMAT_VERSION}`,
      ],
    };
  }
  const event = readEvent(root.object('event'));
  errors.push(...event.errors);
  const each = <T>(
    key: string,
    read: (o: Obj, path: string) => { value: T; errors: string[] },
  ): T[] =>
    root.array(key).map((item, i) => {
      const path = `${key}[${i}]`;
      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        errors.push(`${path}: expected an object`);
        return read({}, path).value;
      }
      const res = read(item as Obj, path);
      errors.push(...res.errors);
      return res.value;
    });
  const ageGroups = each('ageGroups', readAgeGroup);
  const registrations = each('registrations', readRegistration);
  const timeRecords = each('timeRecords', readTimeRecord);
  errors.push(...root.errors);

  const eventId = event.value.id;
  const check = (kind: string, items: { id: string; eventId: string }[]): void => {
    const seen = new Set<string>();
    for (const [i, it] of items.entries()) {
      if (it.eventId !== eventId) errors.push(`${kind}[${i}].eventId: does not match event.id`);
      if (seen.has(it.id)) errors.push(`${kind}[${i}].id: duplicate id "${it.id}"`);
      seen.add(it.id);
    }
  };
  check('ageGroups', ageGroups);
  check('registrations', registrations);
  check('timeRecords', timeRecords);
  const ids = new Set<string>();
  for (const [i, t] of timeRecords.entries()) {
    if (ids.has(t.recordIdentifier))
      errors.push(`timeRecords[${i}].recordIdentifier: duplicate "${t.recordIdentifier}"`);
    ids.add(t.recordIdentifier);
  }
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    data: {
      formatVersion: EVENT_JSON_FORMAT_VERSION,
      event: event.value,
      ageGroups,
      registrations,
      timeRecords,
    },
  };
}
