/**
 * Privacy operations: event anonymization (Req 12.5, 12.8, 12.9) and
 * registration deletion (Req 4.3, 12.4). Pure functions, no I/O.
 */

export interface PrivacyRegistration {
  id: string;
  eventId: string;
  firstName: string;
  lastName: string;
  contact: string | null;
  anonymized: boolean;
}

export interface PrivacyResult {
  registrationId: string;
}

export interface PrivacyTimeRecord {
  registrationId?: string | null;
}

export const ANONYMIZED_NAME = 'Anonymous';

/** Stable anonymized identifier of a participant, derived from the registration id. */
export function anonymizedIdentifier(registrationId: string): string {
  return `anon-${registrationId}`;
}

/**
 * Anonymizes all registrations of an event: names and contact data are replaced,
 * the registration id (the link used by results) is kept. Registrations of other
 * events are returned unchanged. Results are never touched, so elapsed time,
 * ranks, status and the link to the participant remain as they were.
 */
export function anonymizeEventRegistrations<R extends PrivacyRegistration>(
  eventId: string,
  registrations: readonly R[],
): R[] {
  return registrations.map((r) =>
    r.eventId === eventId
      ? {
          ...r,
          firstName: ANONYMIZED_NAME,
          lastName: anonymizedIdentifier(r.id),
          contact: null,
          anonymized: true,
        }
      : r,
  );
}

export interface PrivacyStore<
  R extends PrivacyRegistration,
  T extends PrivacyTimeRecord,
  S extends PrivacyResult,
> {
  registrations: readonly R[];
  timeRecords: readonly T[];
  results: readonly S[];
}

/**
 * Deletes a registration together with its time records and derived result,
 * so no personal data of the participant remains in the store.
 */
export function deleteRegistration<
  R extends PrivacyRegistration,
  T extends PrivacyTimeRecord,
  S extends PrivacyResult,
>(store: PrivacyStore<R, T, S>, registrationId: string): PrivacyStore<R, T, S> {
  return {
    registrations: store.registrations.filter((r) => r.id !== registrationId),
    timeRecords: store.timeRecords.filter((t) => t.registrationId !== registrationId),
    results: store.results.filter((s) => s.registrationId !== registrationId),
  };
}
