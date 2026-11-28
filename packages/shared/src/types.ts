import type {
  AgeBasis,
  AssignmentStatus,
  EventType,
  Gender,
  GenderFilter,
  ParticipationStatus,
  RecordSource,
  RecordType,
  ResultStatus,
  Role,
  TimeResolution,
} from './enums.js';

/**
 * Integer milliseconds. Absolute timestamps are ms since the Unix epoch;
 * durations and offsets are ms counts.
 */
export type Ms = number;

/** ISO calendar date, `YYYY-MM-DD`. */
export type IsoDate = string;

export interface Event {
  id: string;
  ownerId: string;
  name: string;
  date: IsoDate;
  location: string;
  registrationDeadline: Ms;
  participantLimit?: number;
  registrationOpen: boolean;
  type: EventType;
  startInterval?: Ms;
  ageBasis: AgeBasis;
  timeResolution: TimeResolution;
  maxRecordsPerNumber?: number;
  syncThresholdMs: Ms;
  transponderIntervalMs?: Ms;
  accessPasswordHash?: string;
  certificatesEnabled: boolean;
  certificateTemplate?: string;
  resultsPublished: boolean;
  emailConfirmationEnabled: boolean;
  privacyNotice: string;
  /** Show participant names abbreviated on the public results page (Req 7.9). Absent: off. */
  abbreviateNames?: boolean;
}

export interface AgeGroup {
  id: string;
  eventId: string;
  name: string;
  genderFilter: GenderFilter;
  /** Age or birth year, depending on the event's age basis. Inclusive. */
  minValue: number;
  /** Age or birth year, depending on the event's age basis. Inclusive. */
  maxValue: number;
}

export interface Registration {
  id: string;
  eventId: string;
  firstName: string;
  lastName: string;
  birthDate: IsoDate;
  gender: Gender;
  contact: string;
  consentAt?: Ms;
  ageGroupId?: string;
  assignmentStatus: AssignmentStatus;
  startNumber?: number;
  startTime?: Ms;
  transponderCode?: string;
  participationStatus: ParticipationStatus;
  anonymized: boolean;
}

export interface AuditEntry {
  entity: string;
  entityId: string;
  previousValue: unknown;
  userId: string;
  changedAt: Ms;
}

export interface TimeRecord {
  id: string;
  eventId: string;
  registrationId?: string;
  /** Client-generated, unique per event; makes uploads idempotent. */
  recordIdentifier: string;
  type: RecordType;
  stationId?: string;
  /** Audit only. Never used for results. */
  serverReceivedAt: Ms;
  /** `deviceTapMs + appliedOffsetMs`. The only time used for results. */
  effectiveTimeMs: Ms;
  source: RecordSource;
  deviceTapMs?: Ms;
  appliedOffsetMs?: Ms;
  offsetUncertaintyMs?: Ms;
  /** True when no clock offset measurement had succeeded (Req 18.14). */
  uncorrected: boolean;
  transponderCode?: string;
  flaggedForReview: boolean;
  deleted: boolean;
  auditTrail: AuditEntry[];
}

/** Derived, cached result of a registration. */
export interface Result {
  registrationId: string;
  elapsedMsFull?: Ms;
  elapsedTruncatedMs?: Ms;
  overallRank?: number;
  ageGroupRank?: number;
  status: ResultStatus;
}

export interface Station {
  id: string;
  eventId: string;
  name: string;
}

export interface User {
  id: string;
  email: string;
  displayName: string;
  passwordHash: string;
  roles: Role[];
  active: boolean;
  failedLoginCount: number;
  lockedUntil?: Ms;
}

/** Per-event access grant for timekeepers (Req 10.8). */
export interface EventGrant {
  userId: string;
  eventId: string;
}

/** Payload of the self-registration form and organizer registration editor. */
export interface RegistrationInput {
  firstName: string;
  lastName: string;
  birthDate: IsoDate;
  gender: Gender;
  contact: string;
  consent: true;
}
