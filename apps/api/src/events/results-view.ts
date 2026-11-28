/**
 * Results as shown to visitors and written to exports (Req 7.6, 7.9, 19.8). Elapsed times are
 * the stored truncated values formatted at the event's resolution; nothing is rounded.
 */
import { ANONYMIZED_NAME, formatElapsed } from '@open-timing/domain';
import type { Event, ResultStatus } from '@open-timing/shared';
import type { Repositories } from '../db/repositories.js';

export interface ResultLine {
  registrationId: string;
  /** Overall rank; absent for registrations without a ranked time. */
  rank?: number;
  ageGroupRank?: number;
  startNumber?: number;
  firstName: string;
  lastName: string;
  /** Name parts as shown to the visitor: abbreviated when the event uses abbreviated names. */
  displayFirstName: string;
  displayLastName: string;
  /** Both display parts joined. */
  displayName: string;
  ageGroupId?: string;
  ageGroupName?: string;
  gender: string;
  status: ResultStatus;
  elapsedMs?: number;
  /** Formatted at the event resolution in the requested locale. */
  elapsed?: string;
}

/** "Max Muster" becomes "Max M." (Req 7.9). Anonymized participants show no surname. */
export function abbreviateName(
  firstName: string,
  lastName: string,
  anonymized: boolean,
): { first: string; last: string } {
  if (anonymized) return { first: ANONYMIZED_NAME, last: '' };
  // NFC first, so "Ö" typed as O plus a combining mark keeps its umlaut as the initial.
  const initial = Array.from(lastName.trim().normalize('NFC'))[0];
  return { first: firstName.trim(), last: initial === undefined ? '' : `${initial}.` };
}

const STATUS_ORDER: Record<ResultStatus, number> = {
  ok: 0,
  incomplete: 1,
  DNF: 2,
  DSQ: 3,
  DNS: 4,
};

/**
 * Ranked registrations first (by overall rank), then those with a status. Registrations that
 * have not finished yet (status ok, no time) are not listed.
 */
export async function buildResultLines(
  repos: Repositories,
  event: Event,
  locale: string,
  options: { abbreviate: boolean },
): Promise<ResultLine[]> {
  const [registrations, results, groups] = await Promise.all([
    repos.registrations.listByEvent(event.id),
    repos.results.listByEvent(event.id),
    repos.ageGroups.listByEvent(event.id),
  ]);
  const byId = new Map(registrations.map((r) => [r.id, r]));
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const lines: ResultLine[] = [];
  for (const result of results) {
    const reg = byId.get(result.registrationId);
    if (reg === undefined) continue;
    if (result.status === 'ok' && result.elapsedTruncatedMs === undefined) continue;
    const name = groupName.get(reg.ageGroupId ?? '');
    const shown = options.abbreviate
      ? abbreviateName(reg.firstName, reg.lastName, reg.anonymized)
      : { first: reg.firstName, last: reg.lastName };
    lines.push({
      registrationId: reg.id,
      ...(result.overallRank !== undefined ? { rank: result.overallRank } : {}),
      ...(result.ageGroupRank !== undefined ? { ageGroupRank: result.ageGroupRank } : {}),
      ...(reg.startNumber !== undefined ? { startNumber: reg.startNumber } : {}),
      firstName: reg.firstName,
      lastName: reg.lastName,
      displayFirstName: shown.first,
      displayLastName: shown.last,
      displayName: `${shown.first} ${shown.last}`.trim(),
      ...(reg.ageGroupId !== undefined ? { ageGroupId: reg.ageGroupId } : {}),
      ...(name !== undefined ? { ageGroupName: name } : {}),
      gender: reg.gender,
      status: result.status,
      ...(result.elapsedTruncatedMs !== undefined
        ? {
            elapsedMs: result.elapsedTruncatedMs,
            elapsed: formatElapsed(result.elapsedTruncatedMs, event.timeResolution, locale),
          }
        : {}),
    });
  }
  return lines.sort(
    (a, b) =>
      (a.rank ?? Infinity) - (b.rank ?? Infinity) ||
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      (a.startNumber ?? Infinity) - (b.startNumber ?? Infinity) ||
      a.registrationId.localeCompare(b.registrationId),
  );
}

/** Sort for an age group view: by the rank within the group. */
export function sortByAgeGroupRank(lines: readonly ResultLine[]): ResultLine[] {
  return [...lines].sort(
    (a, b) =>
      (a.ageGroupRank ?? Infinity) - (b.ageGroupRank ?? Infinity) ||
      STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
      (a.startNumber ?? Infinity) - (b.startNumber ?? Infinity) ||
      a.registrationId.localeCompare(b.registrationId),
  );
}

/** A certificate is offered for a valid, ranked result only (Req 9.1, 9.6). */
export function isCertificateEligible(line: ResultLine): boolean {
  return line.status === 'ok' && line.rank !== undefined && line.elapsed !== undefined;
}
