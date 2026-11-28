import { describe, expect, it } from 'vitest';
import { AttemptLimiter } from './attempt-limiter.js';
import { isAuthorized, type Principal } from './authorization.js';

const MIN = 60_000;

function make() {
  let t = 1_000_000;
  const limiter = new AttemptLimiter({ now: () => t });
  return { limiter, advance: (ms: number) => (t += ms) };
}

describe('AttemptLimiter', () => {
  it('allows 5 failures and blocks on the 6th within the window', () => {
    const { limiter } = make();
    for (let i = 0; i < 5; i++) expect(limiter.recordFailure('a').blocked).toBe(false);
    expect(limiter.check('a').blocked).toBe(false);
    expect(limiter.recordFailure('a').blocked).toBe(true);
    expect(limiter.check('a').blocked).toBe(true);
  });

  it('unblocks after 10 minutes', () => {
    const { limiter, advance } = make();
    for (let i = 0; i < 6; i++) limiter.recordFailure('a');
    advance(10 * MIN - 1);
    expect(limiter.check('a').blocked).toBe(true);
    advance(1);
    expect(limiter.check('a').blocked).toBe(false);
  });

  it('does not block when failures are spread beyond the window', () => {
    const { limiter, advance } = make();
    for (let i = 0; i < 20; i++) {
      expect(limiter.recordFailure('a').blocked).toBe(false);
      advance(3 * MIN);
    }
  });

  it('tracks keys independently and resets on success', () => {
    const { limiter } = make();
    for (let i = 0; i < 5; i++) limiter.recordFailure('a');
    limiter.recordSuccess('a');
    expect(limiter.recordFailure('a').blocked).toBe(false);
    expect(limiter.check('b').blocked).toBe(false);
  });
});

describe('isAuthorized', () => {
  const admin: Principal = { userId: 'u1', roles: ['administrator'], eventGrants: [] };
  const organizer: Principal = { userId: 'u2', roles: ['organizer'], eventGrants: [] };
  const timekeeper: Principal = { userId: 'u3', roles: ['timekeeper'], eventGrants: ['e1'] };

  it('lets administrators do everything', () => {
    expect(isAuthorized(admin, 'user.manage')).toBe(true);
    expect(isAuthorized(admin, 'event.manage', 'e9')).toBe(true);
  });

  it('forbids organizers from user management', () => {
    expect(isAuthorized(organizer, 'user.manage')).toBe(false);
    expect(isAuthorized(organizer, 'event.manage', 'e1')).toBe(true);
  });

  it('limits timekeepers to recording on granted events only', () => {
    expect(isAuthorized(timekeeper, 'timeRecord.record', 'e1')).toBe(true);
    expect(isAuthorized(timekeeper, 'timeRecord.record', 'e2')).toBe(false);
    expect(isAuthorized(timekeeper, 'timeRecord.record')).toBe(false);
    expect(isAuthorized(timekeeper, 'event.manage', 'e1')).toBe(false);
    expect(isAuthorized(timekeeper, 'user.manage')).toBe(false);
  });

  it('denies principals without roles', () => {
    expect(
      isAuthorized({ userId: 'x', roles: [], eventGrants: ['e1'] }, 'timeRecord.view', 'e1'),
    ).toBe(false);
  });
});
