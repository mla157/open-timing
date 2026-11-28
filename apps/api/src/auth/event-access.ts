/**
 * Per-event access rules (Req 2.2, 10.8). Role checks (`requireAction`) only say what a role may
 * do in general; these helpers add which events the user may do it on.
 */
import type { Event } from '@open-timing/shared';
import type { AppContext, AuthContext } from '../context.js';
import { forbidden, notFound, unauthorized } from '../http/errors.js';

/** Administrators manage every event; organizers the events they own (Req 2.2). */
export function canManageEvent(auth: AuthContext, event: Pick<Event, 'id' | 'ownerId'>): boolean {
  const { roles, userId } = auth.principal;
  if (roles.includes('administrator')) return true;
  return roles.includes('organizer') && event.ownerId === userId;
}

/** Managers may view the event; timekeepers only the events they were granted (Req 10.8). */
export function canViewEvent(auth: AuthContext, event: Pick<Event, 'id' | 'ownerId'>): boolean {
  if (canManageEvent(auth, event)) return true;
  const { roles, eventGrants } = auth.principal;
  return roles.includes('timekeeper') && eventGrants.includes(event.id);
}

/** Loads an event the caller may manage: 401 without session, 404 unknown, 403 not permitted. */
export async function loadManagedEvent(
  ctx: AppContext,
  auth: AuthContext | null,
  eventId: string,
): Promise<Event> {
  if (auth === null) throw unauthorized();
  const event = await ctx.store.repos.events.findById(eventId);
  if (event === undefined) throw notFound('Event not found.');
  if (!canManageEvent(auth, event)) throw forbidden();
  return event;
}

/** Loads an event the caller may view. */
export async function loadViewableEvent(
  ctx: AppContext,
  auth: AuthContext | null,
  eventId: string,
): Promise<Event> {
  if (auth === null) throw unauthorized();
  const event = await ctx.store.repos.events.findById(eventId);
  if (event === undefined) throw notFound('Event not found.');
  if (!canViewEvent(auth, event)) throw forbidden();
  return event;
}
