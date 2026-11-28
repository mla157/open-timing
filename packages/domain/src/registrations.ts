import { DEFAULT_TIME_RESOLUTION } from '@open-timing/shared';
import type { Event, IsoDate, Registration, TimeResolution } from '@open-timing/shared';

function normalizeName(value: string): string {
  return value.trim().toLowerCase();
}

type DuplicateKey = Pick<Registration, 'firstName' | 'lastName' | 'birthDate'>;

function sameIdentity(a: DuplicateKey, b: DuplicateKey): boolean {
  return (
    normalizeName(a.firstName) === normalizeName(b.firstName) &&
    normalizeName(a.lastName) === normalizeName(b.lastName) &&
    a.birthDate === (b.birthDate as IsoDate)
  );
}

/**
 * Finds an existing registration with the same first name, last name and birth date (Req 1.7).
 * Names are compared ignoring surrounding whitespace and letter case.
 */
export function findDuplicateRegistration<T extends DuplicateKey>(
  existing: readonly T[],
  candidate: DuplicateKey,
): T | undefined {
  return existing.find((registration) => sameIdentity(registration, candidate));
}

export type DuplicateCheckResult<T> =
  { ok: true } | { ok: false; reason: 'duplicate'; existing: T };

/** Accepts or rejects a new registration based on the duplicate rule (Req 1.7). */
export function checkDuplicateRegistration<T extends DuplicateKey>(
  existing: readonly T[],
  candidate: DuplicateKey,
): DuplicateCheckResult<T> {
  const duplicate = findDuplicateRegistration(existing, candidate);
  return duplicate ? { ok: false, reason: 'duplicate', existing: duplicate } : { ok: true };
}

/**
 * Applies event creation defaults (Req 19.1, 19.2): the time resolution is `milliseconds`
 * unless one was selected.
 */
export function applyEventDefaults<T extends { timeResolution?: TimeResolution | undefined }>(
  input: T,
): Omit<T, 'timeResolution'> & Pick<Event, 'timeResolution'> {
  const { timeResolution, ...rest } = input;
  return { ...rest, timeResolution: timeResolution ?? DEFAULT_TIME_RESOLUTION };
}

/**
 * Returns the registration that already uses the transponder code (Req 17.10), or undefined.
 * `excludeRegistrationId` allows re-saving a registration with its own code.
 */
export function findTransponderConflict<T extends Pick<Registration, 'id' | 'transponderCode'>>(
  registrations: readonly T[],
  transponderCode: string,
  excludeRegistrationId?: string,
): T | undefined {
  return registrations.find(
    (registration) =>
      registration.id !== excludeRegistrationId && registration.transponderCode === transponderCode,
  );
}
