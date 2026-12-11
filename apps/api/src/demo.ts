/**
 * Demo mode (roadmap 7.1): a shared sandbox instance.
 *
 * `DEMO_MODE=true` seeds two demo accounts and one event with age groups, registrations, a start
 * list, time records and published results. Visitors may sign in as a demo account and reset the
 * data at any time; nothing here is meant to survive. The instance is a playground, never a place
 * for real data - the reset deletes every row of the database.
 */
import { hashPassword } from './auth/passwords.js';
import type { AppContext } from './context.js';
import {
  createRepositories,
  type RegistrationRow,
  type TimeRecordRow,
  type UserRow,
} from './db/repositories.js';
import { ALL_TABLES } from './db/schema.js';
import { recalculateEventResults } from './events/results-service.js';
import { DEFAULT_PRIVACY_NOTICE } from './routes/events.js';
import type { AgeGroup, Event } from '@open-timing/shared';

/** Password of both demo accounts. Shown on the demo page. */
export const DEMO_PASSWORD = 'demo';

export const DEMO_ACCOUNTS = [
  {
    role: 'administrator',
    id: 'demo-admin',
    email: 'admin@demo.open-timing.local',
    displayName: 'Demo Admin',
  },
  {
    role: 'timekeeper',
    id: 'demo-keeper',
    email: 'zeitnahme@demo.open-timing.local',
    displayName: 'Demo Zeitnahme',
  },
] as const;

export type DemoRole = (typeof DEMO_ACCOUNTS)[number]['role'];

export const DEMO_EVENT_ID = 'demo-event';

