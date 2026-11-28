import { describe, expect, it } from 'vitest';
import { makeRegistration } from '../lib/test-fixtures';
import { filterRegistrations, matchesSearch, sortRegistrations } from './registration-table';

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
const groups = [
  { id: 'g1', eventId: 'e1', name: 'W 30-39', genderFilter: 'female', minValue: 30, maxValue: 39 },
] as const;

const anna = makeRegistration('r1', { firstName: 'Anna', lastName: 'Müller', startNumber: 12 });
const bernd = makeRegistration('r2', {
  firstName: 'Bernd',
  lastName: 'Ärmel',
  gender: 'male',
  startNumber: 3,
  transponderCode: 'AB-1234',
  assignmentStatus: 'unassigned',
});
const carla = makeRegistration('r3', { firstName: 'Carla', lastName: 'Zander' });
const all = [anna, bernd, carla];

describe('searching registrations (Req 4.1)', () => {
  it('finds by first name, last name, start number and transponder code', () => {
    expect(matchesSearch(anna, 'anna')).toBe(true);
    expect(matchesSearch(anna, 'MÜLLER')).toBe(true);
    expect(matchesSearch(anna, '12')).toBe(true);
    expect(matchesSearch(bernd, 'ab-12')).toBe(true);
    expect(matchesSearch(carla, 'ab-12')).toBe(false);
  });

  it('ignores accents, so a keyboard without umlauts still finds the name', () => {
    expect(matchesSearch(anna, 'muller')).toBe(true);
    expect(matchesSearch(bernd, 'armel')).toBe(true);
  });

  it('wants every word and does not care about their order', () => {
    expect(matchesSearch(anna, 'müller anna')).toBe(true);
    expect(matchesSearch(anna, 'anna bernd')).toBe(false);
  });

  it('does not search the contact data', () => {
    expect(matchesSearch(anna, 'example.org')).toBe(false);
  });

  it('shows everything for an empty search and filters by assignment', () => {
    expect(filterRegistrations(all, '  ', 'all')).toEqual(all);
    expect(filterRegistrations(all, '', 'unassigned')).toEqual([bernd]);
    expect(filterRegistrations(all, '', 'assigned')).toEqual([anna, carla]);
    expect(filterRegistrations(all, 'b', 'assigned')).toEqual([]);
  });
});

describe('sorting registrations (Req 4.1)', () => {
  const ids = (sorted: readonly { id: string }[]) => sorted.map((r) => r.id);

  it('keeps the order without a sort', () => {
    expect(ids(sortRegistrations(all, null, collator, groups))).toEqual(['r1', 'r2', 'r3']);
  });

  it('sorts names like the language does: Ä with A', () => {
    const sort = { key: 'name', direction: 'ascending' } as const;
    expect(ids(sortRegistrations(all, sort, collator, groups))).toEqual(['r2', 'r1', 'r3']);
    expect(
      ids(sortRegistrations(all, { ...sort, direction: 'descending' }, collator, groups)),
    ).toEqual(['r3', 'r1', 'r2']);
  });

  it('sorts start numbers by value and lists missing ones last in both directions', () => {
    const asc = sortRegistrations(
      all,
      { key: 'startNumber', direction: 'ascending' },
      collator,
      groups,
    );
    const desc = sortRegistrations(
      all,
      { key: 'startNumber', direction: 'descending' },
      collator,
      groups,
    );
    expect(ids(asc)).toEqual(['r2', 'r1', 'r3']);
    expect(ids(desc)).toEqual(['r1', 'r2', 'r3']);
  });

  it('lists registrations without an age group first when sorting by age group', () => {
    const asc = sortRegistrations(
      all,
      { key: 'ageGroup', direction: 'ascending' },
      collator,
      groups,
    );
    expect(ids(asc)[0]).toBe('r2');
  });

  it('does not change the list it is given', () => {
    const copy = [...all];
    sortRegistrations(all, { key: 'name', direction: 'descending' }, collator, groups);
    expect(all).toEqual(copy);
  });
});
