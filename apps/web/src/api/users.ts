import type { ApiClient } from './client';
import type {
  AuditLogEntry,
  CreateUserInput,
  EventGrantEntry,
  PublicUser,
  UpdateUserInput,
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

    /** Timekeepers with access to an event. */
    listGrants: async (eventId: string) =>
      (await client.json<{ grants: EventGrantEntry[] }>('GET', grants(eventId))).grants,
    grant: (eventId: string, userId: string) =>
      client.json<undefined>('PUT', grants(eventId, userId)),
    revoke: (eventId: string, userId: string) =>
      client.json<undefined>('DELETE', grants(eventId, userId)),

    /** Newest first. Administrator only. */
    auditLog: async (page: { limit?: number; offset?: number } = {}) =>
      (await client.json<{ entries: AuditLogEntry[] }>('GET', '/api/audit-log', { query: page }))
        .entries,
  };
}
