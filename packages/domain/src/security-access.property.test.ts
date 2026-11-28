import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import type { Role } from '@open-timing/shared';
import { AttemptLimiter } from './attempt-limiter.js';
import { ACTIONS, ROLE_ACTIONS, isAuthorized, type Principal } from './authorization.js';

const MIN = 60_000;
const ROLES: Role[] = ['administrator', 'organizer', 'timekeeper'];

describe('AttemptLimiter properties', () => {
  it('Feature: open-timing, Property 24: Login and access lockout after repeated failures', () => {
    // **Validates: Requirements 7.2, 7.3, 7.10, 19.5, 19.6**
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 4 * MIN }), { maxLength: 40 }), (gaps) => {
        let t = 1_000_000;
        const limiter = new AttemptLimiter({ now: () => t });
        const accepted: number[] = [];
        let lockedUntil = -1;
        for (const gap of gaps) {
          t += gap;
          const expectBlocked = t < lockedUntil;
          expect(limiter.check('k').blocked).toBe(expectBlocked);
          const status = limiter.recordFailure('k');
          if (expectBlocked) {
            expect(status.blocked).toBe(true);
            expect(status.blockedUntil).toBe(lockedUntil);
            continue;
          }
          accepted.push(t);
          const inWindow = accepted.filter((x) => x > t - 10 * MIN).length;
          if (inWindow > 5) {
            expect(status.blocked).toBe(true);
            expect(status.blockedUntil).toBe(t + 10 * MIN);
            lockedUntil = t + 10 * MIN;
            accepted.length = 0;
          } else {
            expect(status.blocked).toBe(false);
          }
        }
      }),
      { numRuns: 100 },
    );
  });

  it('Feature: open-timing, Property 24: Login and access lockout after repeated failures (keys are independent)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 6, max: 12 }), (n) => {
        const limiter = new AttemptLimiter({ now: () => 5 });
        for (let i = 0; i < n; i++) limiter.recordFailure('a');
        expect(limiter.check('a').blocked).toBe(true);
        expect(limiter.check('b').blocked).toBe(false);
      }),
      { numRuns: 100 },
    );
  });
});

describe('isAuthorized properties', () => {
  const principalArb = fc.record({
    userId: fc.string(),
    roles: fc.subarray(ROLES),
    eventGrants: fc.array(fc.constantFrom('e1', 'e2', 'e3'), { maxLength: 3 }),
  });

  it('Feature: open-timing, Property 25: Role authorization matrix', () => {
    // **Validates: Requirements 5.6, 5.7, 5.8, 5.11, 7.1**
    fc.assert(
      fc.property(
        principalArb,
        fc.constantFrom(...ACTIONS),
        fc.option(fc.constantFrom('e1', 'e2', 'e3', 'e4'), { nil: undefined }),
        (p: Principal, action, eventId) => {
          const expected = p.roles.some((role) => {
            if (!ROLE_ACTIONS[role].has(action)) return false;
            if (role !== 'timekeeper') return true;
            return eventId !== undefined && p.eventGrants.includes(eventId);
          });
          expect(isAuthorized(p, action, eventId)).toBe(expected);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('Feature: open-timing, Property 25: Role authorization matrix (no role, no access; timekeepers need a grant)', () => {
    fc.assert(
      fc.property(fc.constantFrom(...ACTIONS), fc.constantFrom('e1', 'e2'), (action, eventId) => {
        expect(
          isAuthorized({ userId: 'u', roles: [], eventGrants: [eventId] }, action, eventId),
        ).toBe(false);
        const tk: Principal = { userId: 'u', roles: ['timekeeper'], eventGrants: [] };
        expect(isAuthorized(tk, 'timeRecord.record', eventId)).toBe(false);
        expect(isAuthorized({ ...tk, eventGrants: [eventId] }, 'timeRecord.record', eventId)).toBe(
          true,
        );
        expect(isAuthorized({ ...tk, eventGrants: [eventId] }, 'user.manage', eventId)).toBe(false);
        const admin: Principal = { userId: 'a', roles: ['administrator'], eventGrants: [] };
        expect(isAuthorized(admin, action)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});
