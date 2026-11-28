/**
 * Session-scoped access to the results of a password-protected event (Req 8.1, 8.2, 8.5).
 *
 * After the correct password the server sets a session cookie (no expiry, so it ends with the
 * browser session) scoped to the event. Its value is an HMAC of the event id keyed with the stored
 * password hash. The hash is secret and contains a random salt, so the cookie cannot be forged,
 * and changing or removing the password invalidates every cookie issued before.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Event } from '@open-timing/shared';
import type { AppContext } from '../context.js';
import { HttpError } from '../http/errors.js';
import { verifyPassword } from './passwords.js';

export const RESULTS_ACCESS_COOKIE_PREFIX = 'ot_results_';

export function accessCookieName(eventId: string): string {
  return `${RESULTS_ACCESS_COOKIE_PREFIX}${eventId}`;
}

function accessToken(event: Pick<Event, 'id'>, passwordHash: string): string {
  return createHmac('sha256', passwordHash)
    .update(`results-access:${event.id}`)
    .digest('base64url');
}

function constantTimeEquals(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Whether the request may see the results: no password set, or a valid access cookie. */
export function hasResultsAccess(request: FastifyRequest, event: Event): boolean {
  if (event.accessPasswordHash === undefined) return true;
  const cookie = request.cookies[accessCookieName(event.id)];
  return (
    cookie !== undefined && constantTimeEquals(cookie, accessToken(event, event.accessPasswordHash))
  );
}

/** 401 with a code the frontend uses to show the password form. */
export function accessRequired(): HttpError {
  return new HttpError(401, 'access_password_required', 'The access password is required.');
}

export function grantResultsAccess(
  ctx: AppContext,
  reply: FastifyReply,
  event: Event,
  passwordHash: string,
): void {
  void reply.setCookie(accessCookieName(event.id), accessToken(event, passwordHash), {
    httpOnly: true,
    sameSite: 'strict',
    secure: ctx.config.publicUrl.startsWith('https:'),
    path: '/api/public/events',
  });
}

export async function checkAccessPassword(event: Event, password: string): Promise<boolean> {
  return event.accessPasswordHash !== undefined
    ? verifyPassword(event.accessPasswordHash, password)
    : false;
}
