import type { Registration, Result, TimeRecord, TimeResolution } from '@open-timing/shared';
import { elapsedMs, resolutionStepMs, truncateMs } from './time-resolution.js';

/** Minimal registration data needed to compute results. */
export type ResultRegistration = Pick<Registration, 'id' | 'participationStatus' | 'ageGroupId'>;

/** Only the fields results may read. `serverReceivedAt` is deliberately excluded (Req 5.11). */
export type ResultRecord = Pick<
  TimeRecord,
  'registrationId' | 'type' | 'effectiveTimeMs' | 'deleted'
>;

/**
 * Standard competition ranking ("1224") over truncated times.
 * Returns the rank of each input, in input order.
 */
export function rankTruncated(times: readonly number[]): number[] {
  const sorted = [...times].sort((a, b) => a - b);
  const firstIndex = new Map<number, number>();
  sorted.forEach((t, i) => {
    if (!firstIndex.has(t)) firstIndex.set(t, i);
  });
  return times.map((t) => (firstIndex.get(t) ?? 0) + 1);
}

/**
 * Computes results for all registrations from effective times (Req 5.6-5.8, 7.1-7.3, 19.5-19.7).
 * - Non-deleted records only; the earliest start and earliest finish record count.
 * - DNS/DNF/DSQ keep their status and receive no time or rank.
 * - A finish without a start is "incomplete" (no elapsed time, no rank).
 * - Ranks are ordered by truncated elapsed time, overall and per age group.
 */
export function calculateResults(
  registrations: readonly ResultRegistration[],
  records: readonly ResultRecord[],
  resolution: TimeResolution,
): Result[] {
  const step = resolutionStepMs(resolution);
  const starts = new Map<string, number>();
  const finishes = new Map<string, number>();
  for (const rec of records) {
    if (rec.deleted || rec.registrationId === undefined) continue;
    const target = rec.type === 'start' ? starts : finishes;
    const prev = target.get(rec.registrationId);
    if (prev === undefined || rec.effectiveTimeMs < prev) {
      target.set(rec.registrationId, rec.effectiveTimeMs);
    }
  }

  const results: Result[] = registrations.map((reg) => {
    const status = reg.participationStatus;
    if (status !== 'ok') return { registrationId: reg.id, status };
    const start = starts.get(reg.id);
    const finish = finishes.get(reg.id);
    if (finish !== undefined && start === undefined) {
      return { registrationId: reg.id, status: 'incomplete' };
    }
    if (start !== undefined && finish !== undefined) {
      // A finish before its start cannot be a valid elapsed time (wrong assignment, clock jump).
      // Treat it like a missing start instead of ranking a negative time.
      if (finish < start) return { registrationId: reg.id, status: 'incomplete' };
      const full = elapsedMs(start, finish);
      return {
        registrationId: reg.id,
        status: 'ok',
        elapsedMsFull: full,
        elapsedTruncatedMs: truncateMs(full, step),
      };
    }
    return { registrationId: reg.id, status: 'ok' };
  });

  const ageGroupOf = new Map(registrations.map((r) => [r.id, r.ageGroupId]));
  const ranked = results.filter((r) => r.status === 'ok' && r.elapsedTruncatedMs !== undefined);

  const overall = rankTruncated(ranked.map((r) => r.elapsedTruncatedMs as number));
  ranked.forEach((r, i) => {
    const rank = overall[i];
    if (rank !== undefined) r.overallRank = rank;
  });

  const byGroup = new Map<string, Result[]>();
  for (const r of ranked) {
    const g = ageGroupOf.get(r.registrationId);
    if (g === undefined) continue;
    const list = byGroup.get(g);
    if (list) list.push(r);
    else byGroup.set(g, [r]);
  }
  for (const list of byGroup.values()) {
    const ranks = rankTruncated(list.map((r) => r.elapsedTruncatedMs as number));
    list.forEach((r, i) => {
      const rank = ranks[i];
      if (rank !== undefined) r.ageGroupRank = rank;
    });
  }
  return results;
}
