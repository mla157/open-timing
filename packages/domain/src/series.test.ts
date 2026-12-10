import { describe, expect, it } from 'vitest';
import { buildSeriesRanking, personKey, type SeriesEntry } from './series.js';

const event = (n: number) => ({
  eventId: `e${n}`,
  eventName: `Event ${n}`,
  eventDate: `2024-06-0${n}`,
});

const entry = (n: number, person: string, extra: Partial<SeriesEntry> = {}): SeriesEntry => ({
  ...event(n),
  firstName: person.split(' ')[0] ?? person,
  lastName: person.split(' ')[1] ?? '',
  birthDate: '1990-01-01',
  status: 'ok',
  overallRank: 1,
  anonymized: false,
  ...extra,
});

const options = { scoring: 'sum' as const, minEvents: 1 };

describe('personKey', () => {
  it('normalizes case and whitespace', () => {
    expect(personKey({ firstName: ' Max ', lastName: 'MÜLLER', birthDate: '1990-01-01' })).toBe(
      personKey({ firstName: 'max', lastName: 'müller', birthDate: '1990-01-01' }),
    );
  });

  it('separates people with a different birth date', () => {
    expect(personKey({ firstName: 'Max', lastName: 'Muster', birthDate: '1990-01-01' })).not.toBe(
      personKey({ firstName: 'Max', lastName: 'Muster', birthDate: '1991-01-01' }),
    );
  });
});

describe('buildSeriesRanking', () => {
  it('sums the ranks of one person across events', () => {
    const ranking = buildSeriesRanking(
      [entry(1, 'Max Muster', { overallRank: 3 }), entry(2, 'Max Muster', { overallRank: 2 })],
      options,
    );
    expect(ranking.participantCount).toBe(1);
    const row = ranking.groups[0]?.rows[0];
    expect(row).toMatchObject({ points: 5, scored: 2, rank: 1 });
    expect(row?.cells.map((c) => c.rank)).toEqual([3, 2]);
  });

  it('takes only the best N ranks with best_of', () => {
    const entries = [
      entry(1, 'Max Muster', { overallRank: 5 }),
      entry(2, 'Max Muster', { overallRank: 2 }),
      entry(3, 'Max Muster', { overallRank: 4 }),
    ];
    expect(
      buildSeriesRanking(entries, { scoring: 'best_of', bestOf: 2, minEvents: 1 }).groups[0]
        ?.rows[0]?.points,
    ).toBe(6);
    expect(
      buildSeriesRanking(entries, { scoring: 'best_of', bestOf: 9, minEvents: 1 }).groups[0]
        ?.rows[0]?.points,
    ).toBe(11);
  });

  it('prefers the age-group rank over the overall rank', () => {
    const ranking = buildSeriesRanking(
      [entry(1, 'Max Muster', { overallRank: 7, ageGroupRank: 2 })],
      options,
    );
    expect(ranking.groups[0]?.rows[0]?.points).toBe(2);
    expect(ranking.groups[0]?.rows[0]?.cells[0]?.rank).toBe(2);
  });

  it('shows DNS and DNF but does not score them', () => {
    const ranking = buildSeriesRanking(
      [
        entry(1, 'Max Muster', { overallRank: 1 }),
        entry(2, 'Max Muster', { status: 'DNF' }),
        entry(3, 'Max Muster', { status: 'DNS' }),
      ],
      options,
    );
    const row = ranking.groups[0]?.rows[0];
    expect(row).toMatchObject({ points: 1, scored: 1 });
    expect(row?.cells.map((c) => c.status)).toEqual(['ok', 'DNF', 'DNS']);
  });

  it('lists a person below minEvents without a rank', () => {
    const ranking = buildSeriesRanking(
      [
        entry(1, 'Max Muster', { overallRank: 1 }),
        entry(1, 'Erika Beispiel', { overallRank: 2 }),
        entry(2, 'Erika Beispiel', { overallRank: 3 }),
      ],
      { scoring: 'sum', minEvents: 2 },
    );
    const rows = ranking.groups[0]?.rows ?? [];
    const example = rows.find((r) => r.lastName === 'Beispiel');
    expect(example).toMatchObject({ rank: 1, points: 5 });
    const muster = rows.find((r) => r.lastName === 'Muster');
    expect(muster?.points).toBe(1);
    expect(muster?.rank).toBeUndefined();
    expect(rows[0]?.lastName).toBe('Beispiel');
  });

  it('groups by age group and shares a rank for equal points', () => {
    const ranking = buildSeriesRanking(
      [
        entry(1, 'Max Muster', { overallRank: 1, ageGroupName: 'U15' }),
        entry(1, 'Erika Beispiel', { overallRank: 2, ageGroupName: 'U15' }),
        entry(1, 'Anna Anders', { overallRank: 3, ageGroupName: 'U17' }),
      ],
      options,
    );
    expect(ranking.groups.map((g) => g.ageGroupName)).toEqual(['U15', 'U17']);
    expect(ranking.groups[0]?.rows.map((r) => r.rank)).toEqual([1, 2]);
    expect(ranking.groups[1]?.rows.map((r) => r.rank)).toEqual([1]);

    const tie = buildSeriesRanking(
      [
        entry(1, 'Max Muster', { overallRank: 1, ageGroupName: 'U15' }),
        entry(1, 'Erika Beispiel', { overallRank: 1, ageGroupName: 'U15' }),
        entry(1, 'Anna Anders', { overallRank: 3, ageGroupName: 'U15' }),
      ],
      options,
    );
    expect(tie.groups[0]?.rows.map((r) => r.rank)).toEqual([1, 1, 3]);
  });

  it('uses the latest age group of a person', () => {
    const ranking = buildSeriesRanking(
      [
        entry(1, 'Max Muster', { ageGroupName: 'U15' }),
        entry(2, 'Max Muster', { ageGroupName: 'U17' }),
      ],
      options,
    );
    expect(ranking.groups.map((g) => g.ageGroupName)).toEqual(['U17']);
  });

  it('skips anonymized registrations and sorts the events by date', () => {
    const ranking = buildSeriesRanking(
      [
        entry(2, 'Max Muster', { anonymized: true }),
        entry(1, 'Erika Beispiel'),
        entry(2, 'Erika Beispiel'),
      ],
      options,
    );
    expect(ranking.participantCount).toBe(1);
    expect(ranking.events.map((e) => e.eventId)).toEqual(['e1', 'e2']);
  });
});
