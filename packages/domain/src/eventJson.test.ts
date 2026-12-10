import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  AGE_BASES,
  EVENT_TYPES,
  GENDERS,
  GENDER_FILTERS,
  ASSIGNMENT_STATUSES,
  PARTICIPATION_STATUSES,
  RECORD_SOURCES,
  RECORD_TYPES,
  TIME_RESOLUTIONS,
} from '@open-timing/shared';
import type { AgeGroup, AuditEntry, Event, Registration, TimeRecord } from '@open-timing/shared';
import { exportEvent, exportEventJson, importEventJson } from './eventJson.js';

const text = fc.string({ unit: 'grapheme', maxLength: 10 });
const id = fc.string({ minLength: 1, maxLength: 8 });
const ms = fc.integer({ min: -1_000_000, max: 4_000_000_000_000 });
const nonNegative = fc.integer({ min: 0, max: 1_000_000 });
const isoDate = fc
  .date({
    min: new Date('1900-01-01T00:00:00Z'),
    max: new Date('2100-12-31T00:00:00Z'),
    noInvalidDate: true,
  })
  .map((d) => d.toISOString().slice(0, 10));

const eventArb: fc.Arbitrary<Event> = fc
  .record(
    {
      id,
      ownerId: id,
      name: text,
      date: isoDate,
      location: text,
      registrationDeadline: ms,
      participantLimit: nonNegative,
      registrationOpen: fc.boolean(),
      type: fc.constantFrom(...EVENT_TYPES),
      startInterval: nonNegative,
      ageBasis: fc.constantFrom(...AGE_BASES),
      timeResolution: fc.constantFrom(...TIME_RESOLUTIONS),
      maxRecordsPerNumber: nonNegative,
      syncThresholdMs: nonNegative,
      transponderIntervalMs: nonNegative,
      transponderCodeLength: fc.integer({ min: 1, max: 100 }),
      certificatesEnabled: fc.boolean(),
      certificateTemplate: text,
      resultsPublished: fc.boolean(),
      emailConfirmationEnabled: fc.boolean(),
      privacyNotice: text,
      abbreviateNames: fc.boolean(),
    },
    {
      requiredKeys: [
        'id',
        'ownerId',
        'name',
        'date',
        'location',
        'registrationDeadline',
        'registrationOpen',
        'type',
        'ageBasis',
        'timeResolution',
        'syncThresholdMs',
        'certificatesEnabled',
        'resultsPublished',
        'emailConfirmationEnabled',
        'privacyNotice',
      ],
    },
  )
  .map((e) => e as Event);

const ageGroupArb = (eventId: string): fc.Arbitrary<AgeGroup> =>
  fc.record({
    id,
    eventId: fc.constant(eventId),
    name: text,
    genderFilter: fc.constantFrom(...GENDER_FILTERS),
    minValue: fc.integer({ min: 0, max: 3000 }),
    maxValue: fc.integer({ min: 0, max: 3000 }),
  });

const registrationArb = (eventId: string): fc.Arbitrary<Registration> =>
  fc
    .record(
      {
        id,
        eventId: fc.constant(eventId),
        firstName: text,
        lastName: text,
        birthDate: isoDate,
        gender: fc.constantFrom(...GENDERS),
        contact: text,
        consentAt: ms,
        ageGroupId: id,
        assignmentStatus: fc.constantFrom(...ASSIGNMENT_STATUSES),
        startNumber: fc.integer({ min: 1, max: 100000 }),
        startTime: ms,
        transponderCode: text,
        participationStatus: fc.constantFrom(...PARTICIPATION_STATUSES),
        anonymized: fc.boolean(),
      },
      {
        requiredKeys: [
          'id',
          'eventId',
          'firstName',
          'lastName',
          'birthDate',
          'gender',
          'contact',
          'assignmentStatus',
          'participationStatus',
          'anonymized',
        ],
      },
    )
    .map((r) => r as Registration);

const auditArb: fc.Arbitrary<AuditEntry> = fc.record({
  entity: text,
  entityId: id,
  previousValue: fc.jsonValue().map((v) => (v === undefined ? null : v)),
  userId: id,
  changedAt: ms,
});

