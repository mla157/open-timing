import type { ApiClient, DownloadedFile } from './client';
import type {
  ParticipantLookup,
  PublicEvent,
  PublicEventListItem,
  PublicResults,
  PublicSeriesDetail,
  PublicStartList,
  RegistrationInput,
  RegistrationReceipt,
} from './types';

const enc = encodeURIComponent;

/**
 * Endpoints without a login: the self-registration form, the public results page and the
 * certificate download (Req 1, 7, 8, 9).
 */
export function publicApi(client: ApiClient) {
  const base = (eventId: string) => `/api/public/events/${enc(eventId)}`;

  return {
    /** Upcoming events with open registration, sorted by date (roadmap 3.3). */
    events: async (signal?: AbortSignal) =>
      (
        await client.json<{ events: PublicEventListItem[] }>('GET', '/api/public/events', {
          ...(signal ? { signal } : {}),
        })
      ).events,
    /** The event as an iCalendar file, for `<a href download>` (roadmap 3.3). */
    calendarUrl: (eventId: string) => client.url(`${base(eventId)}/calendar.ics`),
    /** The event for the registration form, and whether registration is open (Req 1.1, 1.6). */
    event: async (eventId: string, signal?: AbortSignal) =>
      (
        await client.json<{ event: PublicEvent }>('GET', base(eventId), {
          ...(signal ? { signal } : {}),
        })
      ).event,
    /**
     * Self-registration. Errors: 400 `validation_error` with `fields` (Req 1.3), 409
     * `duplicate_registration` (Req 1.7), 409 `registration_closed` with `reason` (Req 1.6),
     * 429 `too_many_requests`.
     */
    register: (eventId: string, input: RegistrationInput) =>
      client.json<RegistrationReceipt>('POST', `${base(eventId)}/registrations`, { body: input }),

    /**
     * Published results, optionally of one age group. `locale` formats the times. A visitor who
     * has not entered the password gets 401 `access_password_required` (Req 8.1, 8.2). An
     * unpublished event answers `{ state: 'not_published' }` (Req 8.7).
     */
    results: (
      eventId: string,
      options: { ageGroupId?: string; locale?: string } = {},
      signal?: AbortSignal,
    ) =>
      client.json<PublicResults>('GET', `${base(eventId)}/results`, {
        query: { ...options },
        ...(signal ? { signal } : {}),
      }),
    /** Grants access for the browser session. 401 `invalid_access_password`, 429 when blocked. */
    enterAccessPassword: (eventId: string, password: string) =>
      client.json<undefined>('POST', `${base(eventId)}/access`, { body: { password } }),

    /** The certificate PDF of one participant. */
    certificate: (
      eventId: string,
      registrationId: string,
      locale?: string,
    ): Promise<DownloadedFile> =>
      client.file('POST', `${base(eventId)}/certificates/${enc(registrationId)}`, {
        ...(locale ? { query: { locale } } : {}),
      }),

    /**
     * The public start list with start numbers, names, age groups and start times. An event with
     * an access password answers 401 `access_password_required` until it is entered.
     */
    startList: (eventId: string, signal?: AbortSignal) =>
      client.json<PublicStartList>('GET', `${base(eventId)}/start-list`, {
        ...(signal ? { signal } : {}),
      }),

    /**
     * Looks up one participant by start number and birth year (roadmap 1.5). The birth year is
     * the privacy factor: a wrong year answers 404 like an unknown number. Published results
     * only; an event with an access password answers 401 until it is entered.
     */
    lookup: (
      eventId: string,
      input: { startNumber: number; birthYear: string },
      signal?: AbortSignal,
    ) =>
      client.json<ParticipantLookup>('GET', `${base(eventId)}/lookup`, {
        query: { ...input },
        ...(signal ? { signal } : {}),
      }),

    /**
     * The public standings of a championship series (roadmap: public series standings). Only
     * published events the visitor may access are included; without one it answers 404.
     */
    series: (seriesId: string, locale?: string, signal?: AbortSignal) =>
      client.json<PublicSeriesDetail>('GET', `/api/public/series/${enc(seriesId)}`, {
        ...(locale !== undefined ? { query: { locale } } : {}),
        ...(signal ? { signal } : {}),
      }),
  };
}
