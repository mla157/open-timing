import type { ApiClient, DownloadedFile } from './client';
import type {
  AgeGroup,
  AgeGroupInput,
  AgeGroupSaved,
  AgeGroupsFromTemplate,
  AgeGroupTemplate,
  CreateEventInput,
  EventTemplate,
  EventView,
  UpdateEventInput,
} from './types';

const enc = encodeURIComponent;

/** Events of the organizer backend (Req 2, 19). */
export function eventsApi(client: ApiClient) {
  const one = (eventId: string) => `/api/events/${enc(eventId)}`;
  const event = async (promise: Promise<{ event: EventView }>) => (await promise).event;

  return {
    /** Administrators see all events, organizers their own, timekeepers the granted ones. */
    list: async () => (await client.json<{ events: EventView[] }>('GET', '/api/events')).events,
    get: (eventId: string, signal?: AbortSignal) =>
      event(
        client.json<{ event: EventView }>('GET', one(eventId), { ...(signal ? { signal } : {}) }),
      ),
    create: (input: CreateEventInput) =>
      event(client.json<{ event: EventView }>('POST', '/api/events', { body: input })),
    /**
     * Copies the event with its settings and age groups. Registrations, times and results stay
     * with the original; the copy starts closed and unpublished.
     */
    clone: (eventId: string, input: { name?: string } = {}) =>
      event(client.json<{ event: EventView }>('POST', `${one(eventId)}/clone`, { body: input })),
    update: (eventId: string, input: UpdateEventInput) =>
      event(client.json<{ event: EventView }>('PATCH', one(eventId), { body: input })),
    /** The public registration form reflects the change immediately (Req 2.3). */
    openRegistration: (eventId: string) =>
      event(client.json<{ event: EventView }>('POST', `${one(eventId)}/registration/open`)),
    closeRegistration: (eventId: string) =>
      event(client.json<{ event: EventView }>('POST', `${one(eventId)}/registration/close`)),
    /**
     * Deletes the event and all its data. An event with registrations needs `confirm: true`;
     * without it the server answers 409 `confirmation_required` with `registrationCount` and
     * `timeRecordCount` (`ApiError.detail`), which the UI shows in the confirmation (Req 2.4).
     */
    delete: (eventId: string, options: { confirm?: boolean } = {}) =>
      client.json<undefined>('DELETE', one(eventId), { query: options }),

    /** Event settings, age groups, registrations and time records as JSON (Req 15.5). */
    exportJson: (eventId: string): Promise<DownloadedFile> =>
      client.file('GET', `${one(eventId)}/export`),
    exportJsonUrl: (eventId: string) => client.url(`${one(eventId)}/export`),
    /** Creates a new event from an export. `document` is the parsed JSON. */
    importJson: (document: unknown) =>
      client.json<{
        event: EventView;
        imported: { ageGroups: number; registrations: number; timeRecords: number };
        warnings: string[];
      }>('POST', '/api/events/import', { body: document }),
  };
}

/** Age groups and their templates (Req 3). */
export function ageGroupsApi(client: ApiClient) {
  const base = (eventId: string) => `/api/events/${enc(eventId)}/age-groups`;

  return {
    templates: async () =>
      (await client.json<{ templates: AgeGroupTemplate[] }>('GET', '/api/age-group-templates'))
        .templates,
    list: async (eventId: string) =>
      (await client.json<{ ageGroups: AgeGroup[] }>('GET', base(eventId))).ageGroups,
    /**
     * An overlap with a group of the same gender filter is answered with 409
     * `age_group_overlap` and the `overlaps` (`ApiError.detail`). Repeat with `confirmOverlap`
     * to save anyway (Req 3.3).
     */
    create: (eventId: string, input: AgeGroupInput) =>
      client.json<AgeGroupSaved>('POST', base(eventId), { body: input }),
    createFromTemplate: (eventId: string, templateId: string) =>
      client.json<AgeGroupsFromTemplate>('POST', `${base(eventId)}/from-template`, {
        body: { templateId },
      }),
    update: (eventId: string, ageGroupId: string, input: Partial<AgeGroupInput>) =>
      client.json<AgeGroupSaved>('PATCH', `${base(eventId)}/${enc(ageGroupId)}`, { body: input }),
    delete: (eventId: string, ageGroupId: string) =>
      client.json<{ reassigned: number }>('DELETE', `${base(eventId)}/${enc(ageGroupId)}`),
  };
}

/** Saved event templates: settings and age groups to start a new event from (roadmap 4.6). */
export function eventTemplatesApi(client: ApiClient) {
  return {
    list: async () =>
      (await client.json<{ templates: EventTemplate[] }>('GET', '/api/event-templates')).templates,
    /** Copies the settings and age groups of the event into a new template. */
    save: async (eventId: string, name: string) =>
      (
        await client.json<{ template: EventTemplate }>('POST', '/api/event-templates', {
          body: { eventId, name },
        })
      ).template,
    delete: (templateId: string) =>
      client.json<undefined>('DELETE', `/api/event-templates/${enc(templateId)}`),
  };
}
