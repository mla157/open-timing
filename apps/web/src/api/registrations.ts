import type { ApiClient, DownloadedFile } from './client';
import type {
  CsvImportReport,
  GenerateStartListInput,
  RegistrationInput,
  RegistrationList,
  RegistrationQuery,
  RegistrationView,
  StartListEntry,
  StartListResult,
  UpdateRegistrationInput,
} from './types';

const enc = encodeURIComponent;

/** Registration management of the organizer backend (Req 4, 12.4, 15, 17.9). */
export function registrationsApi(client: ApiClient) {
  const base = (eventId: string) => `/api/events/${enc(eventId)}/registrations`;
  const one = (eventId: string, registrationId: string) =>
    `${base(eventId)}/${enc(registrationId)}`;

  return {
    /** Search, filter and sort happen on the server (Req 4.1). */
    list: (eventId: string, query: RegistrationQuery = {}, signal?: AbortSignal) =>
      client.json<RegistrationList>('GET', base(eventId), {
        query: { ...query },
        ...(signal ? { signal } : {}),
      }),
    get: async (eventId: string, registrationId: string) =>
      (await client.json<{ registration: RegistrationView }>('GET', one(eventId, registrationId)))
        .registration,
    /** Same validation as the public form; ignores deadline and limit. May set a transponder code. */
    create: async (eventId: string, input: RegistrationInput) =>
      (
        await client.json<{ registration: RegistrationView }>('POST', base(eventId), {
          body: input,
        })
      ).registration,
    update: async (eventId: string, registrationId: string, input: UpdateRegistrationInput) =>
      (
        await client.json<{ registration: RegistrationView }>(
          'PATCH',
          one(eventId, registrationId),
          { body: input },
        )
      ).registration,
    /**
     * Deletes the registration and its time records. Needs `confirm: true`; without it the server
     * answers 409 `confirmation_required` with `timeRecordCount` (Req 4.3).
     */
    delete: (eventId: string, registrationId: string, options: { confirm?: boolean } = {}) =>
      client.json<undefined>('DELETE', one(eventId, registrationId), { query: options }),

    /** Imports a CSV file; valid rows are created, the report lists the rejected ones (Req 4.5). */
    importCsv: (eventId: string, file: Blob | string) =>
      client.json<CsvImportReport>('POST', `${base(eventId)}/import`, {
        rawBody: file,
        contentType: 'text/csv',
      }),
    exportCsv: (eventId: string): Promise<DownloadedFile> =>
      client.file('GET', `${base(eventId)}/export`),
    /** For `<a href download>`: the session cookie authorizes the request (Req 4.6). */
    exportCsvUrl: (eventId: string) => client.url(`${base(eventId)}/export`),
  };
}

/** Start list (Req 2.6, 4.4, 4.7-4.9). */
export function startListApi(client: ApiClient) {
  const path = (eventId: string) => `/api/events/${enc(eventId)}/start-list`;

  return {
    /** Ordered by start number. Organizers and timekeepers with a grant. */
    get: async (eventId: string, signal?: AbortSignal) =>
      (
        await client.json<{ startList: StartListEntry[] }>('GET', path(eventId), {
          ...(signal ? { signal } : {}),
        })
      ).startList,
    /** Generates or regenerates: only registrations without start number and time receive one. */
    generate: (eventId: string, input: GenerateStartListInput) =>
      client.json<StartListResult>('POST', path(eventId), { body: input }),
  };
}
