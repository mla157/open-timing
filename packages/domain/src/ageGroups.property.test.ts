import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { AgeGroup } from '@open-timing/shared';
import {
  assignAgeGroup,
  computeAge,
  findAgeGroupOverlaps,
  validateAgeGroupRange,
} from './ageGroups.js';

const runs = { numRuns: 100 };

const isoDate = fc
  .date({
    min: new Date('1920-01-01T00:00:00Z'),
    max: new Date('2060-12-31T00:00:00Z'),
    noInvalidDate: true,
  })
  .map((d) => d.toISOString().slice(0, 10));
const gender = fc.constantFrom('male', 'female') as fc.Arbitrary<'male' | 'female'>;
const genderFilter = fc.constantFrom('male', 'female', 'any') as fc.Arbitrary<
  'male' | 'female' | 'any'
>;
const basis = fc.constantFrom('event_date', 'event_year') as fc.Arbitrary<
  'event_date' | 'event_year'
>;

const ageGroup = (index: number) =>
  fc
    .record({
      genderFilter,
      a: fc.integer({ min: 0, max: 120 }),
      b: fc.integer({ min: 0, max: 120 }),
    })
    .map(({ genderFilter: gf, a, b }): AgeGroup => ({
      id: `g${index}`,
      eventId: 'e',
      name: `G${index}`,
      genderFilter: gf,
      minValue: Math.min(a, b),
      maxValue: Math.max(a, b),
    }));

const ageGroups = fc
  .integer({ min: 0, max: 6 })
  .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => ageGroup(i))));

describe('Feature: open-timing, Property 1: Age-group assignment matches participant data', () => {
  it('assigns a matching group or leaves the registration unassigned', () => {
    fc.assert(
      fc.property(
        isoDate,
        isoDate,
        gender,
        basis,
        ageGroups,
        (birthDate, date, g, ageBasis, groups) => {
          const age = computeAge(birthDate, date, ageBasis);
          const result = assignAgeGroup({ birthDate, gender: g }, { date, ageBasis }, groups);
          const matches = (grp: AgeGroup) =>
            (grp.genderFilter === 'any' || grp.genderFilter === g) &&
            age >= grp.minValue &&
            age <= grp.maxValue;
          if (result.assignmentStatus === 'assigned') {
            const assigned = groups.find((grp) => grp.id === result.ageGroupId);
            expect(assigned).toBeDefined();
            expect(matches(assigned!)).toBe(true);
          } else {
            expect(result.ageGroupId).toBeUndefined();
            expect(groups.some(matches)).toBe(false);
          }
        },
      ),
      runs,
    );
  });
});

describe('Feature: open-timing, Property 3: Age-group range validation', () => {
  it('accepts a range if and only if min <= max', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -1000, max: 1000 }),
        fc.integer({ min: -1000, max: 1000 }),
        (min, max) => {
          expect(validateAgeGroupRange(min, max)).toBe(min <= max);
        },
      ),
      runs,
    );
  });
});

describe('Feature: open-timing, Property 4: Age-group overlap detection', () => {
  it('reports overlaps if and only if two same-filter ranges overlap', () => {
    fc.assert(
      fc.property(ageGroups, genderFilter, (groups, filter) => {
        const sameFilter = groups.map((grp) => ({ ...grp, genderFilter: filter }));
        const overlaps = findAgeGroupOverlaps(sameFilter);
        let expected = 0;
        for (let i = 0; i < sameFilter.length; i++) {
          for (let j = i + 1; j < sameFilter.length; j++) {
            const a = sameFilter[i]!;
            const b = sameFilter[j]!;
            if (Math.max(a.minValue, b.minValue) <= Math.min(a.maxValue, b.maxValue)) expected++;
          }
        }
        expect(overlaps.length).toBe(expected);
        expect(overlaps.length > 0).toBe(expected > 0);
      }),
      runs,
    );
  });

  it('never reports overlaps between different gender filters', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        (min, len) => {
          const base = { eventId: 'e', name: 'n', minValue: min, maxValue: min + len };
          const groups: AgeGroup[] = [
            { ...base, id: 'a', genderFilter: 'male' },
            { ...base, id: 'b', genderFilter: 'female' },
          ];
          expect(findAgeGroupOverlaps(groups)).toEqual([]);
        },
      ),
      runs,
    );
  });
});

describe('Feature: open-timing, Property 5: Age computation follows the configured basis', () => {
  it('derives age from the event date or the event year according to the basis', () => {
    fc.assert(
      fc.property(isoDate, isoDate, (birthDate, eventDate) => {
        const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
        const [ey, em, ed] = eventDate.split('-').map(Number) as [number, number, number];
        expect(computeAge(birthDate, eventDate, 'event_year')).toBe(ey - by);
        const birthdayPassed = em > bm || (em === bm && ed >= bd);
        expect(computeAge(birthDate, eventDate, 'event_date')).toBe(
          ey - by - (birthdayPassed ? 0 : 1),
        );
      }),
      runs,
    );
  });

  it('event_date age increases by exactly one on the birthday', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1950, max: 2020 }),
        fc.integer({ min: 1, max: 28 }),
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 1, max: 80 }),
        (y, d, m, years) => {
          const pad = (n: number) => String(n).padStart(2, '0');
          const birth = `${y}-${pad(m)}-${pad(d)}`;
          const onBirthday = `${y + years}-${pad(m)}-${pad(d)}`;
          expect(computeAge(birth, onBirthday, 'event_date')).toBe(years);
          if (d > 1) {
            expect(computeAge(birth, `${y + years}-${pad(m)}-${pad(d - 1)}`, 'event_date')).toBe(
              years - 1,
            );
          }
        },
      ),
      runs,
    );
  });
});
