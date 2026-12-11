import type { Principal } from '@open-timing/domain';
import type { FastifyBaseLogger } from 'fastify';
import type { AttemptLimiterLike } from './auth/limiter.js';
import type { AppConfig } from './config.js';
import type { Store, UserRow } from './db/repositories.js';
import type { EventBus } from './events/event-bus.js';
import type { Mailer } from './mailer.js';

export interface AppContext {
  config: AppConfig;
  store: Store;
  mailer: Mailer;
  /** Epoch milliseconds. Injectable for tests. */
  now: () => number;
  /** Failed logins per account (Req 10.5). */
  loginLimiter: AttemptLimiterLike;
  /** Password-reset requests per account; throttles email sending. */
  resetLimiter: AttemptLimiterLike;
  /** Public self-registration submissions per client address (Req 1, 12.2). */
  registrationLimiter: AttemptLimiterLike;
  /** Failed results access password attempts per client address (Req 8.4). */
  accessLimiter: AttemptLimiterLike;
  /** Public certificate downloads per client address; PDF generation is comparatively expensive. */
  certificateLimiter: AttemptLimiterLike;
  log: FastifyBaseLogger;
  /** Fan-out of committed time record changes to SSE streams (Req 5.9). */
  bus: EventBus;
  /** Interval of SSE heartbeat comments, ms. */
  sseHeartbeatMs: number;
}

export interface AuthContext {
  user: UserRow;
  principal: Principal;
  sessionId: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
    /** Server clock (epoch ms) when the request reached the API, for clock-offset measurement. */
    receivedAt: number;
  }
}

export type PublicUser = Omit<UserRow, 'passwordHash'>;

export function toPublicUser(user: UserRow): PublicUser {
  const { passwordHash: _omit, ...rest } = user;
  void _omit;
  return rest;
}
