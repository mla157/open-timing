/**
 * Series / championship ranking: aggregates the results of several events into one table per
 * class (see `docs/spec/series-ranking.md`). Pure: the caller loads the registrations and results.
 */
import type { ResultStatus, SeriesScoring } from '@open-timing/shared';

/** One person's participation in one event of a series. */
export interface SeriesEntry {
  eventId: string;
  eventName: string;
  /** ISO date, used to order the events and to pick the latest data of a person. */
  eventDate: string;
  firstName: string;
  lastName: string;
  birthDate: string;
  ageGroupName?: string;
  /** Anonymized registrations are never linked across events. */
  anonymized: boolean;
  status: ResultStatus;
  overallRank?: number;
  ageGroupRank?: number;
  elapsedTruncatedMs?: number;
}

export interface SeriesRankingOptions {
  scoring: SeriesScoring;
  /** Counted ranks for `best_of`; absent or larger than the results counts all of them. */
  bestOf?: number;
  /** Minimum number of scored results for a participant to be ranked. */
  minEvents: number;
}

/** A person's result at one event, as shown in the series table. */
export interface SeriesCell {
  eventId: string;
  eventName: string;
  eventDate: string;
  status: ResultStatus;
  /** Rank used for the score (age-group rank when present, else overall rank). */
  rank?: number;
  elapsedTruncatedMs?: number;
}

export interface SeriesRankingRow {
  /** Normalized identity: last name, first name and birth date. */
  key: string;
  firstName: string;
  lastName: string;
  ageGroupName?: string;
  /** Competition rank within the class by points; absent when not ranked. */
  rank?: number;
  /** Sum of the counted ranks. */
  points: number;
  /** Number of results that scored (status ok with a rank). */
  scored: number;
  cells: SeriesCell[];
}

export interface SeriesRankingGroup {
  /** Age-group name; absent for participants without one. */
  ageGroupName?: string;
  rows: SeriesRankingRow[];
}

export interface SeriesEventRef {
  eventId: string;
  eventName: string;
  eventDate: string;
}

export interface SeriesRanking {
  /** Events that have participants, sorted by date (columns of the table). */
  events: SeriesEventRef[];
  /** Distinct participants (anonymized registrations excluded). */
  participantCount: number;
  groups: SeriesRankingGroup[];
}

