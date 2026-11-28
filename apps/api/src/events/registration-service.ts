/** Registration rules shared by the public form, the organizer editor and the CSV import. */
import { randomUUID } from 'node:crypto';
import {
  assignAgeGroup,
  findDuplicateRegistration,
  findTransponderConflict,
} from '@open-timing/domain';
import type { AgeGroup, Event, Gender, ParticipationStatus } from '@open-timing/shared';
import type { Queryable } from '../db/database.js';
import type { RegistrationRow } from '../db/repositories.js';
import { HttpError } from '../http/errors.js';

export interface NewRegistration {
  firstName: string;
  lastName: string;
  birthDate: string;
  gender: Gender;
  contact: string;
  consentAt?: number;
  transponderCode?: string;
  startNumber?: number;
  startTime?: number;
  participationStatus?: ParticipationStatus;
}

export interface RegistrationConflict {
  code: 'duplicate_registration' | 'transponder_in_use' | 'start_number_in_use';
  message: string;
  /** The input field in conflict, when one is to blame. */
  field?: string;
  /** The other registration involved (transponder conflicts, Req 17.10). */
  registrationId?: string;
}

export function toConflictError(conflict: RegistrationConflict): HttpError {
  return new HttpError(
    409,
    conflict.code,
    conflict.message,
    {},
    conflict.field !== undefined
      ? [{ field: conflict.field, message: conflict.message }]
      : undefined,
    conflict.registrationId !== undefined ? { registrationId: conflict.registrationId } : undefined,
  );
}

/**
 * The first rule the candidate violates against the other registrations of the event: same
 * first name, last name and birth date (Req 1.7), a transponder code already in use (Req 17.10),
 * or a start number already in use.
 */
export function findRegistrationConflict(
  others: readonly RegistrationRow[],
  candidate: Pick<
    NewRegistration,
    'firstName' | 'lastName' | 'birthDate' | 'transponderCode' | 'startNumber'
  >,
): RegistrationConflict | undefined {
  if (findDuplicateRegistration(others, candidate) !== undefined) {
    return {
      code: 'duplicate_registration',
      message: 'A registration with the same first name, last name and birth date already exists.',
    };
  }
  const holder =
    candidate.transponderCode !== undefined
      ? findTransponderConflict(others, candidate.transponderCode)
      : undefined;
  if (holder !== undefined) {
    return {
      code: 'transponder_in_use',
      message: `The transponder code is already assigned to ${holder.firstName} ${holder.lastName} (registration ${holder.id}).`,
      field: 'transponderCode',
      registrationId: holder.id,
    };
  }
  if (
    candidate.startNumber !== undefined &&
    others.some((o) => o.startNumber === candidate.startNumber)
  ) {
    return {
      code: 'start_number_in_use',
      message: 'The start number is already assigned to another registration.',
    };
  }
  return undefined;
}

/** Builds a registration row with its age group (Req 1.4, 1.5). Does not touch the database. */
export function buildRegistration(
  event: Event,
  ageGroups: readonly AgeGroup[],
  data: NewRegistration,
  createdAt: number,
): RegistrationRow {
  const assignment = assignAgeGroup(data, event, ageGroups);
  return {
    id: randomUUID(),
    eventId: event.id,
    firstName: data.firstName.trim(),
    lastName: data.lastName.trim(),
    birthDate: data.birthDate,
    gender: data.gender,
    contact: data.contact.trim(),
    ...(data.consentAt !== undefined ? { consentAt: data.consentAt } : {}),
    ...(assignment.ageGroupId !== undefined ? { ageGroupId: assignment.ageGroupId } : {}),
    assignmentStatus: assignment.assignmentStatus,
    ...(data.startNumber !== undefined ? { startNumber: data.startNumber } : {}),
    ...(data.startTime !== undefined ? { startTime: data.startTime } : {}),
    ...(data.transponderCode !== undefined ? { transponderCode: data.transponderCode } : {}),
    participationStatus: data.participationStatus ?? 'ok',
    anonymized: false,
    createdAt,
  };
}

/**
 * Serializes concurrent writers of one event on PostgreSQL (limit and duplicate checks are
 * read-then-write). SQLite already runs one transaction at a time.
 */
export async function lockEvent(tx: Queryable, eventId: string): Promise<void> {
  if (tx.dialect === 'postgres') {
    await tx.all('SELECT id FROM events WHERE id = ? FOR UPDATE', [eventId]);
  }
}
