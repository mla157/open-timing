import { describe, expect, it } from 'vitest';
import type { AgeGroup } from '@open-timing/shared';
import {
  assignAgeGroup,
  computeAge,
  findAgeGroupOverlaps,
  validateAgeGroupRange,
} from './ageGroups.js';

const group = (
  id: string,
  genderFilter: AgeGroup['genderFilter'],
  minValue: number,
  maxValue: number,
): AgeGroup => ({
  id,
  eventId: 'e',
  name: id,
  genderFilter,
  minValue,
  maxValue,
});

describe('computeAge', () => {
  it('uses full years on the event date', () => {
    expect(computeAge('1990-06-15', '2025-06-14', 'event_date')).toBe(34);
    expect(computeAge('1990-06-15', '2025-06-15', 'event_date')).toBe(35);
  });
  it('uses year difference on the event-year basis', () => {
    expect(computeAge('1990-12-31', '2025-01-01', 'event_year')).toBe(35);
  });
});

describe('validateAgeGroupRange', () => {
  it('rejects min greater than max', () => {
    expect(validateAgeGroupRange(10, 9)).toBe(false);
    expect(validateAgeGroupRange(10, 10)).toBe(true);
  });
});

describe('assignAgeGroup', () => {
  const groups = [group('m30', 'male', 30, 39), group('any40', 'any', 40, 49)];
  const event = { date: '2025-06-15', ageBasis: 'event_date' as const };
  it('assigns matching group by gender and age', () => {
    expect(assignAgeGroup({ birthDate: '1990-01-01', gender: 'male' }, event, groups)).toEqual({
      ageGroupId: 'm30',
      assignmentStatus: 'assigned',
    });
    expect(
      assignAgeGroup({ birthDate: '1980-01-01', gender: 'female' }, event, groups).ageGroupId,
    ).toBe('any40');
  });
  it('returns unassigned when nothing matches', () => {
    expect(assignAgeGroup({ birthDate: '1990-01-01', gender: 'female' }, event, groups)).toEqual({
      assignmentStatus: 'unassigned',
    });
  });
});

describe('findAgeGroupOverlaps', () => {
  it('detects inclusive overlaps only within the same gender filter', () => {
    expect(
      findAgeGroupOverlaps([group('a', 'male', 10, 19), group('b', 'male', 19, 29)]),
    ).toHaveLength(1);
    expect(
      findAgeGroupOverlaps([group('a', 'male', 10, 19), group('b', 'male', 20, 29)]),
    ).toHaveLength(0);
    expect(
      findAgeGroupOverlaps([group('a', 'male', 10, 19), group('b', 'female', 10, 19)]),
    ).toHaveLength(0);
  });
});
