import type { Action } from '@open-timing/domain';
import { isAuthorized } from '@open-timing/domain';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { forbidden, unauthorized } from '../http/errors.js';

type Guard = (request: FastifyRequest, reply: FastifyReply) => Promise<void>;

/** Requires an authenticated session (Req 10.2). Responds 401 otherwise. */
export const requireAuth: Guard = (request) => {
  if (request.auth === null) return Promise.reject(unauthorized());
  return Promise.resolve();
};

/**
 * Requires an authenticated user whose role permits `action` (Req 10.8, 10.11): 401 without a
 * session, 403 when the role does not grant the action. `eventIdParam` names the route
 * parameter holding the event id, for per-event timekeeper grants.
 */
export function requireAction(action: Action, eventIdParam?: string): Guard {
  return (request) => {
    const auth = request.auth;
    if (auth === null) return Promise.reject(unauthorized());
    const eventId =
      eventIdParam === undefined
        ? undefined
        : (request.params as Record<string, string | undefined>)[eventIdParam];
    if (!isAuthorized(auth.principal, action, eventId)) return Promise.reject(forbidden());
    return Promise.resolve();
  };
}
