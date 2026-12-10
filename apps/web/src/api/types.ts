/**
 * Shapes of the API's JSON answers and request bodies. They mirror the route schemas in
 * apps/api/src/routes/*.ts (and `/api/openapi.json`). Model types come from
 * `@open-timing/shared`; the API leaves out secrets (password hashes) and adds counters.
 * All times are integer milliseconds, absolute times since the Unix epoch.
 */
import type {
  AgeBasis,
  AgeGroup,
  EventType,
  Gender,
  GenderFilter,
  ParticipationStatus,
  Registration,
  RecordSource,
  RecordType,
  ResultStatus,
  Role,
  TimeRecord,
  TimeResolution,
  Event as TimingEvent,
} from '@open-timing/shared';

export type {
  AgeBasis,
  AgeGroup,
  EventType,
  Gender,
  GenderFilter,
  ParticipationStatus,
  RecordSource,
  RecordType,
  ResultStatus,
  Role,
  TimeResolution,
};

// --- instance metadata --------------------------------------------------------------------

/** Version and revision of the running instance (`GET /api/meta`, for the page footer). */
export interface AppMeta {
  version: string;
  /** Git commit of the build; null outside a Docker build. */
  revision: string | null;
}

// --- users and sessions ------------------------------------------------------------------

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  roles: Role[];
  active: boolean;
  failedLoginCount: number;
  lockedUntil?: number;
  createdAt: number;
}

export interface Session {
  user: PublicUser;
  /** Ids of the events a timekeeper may record for (Req 10.8). */
  eventGrants: string[];
}

export interface CreateUserInput {
  email: string;
  displayName: string;
  roles: Role[];
  /** Without a password the server sends an invitation email with a reset link. */
  password?: string;
}

export interface UpdateUserInput {
  displayName?: string;
  roles?: Role[];
  active?: boolean;
  password?: string;
}

/** The signed-in user's own account. */
export interface UpdateAccountInput {
  displayName?: string;
  currentPassword?: string;
  newPassword?: string;
}

export interface AccountSession {
  /** Hash of the session token; not usable as a token. */
  id: string;
  createdAt: number;
  lastSeenAt: number;
  /** Whether this is the session of the current request. */
  current: boolean;
}

export interface EventGrantEntry {
  userId: string;
  eventId: string;
  grantedAt: number;
}

export interface AuditLogEntry {
  id: string;
  entity: string;
  entityId: string;
  action: string;
  userId?: string;
  changedAt: number;
  previousValue?: unknown;
  details?: unknown;
}

// --- events and age groups ---------------------------------------------------------------

/** An event as the organizer backend sees it. */
export type EventView = Omit<TimingEvent, 'accessPasswordHash'> & {
  hasAccessPassword: boolean;
  registrationCount: number;
  /** Registrations without a matching age group (Req 1.5). */
  unassignedCount: number;
};

export interface CreateEventInput {
  name: string;
  date: string;
  location: string;
  registrationDeadline: number;
  registrationOpen?: boolean;
  type?: EventType;
  ageBasis?: AgeBasis;
  /** Defaults to `milliseconds` on the server (Req 19.2). */
  timeResolution?: TimeResolution;
  syncThresholdMs?: number;
  certificatesEnabled?: boolean;
  abbreviateNames?: boolean;
  emailConfirmationEnabled?: boolean;
  privacyNotice?: string;
  participantLimit?: number;
  startInterval?: number;
  maxRecordsPerNumber?: number;
  transponderIntervalMs?: number;
}

/** Changes of an event. `null` clears an optional setting. */
export type UpdateEventInput = Partial<
  Omit<
    CreateEventInput,
    'participantLimit' | 'startInterval' | 'maxRecordsPerNumber' | 'transponderIntervalMs'
  >
> & {
  participantLimit?: number | null;
  startInterval?: number | null;
  maxRecordsPerNumber?: number | null;
  transponderIntervalMs?: number | null;
  certificateTemplate?: string | null;
};

/** Answer to deleting an event with registrations without `confirm` (409 `confirmation_required`). */
export interface EventDeleteConfirmation {
  registrationCount: number;
  timeRecordCount: number;
}

export interface AgeGroupInput {
  name: string;
  genderFilter: GenderFilter;
  minValue: number;
  maxValue: number;
  /** Save despite an overlap with another group of the same gender filter (Req 3.3). */
  confirmOverlap?: boolean;
}

export interface AgeGroupSaved {
  ageGroup: AgeGroup;
  /** Number of registrations whose age group changed (Req 3.4). */
  reassigned: number;
}

export interface AgeGroupTemplate {
  id: string;
  name: string;
  ageGroups: Pick<AgeGroup, 'name' | 'genderFilter' | 'minValue' | 'maxValue'>[];
}

export interface AgeGroupsFromTemplate {
  ageGroups: AgeGroup[];
  /** Groups that overlap others; created anyway. */
  overlaps: AgeGroup[];
  reassigned: number;
}

// --- registrations -----------------------------------------------------------------------

export type RegistrationView = Registration & { createdAt: number };

/** What a participant (or an organizer) enters. `consent` is required by the public form. */
export interface RegistrationInput {
  firstName: string;
  lastName: string;
  /** `YYYY-MM-DD`. */
  birthDate: string;
  gender: Gender;
  contact: string;
  consent: true;
  /** Organizer endpoint only. */
  transponderCode?: string;
}

