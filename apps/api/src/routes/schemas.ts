/** Response and body schemas shared by the event routes (validation and OpenAPI). */
import {
  AGE_BASES,
  ASSIGNMENT_STATUSES,
  EVENT_TYPES,
  GENDER_FILTERS,
  GENDERS,
  PARTICIPATION_STATUSES,
  TIME_RESOLUTIONS,
  registrationInputSchema,
} from '@open-timing/shared';

export const eventParams = {
  type: 'object',
  properties: { eventId: { type: 'string' } },
} as const;

export const eventSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    ownerId: { type: 'string' },
    name: { type: 'string' },
    date: { type: 'string' },
    location: { type: 'string' },
    registrationDeadline: { type: 'integer' },
    participantLimit: { type: 'integer' },
    registrationOpen: { type: 'boolean' },
    type: { type: 'string', enum: [...EVENT_TYPES] },
    startInterval: { type: 'integer' },
    ageBasis: { type: 'string', enum: [...AGE_BASES] },
    timeResolution: { type: 'string', enum: [...TIME_RESOLUTIONS] },
    maxRecordsPerNumber: { type: 'integer' },
    syncThresholdMs: { type: 'integer' },
    transponderIntervalMs: { type: 'integer' },
    transponderCodeLength: { type: 'integer' },
    hasAccessPassword: { type: 'boolean' },
    certificatesEnabled: { type: 'boolean' },
    certificateTemplate: { type: 'string' },
    certificateLayout: { type: 'string' },
    abbreviateNames: { type: 'boolean' },
    resultsPublished: { type: 'boolean' },
    emailConfirmationEnabled: { type: 'boolean' },
    privacyNotice: { type: 'string' },
    registrationCount: { type: 'integer' },
    unassignedCount: { type: 'integer' },
  },
} as const;

export const ageGroupSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    eventId: { type: 'string' },
    name: { type: 'string' },
    genderFilter: { type: 'string', enum: [...GENDER_FILTERS] },
    minValue: { type: 'integer' },
    maxValue: { type: 'integer' },
  },
} as const;

export const registrationSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    eventId: { type: 'string' },
    firstName: { type: 'string' },
    lastName: { type: 'string' },
    birthDate: { type: 'string' },
    gender: { type: 'string', enum: [...GENDERS] },
    contact: { type: 'string' },
    consentAt: { type: 'integer' },
    ageGroupId: { type: 'string' },
    assignmentStatus: { type: 'string', enum: [...ASSIGNMENT_STATUSES] },
    startNumber: { type: 'integer' },
    startTime: { type: 'integer' },
    transponderCode: { type: 'string' },
    participationStatus: { type: 'string', enum: [...PARTICIPATION_STATUSES] },
    anonymized: { type: 'boolean' },
    createdAt: { type: 'integer' },
  },
} as const;

/** The shared form schema without `$id`, which Fastify's validator cannot register twice. */
const { $id: _formId, ...formSchema } = registrationInputSchema;
void _formId;
export const registrationFormSchema = formSchema;

/** Organizer registration editor: the same rules as the public form (Req 4.2), plus a chip code. */
export const organizerRegistrationBodySchema = {
  ...formSchema,
  properties: {
    ...formSchema.properties,
    transponderCode: { type: 'string', minLength: 1, maxLength: 100, pattern: '\\S' },
    // A late entry at the venue gets its start number and start time right away (roadmap 2.5).
    startNumber: { type: 'integer', minimum: 1 },
    startTime: { type: 'integer' },
  },
} as const;

export const overlapSchema = {
  type: 'array',
  items: {
    type: 'object',
    properties: { ageGroupIds: { type: 'array', items: { type: 'string' } } },
  },
} as const;
