/**
 * Which results a big display shows (roadmap 2.6): the first ranked finishers, overall or in
 * one age group. Pure, so the choice can be tested without a page.
 */
import type { PublicResultLine } from '../../api';

export const SCOREBOARD_LIMIT = 25;

export interface TopRanked {
  shown: PublicResultLine[];
  /** Ranked results beyond the ones shown. */
  hidden: number;
  /** All ranked results in the selected list. */
  total: number;
}

/**
 * The first `limit` ranked lines. In an age group the rank in that group counts; otherwise the
 * overall rank. Lines without a time or a rank (DNS, DNF, DSQ, incomplete) are not a result a
 * scoreboard celebrates and are left out.
 */
export function topRanked(
  lines: readonly PublicResultLine[],
  inAgeGroup: boolean,
  limit: number = SCOREBOARD_LIMIT,
): TopRanked {
  const rankOf = (line: PublicResultLine): number | undefined =>
    inAgeGroup ? line.ageGroupRank : line.rank;
  const ranked = lines.filter(
    (line) => line.status === 'ok' && line.elapsed !== undefined && rankOf(line) !== undefined,
  );
  const shown = ranked.slice(0, Math.max(0, limit));
  return { shown, hidden: ranked.length - shown.length, total: ranked.length };
}
