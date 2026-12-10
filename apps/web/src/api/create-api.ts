import { authApi, setupApi } from './auth';
import { certificatesApi } from './certificates';
import { ApiClient } from './client';
import { ageGroupsApi, eventsApi } from './events';
import { privacyApi } from './privacy';
import { publicApi } from './public';
import { registrationsApi, startListApi } from './registrations';
import { resultsApi } from './results';
import type { AppMeta } from './types';
import { timeRecordsApi } from './time-records';
import { usersApi } from './users';

/**
 * All endpoint groups of the API on one object: `api.events.list()`, `api.public.results(id)`.
 * To add an endpoint, add a method to the group file that owns it (see apps/web/README.md).
 */
export function createApi(client: ApiClient = new ApiClient()) {
  return {
    client,
    /** `GET /health`: whether the API and the database are reachable. */
    health: () => client.json<{ status: string; api: string; database: string }>('GET', '/health'),
    /** `GET /api/meta`: version and revision for the page footer. Public. */
    meta: () => client.json<AppMeta>('GET', '/api/meta'),
    setup: setupApi(client),
    auth: authApi(client),
    users: usersApi(client),
    events: eventsApi(client),
    ageGroups: ageGroupsApi(client),
    registrations: registrationsApi(client),
    startList: startListApi(client),
    timeRecords: timeRecordsApi(client),
    results: resultsApi(client),
    certificates: certificatesApi(client),
    privacy: privacyApi(client),
    public: publicApi(client),
  };
}

export type Api = ReturnType<typeof createApi>;