export interface UpdateRegistrationInput {
  firstName?: string;
  lastName?: string;
  birthDate?: string;
  gender?: Gender;
  contact?: string;
  /** `null` clears the value. */
  transponderCode?: string | null;
  participationStatus?: ParticipationStatus;
  startNumber?: number | null;
  startTime?: number | null;
}

export type RegistrationSortKey =
  | 'createdAt'
  | 'lastName'
  | 'firstName'
  | 'birthDate'
  | 'gender'
  | 'startNumber'
  | 'assignmentStatus';

export interface RegistrationQuery {
  q?: string;
  assignmentStatus?: 'assigned' | 'unassigned';
  sortBy?: RegistrationSortKey;
  order?: 'asc' | 'desc';
}

export interface RegistrationList {
  registrations: RegistrationView[];
  total: number;
}

export interface RegistrationDeleteConfirmation {
  timeRecordCount: number;
}

export interface CsvImportReport {
  total: number;
  imported: number;
  rejected: { row: number; line?: number; column?: string; message: string }[];
}

// --- public endpoints --------------------------------------------------------------------

export type RegistrationClosedReason = 'closed' | 'deadline_passed' | 'limit_reached';

export interface PublicEvent {
  id: string;
  name: string;
  date: string;
  location: string;
  registrationDeadline: number;
  privacyNotice: string;
  registration: { open: boolean; reason?: RegistrationClosedReason };
}

export interface RegistrationReceipt {
  registrationId: string;
  assignmentStatus: 'assigned' | 'unassigned';
  ageGroupName?: string;
}

export interface PublicResultLine {
  registrationId: string;
  rank?: number;
  ageGroupRank?: number;
  startNumber?: number;
  /** Abbreviated when the event shows abbreviated names (Req 7.9). */
  name: string;
  ageGroupId?: string;
  ageGroup?: string;
  status: ResultStatus;
  /** Formatted at the event resolution in the requested language (Req 19.8). */
  elapsed?: string;
  certificateAvailable: boolean;
}

export type PublicResults =
  | { state: 'not_published' }
  | {
      state: 'published';
      event: {
        id: string;
        name: string;
        date: string;
        location: string;
        timeResolution: TimeResolution;
        certificatesEnabled: boolean;
        abbreviateNames: boolean;
        hasAccessPassword: boolean;
      };
      locale: string;
      ageGroups: { id: string; name: string }[];
      results: PublicResultLine[];
    };

// --- start list --------------------------------------------------------------------------

export interface StartListEntry {
  registrationId: string;
  startNumber?: number;
  startTime?: number;
  firstName: string;
  lastName: string;
  ageGroupId?: string;
  participationStatus: ParticipationStatus;
  transponderCode?: string;
}

export interface GenerateStartListInput {
  order: 'random' | 'registration_time' | 'manual';
  /** Epoch ms of the first start. Needed while no registration has a start time. */
  firstStartTime?: number;
  firstStartNumber?: number;
  /** Overrides the start interval of the event (ms). */
  startInterval?: number;
  /** Registration ids in start order, for `order: 'manual'`. */
  manualOrder?: string[];
}

export interface StartListResult {
  /** Number of registrations that received a start number and time now. */
  assigned: number;
  startList: StartListEntry[];
}

// --- time records ------------------------------------------------------------------------

/** A stored time record plus the start number of the registration it is linked to. */
export type TimeRecordView = Omit<TimeRecord, 'auditTrail'> & { startNumber?: number };

/** A record as recorded on the device (Req 18.5, 18.6, 18.11). */
export interface TimeRecordUpload {
  /** Unique per event; makes the upload idempotent (Req 18.12). */
  recordIdentifier: string;
  type: RecordType;
  source: RecordSource;
  /** Device clock at the moment of the tap, epoch ms. */
  deviceTapMs: number;
  /** Omit when no clock offset has been measured yet (Req 18.14). */
  appliedOffsetMs?: number;
  offsetUncertaintyMs?: number;
  uncorrected?: boolean;
  stationId?: string;
  stationName?: string;
  startNumber?: number;
  transponderCode?: string;
}

export interface TimeRecordUploadResult {
  stored: number;
  duplicates: number;
  discarded: number;
  results: {
    recordIdentifier: string;
    status: 'stored' | 'duplicate' | 'discarded';
    record?: TimeRecordView;
  }[];
}

export interface TimeRecordQuery {
  includeDeleted?: boolean;
  flagged?: boolean;
  unassigned?: boolean;
}

export interface TimeRecordCorrection {
  effectiveTimeMs?: number;
  type?: RecordType;
  flaggedForReview?: boolean;
}

/** Answer of the clock-offset endpoint (server clock, epoch ms; Req 18.4). */
export interface ClockOffsetSample {
  serverReceivedMs: number;
  serverSentMs: number;
}

/** Events of `GET /api/events/:eventId/stream` (Req 5.9). */
export interface StreamEventMap {
  'record.created': TimeRecordView;
  'record.updated': TimeRecordView;
  'record.deleted': TimeRecordView;
  'results.updated': { eventId: string };
}
export type StreamEventName = keyof StreamEventMap;
