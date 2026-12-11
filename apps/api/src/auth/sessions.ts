/**
 * Sessions with inactivity expiry (Req 10.3, 10.7).
 * The bearer token is random; only its SHA-256 is stored, so a database leak yields no usable
 * sessions.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { Principal } from '@open-timing/domain';
import type { AppContext, AuthContext } from '../context.js';
import type { Repositories } from '../db/repositories.js';

export const SESSION_COOKIE = 'open_timing_session';
/** `lastSeenAt` is refreshed at most this often, to avoid a write per request. */
export const SESSION_TOUCH_INTERVAL_MS = 10_000;

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Creates a session and returns the token to hand to the client. */
export async function createSession(
  ctx: AppContext,
  userId: string,
  repos: Repositories = ctx.store.repos,
): Promise<string> {
  const token = newToken();
  const now = ctx.now();
  await repos.sessions.insert({ id: sha256Hex(token), userId, createdAt: now, lastSeenAt: now });
  return token;
}

/** Resolves a token to the authenticated user, or null when unknown, idle too long, or deactivated. */
export async function resolveSession(ctx: AppContext, token: string): Promise<AuthContext | null> {
  const { repos } = ctx.store;
  const id = sha256Hex(token);
  const session = await repos.sessions.find(id);
  if (session === undefined) return null;
  const now = ctx.now();
  if (now - session.lastSeenAt > ctx.config.sessionTimeoutMs) {
    await repos.sessions.delete(id);
    return null;
  }
  if (now - session.createdAt > ctx.config.absoluteSessionTimeoutMs) {
    await repos.sessions.delete(id);
    return null;
  }
  const user = await repos.users.findById(session.userId);
  if (user === undefined || !user.active) {
    await repos.sessions.delete(id);
    return null;
  }
  if (now - session.lastSeenAt >= SESSION_TOUCH_INTERVAL_MS) await repos.sessions.touch(id, now);
  const grants = user.roles.includes('timekeeper')
    ? (await repos.eventGrants.listForUser(user.id)).map((g) => g.eventId)
    : [];
  const principal: Principal = { userId: user.id, roles: user.roles, eventGrants: grants };
  return { user, principal, sessionId: id };
}

export async function endSession(ctx: AppContext, sessionId: string): Promise<void> {
  await ctx.store.repos.sessions.delete(sessionId);
}