const timeRecordArb = (eventId: string): fc.Arbitrary<TimeRecord> =>
  fc
    .record(
      {
        id,
        eventId: fc.constant(eventId),
        registrationId: id,
        recordIdentifier: id,
        type: fc.constantFrom(...RECORD_TYPES),
        stationId: id,
        serverReceivedAt: ms,
        effectiveTimeMs: ms,
        source: fc.constantFrom(...RECORD_SOURCES),
        deviceTapMs: ms,
        appliedOffsetMs: ms,
        offsetUncertaintyMs: nonNegative,
        uncorrected: fc.boolean(),
        transponderCode: text,
        flaggedForReview: fc.boolean(),
        deleted: fc.boolean(),
        auditTrail: fc.array(auditArb, { maxLength: 3 }),
      },
      {
        requiredKeys: [
          'id',
          'eventId',
          'recordIdentifier',
          'type',
          'serverReceivedAt',
          'effectiveTimeMs',
          'source',
          'uncorrected',
          'flaggedForReview',
          'deleted',
          'auditTrail',
        ],
      },
    )
    .map((r) => r as TimeRecord);

/** Unique ids and recordIdentifiers, which import requires. */
const uniqueBy = <T>(items: T[], key: (t: T) => string): T[] => {
  const seen = new Set<string>();
  return items.filter((i) => !seen.has(key(i)) && seen.add(key(i)));
};

const eventDataArb = eventArb.chain((event) =>
  fc.record({
    event: fc.constant(event),
    ageGroups: fc
      .array(ageGroupArb(event.id), { maxLength: 4 })
      .map((a) => uniqueBy(a, (x) => x.id)),
    registrations: fc
      .array(registrationArb(event.id), { maxLength: 5 })
      .map((a) => uniqueBy(a, (x) => x.id)),
    timeRecords: fc.array(timeRecordArb(event.id), { maxLength: 5 }).map((a) =>
      uniqueBy(
        uniqueBy(a, (x) => x.id),
        (x) => x.recordIdentifier,
      ),
    ),
  }),
);

describe('Event JSON', () => {
  it('rejects bad JSON, unsupported versions, wrong types and mismatched event ids', () => {
    expect(importEventJson('{nope').ok).toBe(false);
    expect(importEventJson([]).ok).toBe(false);
    expect(importEventJson({ formatVersion: 99 }).ok).toBe(false);
    const good = fc.sample(eventDataArb, 1)[0]!;
    const doc = JSON.parse(exportEventJson(good)) as Record<string, Record<string, unknown>>;
    expect(importEventJson(doc).ok).toBe(true);
    expect(importEventJson({ ...doc, event: { ...doc['event'], timeResolution: 'days' } }).ok).toBe(
      false,
    );
    expect(importEventJson({ ...doc, event: { ...doc['event'], name: 5 } }).ok).toBe(false);
    expect(importEventJson({ ...doc, ageGroups: 'x' }).ok).toBe(false);
    const bad = importEventJson({ ...doc, registrations: [{ id: 'r', eventId: 'other' }] });
    expect(bad.ok).toBe(false);
  });

  it('keeps the abbreviated-names display option and accepts exports without it', () => {
    const data = fc.sample(eventDataArb, 1)[0]!;
    const withOption = exportEvent({ ...data, event: { ...data.event, abbreviateNames: true } });
    expect(withOption.event.abbreviateNames).toBe(true);
    const back = importEventJson(JSON.stringify(withOption));
    expect(back.ok && back.data.event.abbreviateNames).toBe(true);

    const { abbreviateNames: _omit, ...without } = data.event;
    void _omit;
    const older = importEventJson(JSON.stringify(exportEvent({ ...data, event: without })));
    expect(older.ok && older.data.event.abbreviateNames).toBe(undefined);
  });

  it('never exports the results access password hash', () => {
    const data = fc.sample(eventDataArb, 1)[0]!;
    const out = exportEventJson({
      ...data,
      event: { ...data.event, accessPasswordHash: 'secret-hash' },
    });
    expect(out).not.toContain('secret-hash');
  });
});

describe('Feature: open-timing, Property 16: Event JSON round-trip', () => {
  it('importing the JSON export of an event and exporting it again yields an equivalent document', () => {
    fc.assert(
      fc.property(eventDataArb, (data) => {
        const json = exportEventJson(data);
        const imported = importEventJson(json);
        expect(imported.ok).toBe(true);
        if (!imported.ok) return;
        const again = exportEventJson(imported.data);
        expect(JSON.parse(again)).toEqual(JSON.parse(json));
        expect(again).toBe(json);
        expect(imported.data).toEqual(exportEvent(data));
        expect(imported.data.formatVersion).toBe(1);
      }),
      { numRuns: 150 },
    );
  });
});
