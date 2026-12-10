/** Event type (Req 2.5). */
export const EVENT_TYPES = ['individual_time_trial'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** Time resolution used for ranking and display (Req 19.1). Default: milliseconds. */
export const TIME_RESOLUTIONS = ['seconds', 'tenths', 'hundredths', 'milliseconds'] as const;
export type TimeResolution = (typeof TIME_RESOLUTIONS)[number];
export const DEFAULT_TIME_RESOLUTION: TimeResolution = 'milliseconds';

/** Basis for age computation (Req 3.6). */
export const AGE_BASES = ['event_date', 'event_year'] as const;
export type AgeBasis = (typeof AGE_BASES)[number];

/** Participant gender as collected by the registration form. */
export const GENDERS = ['male', 'female'] as const;
export type Gender = (typeof GENDERS)[number];

/** Age group gender filter (Req 3.1). */
export const GENDER_FILTERS = ['male', 'female', 'any'] as const;
export type GenderFilter = (typeof GENDER_FILTERS)[number];

/** Whether a registration has a matching age group (Req 1.4, 1.5). */
export const ASSIGNMENT_STATUSES = ['assigned', 'unassigned'] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

/** Participation status (Req 5.8). */
export const PARTICIPATION_STATUSES = ['ok', 'DNS', 'DNF', 'DSQ'] as const;
export type ParticipationStatus = (typeof PARTICIPATION_STATUSES)[number];

/** Time record type (Req 5.1, 5.2). */
export const RECORD_TYPES = ['start', 'finish'] as const;
export type RecordType = (typeof RECORD_TYPES)[number];

/** How a time record reached the system (Req 5.1, 6, 17). */
export const RECORD_SOURCES = ['online', 'offline', 'transponder'] as const;
export type RecordSource = (typeof RECORD_SOURCES)[number];

/** User roles (Req 10). */
export const ROLES = ['administrator', 'organizer', 'timekeeper'] as const;
export type Role = (typeof ROLES)[number];

/** Result status derived from records and participation status (Req 5.7, 5.8). */
export const RESULT_STATUSES = ['ok', 'incomplete', 'DNS', 'DNF', 'DSQ'] as const;
export type ResultStatus = (typeof RESULT_STATUSES)[number];

/** How a series turns per-event ranks into points (lower is better). */
export const SERIES_SCORINGS = ['sum', 'best_of'] as const;
export type SeriesScoring = (typeof SERIES_SCORINGS)[number];

/** Orientation of the printed certificate (roadmap 3.4). */
export const CERTIFICATE_LAYOUTS = ['landscape', 'portrait'] as const;
export type CertificateLayout = (typeof CERTIFICATE_LAYOUTS)[number];