function normalizeName(value: string): string {
  return value.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Identity of a person across events. Registrations are event-local, so the triple of last
 * name, first name and birth date is the only stable data. Normalized (NFC, trimmed, collapsed
 * whitespace, lowercased) so that "Müller" and " müller " match.
 */
export function personKey(
  entry: Pick<SeriesEntry, 'firstName' | 'lastName' | 'birthDate'>,
): string {
  return [normalizeName(entry.lastName), normalizeName(entry.firstName), entry.birthDate].join(
    '\u0000',
  );
}

function compareEntries(a: SeriesEntry, b: SeriesEntry): number {
  if (a.eventDate !== b.eventDate) return a.eventDate < b.eventDate ? -1 : 1;
  return a.eventId < b.eventId ? -1 : a.eventId > b.eventId ? 1 : 0;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareNames(a: SeriesRankingRow, b: SeriesRankingRow): number {
  return (
    compareText(normalizeName(a.lastName), normalizeName(b.lastName)) ||
    compareText(normalizeName(a.firstName), normalizeName(b.firstName)) ||
    compareText(a.key, b.key)
  );
}

/**
 * Builds the ranked table of a series (Req: roadmap 3.1).
 *
 * - A person is one row, matched by {@link personKey}; anonymized registrations are skipped.
 * - A result scores when its status is `ok` and it has a rank; the age-group rank is preferred
 *   over the overall rank. DNS, DNF, DSQ and incomplete results are shown but score nothing.
 * - `sum` adds all scored ranks, `best_of` the lowest `bestOf` of them.
 * - Rows are grouped by the age-group name of the person's latest registration with a group,
 *   and ranked within the group (competition ranking, equal points share a rank).
 * - A person with fewer than `minEvents` scored results is listed but not ranked.
 */
export function buildSeriesRanking(
  entries: readonly SeriesEntry[],
  options: SeriesRankingOptions,
): SeriesRanking {
  const byPerson = new Map<string, SeriesEntry[]>();
  const events = new Map<string, SeriesEventRef>();
  for (const entry of entries) {
    if (entry.anonymized) continue;
    events.set(entry.eventId, {
      eventId: entry.eventId,
      eventName: entry.eventName,
      eventDate: entry.eventDate,
    });
    const key = personKey(entry);
    const list = byPerson.get(key);
    if (list) list.push(entry);
    else byPerson.set(key, [entry]);
  }

  const rows: SeriesRankingRow[] = [];
  for (const [key, list] of byPerson) {
    const ordered = [...list].sort(compareEntries);
    const latest = ordered[ordered.length - 1];
    if (latest === undefined) continue;
    // The age group of the latest registration that has one.
    const latestGroup = [...ordered].reverse().find((e) => e.ageGroupName !== undefined);
    const cells: SeriesCell[] = ordered.map((entry) => {
      const rank = entry.status === 'ok' ? (entry.ageGroupRank ?? entry.overallRank) : undefined;
      return {
        eventId: entry.eventId,
        eventName: entry.eventName,
        eventDate: entry.eventDate,
        status: entry.status,
        ...(rank !== undefined ? { rank } : {}),
        ...(entry.elapsedTruncatedMs !== undefined
          ? { elapsedTruncatedMs: entry.elapsedTruncatedMs }
          : {}),
      };
    });
    const ranks = cells
      .map((cell) => cell.rank)
      .filter((rank): rank is number => rank !== undefined)
      .sort((a, b) => a - b);
    const counted =
      options.scoring === 'best_of' ? ranks.slice(0, options.bestOf ?? ranks.length) : ranks;
    rows.push({
      key,
      firstName: latest.firstName,
      lastName: latest.lastName,
      ...(latestGroup?.ageGroupName !== undefined
        ? { ageGroupName: latestGroup.ageGroupName }
        : {}),
      points: counted.reduce((sum, rank) => sum + rank, 0),
      scored: ranks.length,
      cells,
    });
  }

  const groups = new Map<string, SeriesRankingRow[]>();
  for (const row of rows) {
    const group = row.ageGroupName ?? '';
    const list = groups.get(group);
    if (list) list.push(row);
    else groups.set(group, [row]);
  }

  const ranked = (row: SeriesRankingRow) => row.scored >= options.minEvents;
  const result: SeriesRankingGroup[] = [];
  for (const [name, list] of groups) {
    const sorted = [...list].sort(
      (a, b) =>
        Number(ranked(b)) - Number(ranked(a)) ||
        (ranked(a) ? a.points - b.points : 0) ||
        b.scored - a.scored ||
        compareNames(a, b),
    );
    let previousPoints: number | undefined;
    let previousRank = 0;
    sorted.forEach((row, index) => {
      if (!ranked(row)) return;
      if (row.points !== previousPoints) {
        previousRank = index + 1;
        previousPoints = row.points;
      }
      row.rank = previousRank;
    });
    result.push({ ...(name !== '' ? { ageGroupName: name } : {}), rows: sorted });
  }
  result.sort((a, b) => {
    // Classes by name; participants without a group last.
    const an = a.ageGroupName ?? '\uffff';
    const bn = b.ageGroupName ?? '\uffff';
    return an < bn ? -1 : an > bn ? 1 : 0;
  });

  return {
    events: [...events.values()].sort((a, b) =>
      a.eventDate !== b.eventDate
        ? a.eventDate < b.eventDate
          ? -1
          : 1
        : a.eventId < b.eventId
          ? -1
          : a.eventId > b.eventId
            ? 1
            : 0,
    ),
    participantCount: byPerson.size,
    groups: result,
  };
}
