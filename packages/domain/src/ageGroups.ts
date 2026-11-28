import type {
  AgeBasis,
  AgeGroup,
  AssignmentStatus,
  Gender,
  GenderFilter,
  IsoDate,
} from '@open-timing/shared';

function parseIsoDate(value: IsoDate): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) {
    throw new RangeError(`Invalid ISO date: ${value}`);
  }
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

/**
 * Age of a participant (Req 3.6, 3.7).
 * - `event_date`: full years completed on the event date.
 * - `event_year`: event year minus birth year.
 */
export function computeAge(birthDate: IsoDate, eventDate: IsoDate, basis: AgeBasis): number {
  const birth = parseIsoDate(birthDate);
  const event = parseIsoDate(eventDate);
  if (basis === 'event_year') {
    return event.year - birth.year;
  }
  const hadBirthday =
    event.month > birth.month || (event.month === birth.month && event.day >= birth.day);
  return event.year - birth.year - (hadBirthday ? 0 : 1);
}

/** Validation of an age group's range (Req 3.2). */
export function validateAgeGroupRange(minValue: number, maxValue: number): boolean {
  return Number.isFinite(minValue) && Number.isFinite(maxValue) && minValue <= maxValue;
}

function genderMatches(filter: GenderFilter, gender: Gender): boolean {
  return filter === 'any' || filter === gender;
}

export interface AgeGroupAssignment {
  ageGroupId?: string;
  assignmentStatus: AssignmentStatus;
}

/**
 * Finds the age group matching the participant (Req 1.4, 1.5). Returns the first match in
 * the given order; "unassigned" when none matches.
 */
export function assignAgeGroup(
  participant: { birthDate: IsoDate; gender: Gender },
  event: { date: IsoDate; ageBasis: AgeBasis },
  ageGroups: readonly AgeGroup[],
): AgeGroupAssignment {
  const age = computeAge(participant.birthDate, event.date, event.ageBasis);
  const match = ageGroups.find(
    (group) =>
      genderMatches(group.genderFilter, participant.gender) &&
      age >= group.minValue &&
      age <= group.maxValue,
  );
  return match
    ? { ageGroupId: match.id, assignmentStatus: 'assigned' }
    : { assignmentStatus: 'unassigned' };
}

type RangeGroup = Pick<AgeGroup, 'id' | 'genderFilter' | 'minValue' | 'maxValue'>;

/**
 * Pairs of age groups with the same gender filter and overlapping inclusive ranges (Req 3.3).
 */
export function findAgeGroupOverlaps(
  ageGroups: readonly RangeGroup[],
): Array<[RangeGroup, RangeGroup]> {
  const overlaps: Array<[RangeGroup, RangeGroup]> = [];
  for (let i = 0; i < ageGroups.length; i++) {
    for (let j = i + 1; j < ageGroups.length; j++) {
      const a = ageGroups[i]!;
      const b = ageGroups[j]!;
      if (
        a.genderFilter === b.genderFilter &&
        a.minValue <= b.maxValue &&
        b.minValue <= a.maxValue
      ) {
        overlaps.push([a, b]);
      }
    }
  }
  return overlaps;
}
