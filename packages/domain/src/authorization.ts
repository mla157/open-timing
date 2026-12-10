/** Role/action authorization matrix with per-event timekeeper grants (Req 10.8, 10.11). */
import type { Role } from '@open-timing/shared';

export const ACTIONS = [
  'user.manage',
  'event.create',
  'event.manage',
  'registration.manage',
  'results.manage',
  'series.manage',
  'timeRecord.record',
  'timeRecord.view',
] as const;
export type Action = (typeof ACTIONS)[number];

/** Actions a role may perform. Event-scoped actions for timekeepers also need a grant. */
export const ROLE_ACTIONS: Readonly<Record<Role, ReadonlySet<Action>>> = {
  administrator: new Set<Action>(ACTIONS),
  organizer: new Set<Action>([
    'event.create',
    'event.manage',
    'registration.manage',
    'results.manage',
    'series.manage',
    'timeRecord.record',
    'timeRecord.view',
  ]),
  timekeeper: new Set<Action>(['timeRecord.record', 'timeRecord.view']),
};

export interface Principal {
  userId: string;
  roles: readonly Role[];
  /** Event ids for which a timekeeper has been granted access. */
  eventGrants: readonly string[];
}

/**
 * Returns true when the principal may perform the action. `eventId` is required for
 * event-scoped checks by timekeepers: they only act on events they were granted (Req 10.8).
 * Administrators and organizers are not restricted by grants.
 */
export function isAuthorized(principal: Principal, action: Action, eventId?: string): boolean {
  for (const role of principal.roles) {
    if (!ROLE_ACTIONS[role].has(action)) continue;
    if (role !== 'timekeeper') return true;
    if (eventId !== undefined && principal.eventGrants.includes(eventId)) return true;
  }
  return false;
}