const DAY = 24 * 60 * 60 * 1000;
const START_INTERVAL_MS = 60_000;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** `YYYY-MM-DD` of a date in local time. */
function isoDate(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** A birth date that makes the person `age` years old on the event date. */
function birthDateFor(eventDate: Date, age: number): string {
  const date = new Date(eventDate);
  date.setFullYear(date.getFullYear() - age);
  date.setDate(date.getDate() - 1);
  return isoDate(date);
}

interface DemoPerson {
  firstName: string;
  lastName: string;
  gender: 'male' | 'female';
  age: number;
  group: 'youth' | 'adults' | 'masters';
  finishMs: number;
}

/** Names and times are made up; the ages only decide the age group. */
const PEOPLE: readonly DemoPerson[] = [
  {
    firstName: 'Lena',
    lastName: 'Hoffmann',
    gender: 'female',
    age: 16,
    group: 'youth',
    finishMs: 1_823_450,
  },
  {
    firstName: 'Jonas',
    lastName: 'Weber',
    gender: 'male',
    age: 17,
    group: 'youth',
    finishMs: 1_754_120,
  },
  {
    firstName: 'Anna',
    lastName: 'Schmidt',
    gender: 'female',
    age: 25,
    group: 'adults',
    finishMs: 2_012_780,
  },
  {
    firstName: 'Max',
    lastName: 'Müller',
    gender: 'male',
    age: 34,
    group: 'adults',
    finishMs: 1_687_330,
  },
  {
    firstName: 'Sofia',
    lastName: 'Becker',
    gender: 'female',
    age: 42,
    group: 'adults',
    finishMs: 1_905_610,
  },
  {
    firstName: 'Klaus',
    lastName: 'Wagner',
    gender: 'male',
    age: 55,
    group: 'masters',
    finishMs: 2_134_090,
  },
  {
    firstName: 'Petra',
    lastName: 'Schulz',
    gender: 'female',
    age: 61,
    group: 'masters',
    finishMs: 1_998_450,
  },
  {
    firstName: 'Heinrich',
    lastName: 'Braun',
    gender: 'male',
    age: 70,
    group: 'masters',
    finishMs: 2_256_720,
  },
];

const AGE_GROUPS = [
  { key: 'youth', id: 'demo-ag-youth', name: 'Jugend', minValue: 0, maxValue: 18 },
  { key: 'adults', id: 'demo-ag-adults', name: 'Erwachsene', minValue: 19, maxValue: 49 },
  { key: 'masters', id: 'demo-ag-masters', name: 'Masters', minValue: 50, maxValue: 120 },
] as const;

/**
 * Creates the demo data. Assumes an empty (or freshly reset) database: the fixed ids would
 * collide with leftover rows otherwise.
 */
export async function seedDemoData(ctx: AppContext): Promise<void> {
  const now = ctx.now();
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  const eventDate = new Date(now + 7 * DAY);
  const firstStart = new Date(eventDate);
  firstStart.setHours(10, 0, 0, 0);

  const users: UserRow[] = DEMO_ACCOUNTS.map((account) => ({
    id: account.id,
    email: account.email,
    displayName: account.displayName,
    passwordHash,
    roles: [account.role],
    active: true,
    failedLoginCount: 0,
    createdAt: now,
  }));

  const event: Event = {
    id: DEMO_EVENT_ID,
    ownerId: DEMO_ACCOUNTS[0].id,
    name: 'Demo-Zeitfahren',
    date: isoDate(eventDate),
    location: 'Bielefeld',
    registrationDeadline: now + 5 * DAY,
    registrationOpen: true,
    type: 'individual_time_trial',
    startInterval: START_INTERVAL_MS,
    ageBasis: 'event_date',
    timeResolution: 'hundredths',
    syncThresholdMs: 2000,
    certificatesEnabled: true,
    resultsPublished: true,
    emailConfirmationEnabled: false,
    privacyNotice: DEFAULT_PRIVACY_NOTICE,
    abbreviateNames: false,
  };

  const groups: AgeGroup[] = AGE_GROUPS.map((group) => ({
    id: group.id,
    eventId: DEMO_EVENT_ID,
    name: group.name,
    genderFilter: 'any',
    minValue: group.minValue,
    maxValue: group.maxValue,
  }));

  const registrations: RegistrationRow[] = [];
  const records: TimeRecordRow[] = [];
  PEOPLE.forEach((person, index) => {
    const startNumber = index + 1;
    const startTime = firstStart.getTime() + index * START_INTERVAL_MS;
    const registrationId = `demo-reg-${startNumber}`;
    const group = AGE_GROUPS.find((g) => g.key === person.group);
    registrations.push({
      id: registrationId,
      eventId: DEMO_EVENT_ID,
      firstName: person.firstName,
      lastName: person.lastName,
      birthDate: birthDateFor(eventDate, person.age),
      gender: person.gender,
      contact: `${person.firstName.toLowerCase()}.${person.lastName.toLowerCase()}@example.org`,
      consentAt: now,
      ageGroupId: group?.id ?? AGE_GROUPS[0].id,
      assignmentStatus: 'assigned',
      startNumber,
      startTime,
      participationStatus: 'ok',
      anonymized: false,
      createdAt: now,
    });
    const record = (type: 'start' | 'finish', effectiveTimeMs: number): TimeRecordRow => ({
      id: `demo-${type}-${startNumber}`,
      eventId: DEMO_EVENT_ID,
      registrationId,
      recordIdentifier: `demo-${type}-${startNumber}`,
      type,
      serverReceivedAt: effectiveTimeMs,
      effectiveTimeMs,
      source: 'online',
      uncorrected: false,
      flaggedForReview: false,
      deleted: false,
    });
    records.push(record('start', startTime), record('finish', startTime + person.finishMs));
  });

  // One record without a registration, so the unassigned triage has something to show.
  records.push({
    id: 'demo-finish-unassigned',
    eventId: DEMO_EVENT_ID,
    recordIdentifier: 'demo-finish-unassigned',
    type: 'finish',
    serverReceivedAt: firstStart.getTime() + 8 * START_INTERVAL_MS,
    effectiveTimeMs: firstStart.getTime() + 8 * START_INTERVAL_MS,
    source: 'online',
    uncorrected: false,
    flaggedForReview: false,
    deleted: false,
  });

  await ctx.store.db.transaction(async (tx) => {
    const repos = createRepositories(tx);
    for (const user of users) await repos.users.insert(user);
    await repos.events.insert(event);
    await repos.eventGrants.grant(DEMO_ACCOUNTS[1].id, DEMO_EVENT_ID, now);
    for (const group of groups) await repos.ageGroups.insert(group);
    for (const registration of registrations) await repos.registrations.insert(registration);
    for (const record of records) await repos.timeRecords.insertIfAbsent(record);
    await recalculateEventResults(repos, DEMO_EVENT_ID);
  });
  ctx.log.info({ eventId: DEMO_EVENT_ID }, 'Demo data created');
}

/** Deletes every row of the database and seeds the demo data again. */
export async function resetDemoData(ctx: AppContext): Promise<void> {
  await ctx.store.db.transaction(async (tx) => {
    // Reverse declaration order: a table is emptied before the tables it references.
    for (const table of [...ALL_TABLES].reverse()) await tx.run(`DELETE FROM ${table.name}`);
  });
  await seedDemoData(ctx);
}

/**
 * Seeds the demo data at startup unless it is already there.
 *
 * Safety guard: seeding a half-deleted demo database resets it wholesale, so a
 * database that contains accounts other than the demo ones is never wiped by
 * accident — enabling DEMO_MODE on a real instance fails fast instead of
 * deleting its data. The sandbox database is disposable; delete it to reseed.
 */
export async function ensureDemoData(ctx: AppContext): Promise<void> {
  const { repos } = ctx.store;
  const admin = await repos.users.findByEmail(DEMO_ACCOUNTS[0].email);
  const event = await repos.events.findById(DEMO_EVENT_ID);
  if (admin !== undefined && event !== undefined) return;
  const demoEmails = new Set<string>(DEMO_ACCOUNTS.map((a) => a.email));
  const users = await repos.users.list();
  if (users.some((u) => !demoEmails.has(u.email))) {
    throw new Error(
      'Refusing to start in demo mode: the database contains non-demo user accounts and ' +
        'seeding the demo would delete them. If this is a sandbox, delete its database ' +
        'first; never enable DEMO_MODE on an instance with real data.',
    );
  }
  // A half-deleted demo database is reset as a whole; the ids would collide otherwise.
  await resetDemoData(ctx);
}
