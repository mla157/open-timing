import { describe, expect, it } from 'vitest';
import type { PublicResultLine } from '../../api';
import { SCOREBOARD_LIMIT, topRanked } from './top-results';

function line(overrides: Partial<PublicResultLine>): PublicResultLine {
  return {
    registrationId: `r-${overrides.startNumber ?? 0}`,
    name: `Person ${overrides.startNumber ?? 0}`,
    status: 'ok',
    elapsed: '10:00,0',
    certificateAvailable: false,
    ...overrides,
  };
}

describe('topRanked', () => {
  it('takes the first ranked finishers and counts the rest', () => {
    const lines = Array.from({ length: 30 }, (_, i) =>
      line({ rank: i + 1, ageGroupRank: i + 1, startNumber: i + 1 }),
    );
    const ranked = topRanked(lines, false);
    expect(ranked.shown).toHaveLength(SCOREBOARD_LIMIT);
    expect(ranked.total).toBe(30);
    expect(ranked.hidden).toBe(5);
    expect(ranked.shown[0]?.rank).toBe(1);
    expect(ranked.shown.at(-1)?.rank).toBe(SCOREBOARD_LIMIT);
  });

  it('leaves out statuses and lines without a time or the relevant rank', () => {
    const dnf = line({ registrationId: 'dnf', status: 'DNF' });
    delete dnf.rank;
    delete dnf.elapsed;
    const noTime = line({ registrationId: 'no-time', rank: 2 });
    delete noTime.elapsed;
    const lines = [
      line({ registrationId: 'winner', rank: 1, ageGroupRank: 2 }),
      dnf,
      noTime,
      line({ registrationId: 'group-only', rank: 9, ageGroupRank: 1 }),
    ];
    expect(topRanked(lines, false).shown.map((l) => l.registrationId)).toEqual([
      'winner',
      'group-only',
    ]);
    // In the age group the order of the input (already ranked by the server) is kept, and a
    // missing age-group rank drops out.
    expect(topRanked(lines, true).shown.map((l) => l.registrationId)).toEqual([
      'winner',
      'group-only',
    ]);
  });

  it('returns an empty board for no ranked results', () => {
    expect(topRanked([], false)).toEqual({ shown: [], hidden: 0, total: 0 });
  });
});
