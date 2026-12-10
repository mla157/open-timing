import type { ApiClient } from './client';
import type {
  AccountSession,
  AuditLogEntry,
  AuditLogQuery,
  CreateUserInput,
  EventGrantEntry,
  PublicUser,
  UpdateAccountInput,
  UpdateUserInput,
  UserGrantOverview,
  UserImportReport,
} from './types';

/** User management, timekeeper grants and the audit log (Req 10.1, 10.7, 10.8, 12.7). */
export function usersApi(client: ApiClient) {
  const grants = (eventId: string, userId?: string) =>
    `/api/events/${encodeURIComponent(eventId)}/grants${
      userId === undefined ? '' : `/${encodeURIComponent(userId)}`
    }`;

  return {
    /** Administrator only. */
    list: async () => (await client.json<{ users: PublicUser[] }>('GET', '/api/users')).users,
    create: async (input: CreateUserInput) =>
      (await client.json<{ user: PublicUser }>('POST', '/api/users', { body: input })).user,
    /** Deactivating a user ends all their sessions. */
    update: async (id: string, input: UpdateUserInput) =>
      (
        await client.json<{ user: PublicUser }>('PATCH', `/api/users/${encodeURIComponent(id)}`, {
          body: input,
        })
      ).user,

    /** Update the signed-in user's own display name or password (any role). */
    updateMe: async (input: UpdateAccountInput) =>
      (await client.json<{ user: PublicUser }>('PATCH', '/api/users/me', { body: input })).user,
    /** The signed-in user's sessions, oldest first, including the current one. */
    sessions: async () =>
      (await client.json<{ sessions: AccountSession[] }>('GET', '/api/users/me/sessions')).sessions,
    /** End every session except the current one. */
    logoutOthers: () => client.json<undefined>('POST', '/api/users/me/sessions/logout-others'),
    /** End every session, including the current one. */
    logoutEverywhere: () => client.json<undefined>('DELETE', '/api/users/me/sessions'),

    /** Timekeepers with access to an event. */
    listGrants: async (eventId: string) =>
      (await client.json<{ grants: EventGrantEntry[] }>('GET', grants(eventId))).grants,
    /** Every grant with its event name (administrator). */
    grantsOverview: async () =>
      (await client.json<{ grants: UserGrantOverview[] }>('GET', '/api/users/grants')).grants,
    grant: (eventId: string, userId: string) =>
      client.json<undefined>('PUT', grants(eventId, userId)),
    revoke: (eventId: string, userId: string) =>
      client.json<undefined>('DELETE', grants(eventId, userId)),

    /** Creates the valid rows of a user CSV; existing addresses are skipped. */
    importCsv: (csv: string) =>
      client.json<UserImportReport>('POST', '/api/users/import', { body: { csv } }),

    /** Newest first. Administrator only. */
    auditLog: async (page: AuditLogQuery = {}) =>
      (await client.json<{ entries: AuditLogEntry[] }>('GET', '/api/audit-log', { query: page }))
        .entries,
  };
}
