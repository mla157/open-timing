import type { ApiClient } from './client';

/**
 * Privacy functions (Req 12.4, 12.5, 12.8, 12.9). Deleting a single registration, which removes
 * its personal data, is `registrations.delete`.
 */
export function privacyApi(client: ApiClient) {
  return {
    /**
     * Replaces names and contact data of every registration of the event with anonymized values
     * and keeps the results. Irreversible, administrator only. Without `confirm: true` the
     * server answers 409 `confirmation_required` with the `registrationCount`.
     */
    anonymizeEvent: (eventId: string, options: { confirm?: boolean } = {}) =>
      client.json<{ anonymized: number }>(
        'POST',
        `/api/events/${encodeURIComponent(eventId)}/anonymize`,
        { query: options },
      ),
  };
}
