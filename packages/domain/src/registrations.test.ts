import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { TIME_RESOLUTIONS } from '@open-timing/shared';
import type { Registration, TimeResolution } from '@open-timing/shared';
import {
  applyEventDefaults,
  checkDuplicateRegistration,
  findDuplicateRegistration,
  findTransponderConflict,
} from './registrations.js';

const runs = { numRuns: 100 };

const name = fc
  .string({ minLength: 1, maxLength: 12 })
  .filter((s) => s.trim().length > 0 && s === s.trim());
const birthDate = fc
  .date({
    min: new Date('1930-01-01T00:00:00Z'),
    max: new Date('2020-12-31T00:00:00Z'),
    noInvalidDate: true,
  })
  .map((d) => d.toISOString().slice(0, 10));

const identity = fc.record({ firstName: name, lastName: name, birthDate });

function reg(
  id: string,
  key: { firstName: string; lastName: string; birthDate: string },
): Registration {
  return {
    id,
    eventId: 'e',
    ...key,
    gender: 'male',
    contact: 'x@example.org',
    assignmentStatus: 'unassigned',
    participationStatus: 'ok',
    anonymized: false,
  };
}

describe('Feature: open-timing, Property 2: Duplicate registrations are rejected', () => {
  it('rejects an identical identity and accepts one differing in any field', () => {
    fc.assert(
      fc.property(fc.array(identity, { maxLength: 8 }), identity, (others, target) => {
        const existing = [...others, target].map((k, i) => reg(`r${i}`, k));
        const same = checkDuplicateRegistration(existing, target);
        expect(same.ok).toBe(false);

        const without = others.filter(
          (o) =>
            !(
              o.firstName === target.firstName &&
              o.lastName === target.lastName &&
              o.birthDate === target.birthDate
            ),
        );
        const rest = without.map((k, i) => reg(`o${i}`, k));
        expect(findDuplicateRegistration(rest, target)).toBeUndefined();
        for (const changed of [
          { ...target, firstName: `${target.firstName}x` },
          { ...target, lastName: `${target.lastName}x` },
          { ...target, birthDate: target.birthDate === '2021-01-01' ? '2021-01-02' : '2021-01-01' },
        ]) {
          const isOther = rest.some(
            (o) =>
              o.firstName === changed.firstName &&
              o.lastName === changed.lastName &&
              o.birthDate === changed.birthDate,
          );
          if (!isOther) {
            expect(checkDuplicateRegistration([...rest, reg('t', target)], changed).ok).toBe(true);
          }
        }
      }),
      runs,
    );
  });

  it('ignores letter case and surrounding whitespace in names', () => {
    const existing = [reg('a', { firstName: 'Anna', lastName: 'Muster', birthDate: '1990-01-01' })];
    expect(
      checkDuplicateRegistration(existing, {
        firstName: ' anna ',
        lastName: 'MUSTER',
        birthDate: '1990-01-01',
      }).ok,
    ).toBe(false);
  });
});

describe('Feature: open-timing, Property 29: Default resolution is milliseconds', () => {
  const base: { name: string; location: string; timeResolution?: TimeResolution } = {
    name: 'Event',
    location: 'Here',
  };

  it('defaults to milliseconds and keeps a selected resolution', () => {
    fc.assert(
      fc.property(
        fc.option(fc.constantFrom(...TIME_RESOLUTIONS), { nil: undefined }),
        (selected) => {
          const created = applyEventDefaults(
            selected === undefined ? base : { ...base, timeResolution: selected },
          );
          expect(created.timeResolution).toBe(selected ?? 'milliseconds');
          expect(created.name).toBe('Event');
        },
      ),
      runs,
    );
  });
});

describe('transponder code uniqueness (Req 17.10)', () => {
  it('returns the conflicting registration, excluding the registration itself', () => {
    const a = {
      ...reg('a', { firstName: 'A', lastName: 'A', birthDate: '1990-01-01' }),
      transponderCode: 'T1',
    };
    const b = {
      ...reg('b', { firstName: 'B', lastName: 'B', birthDate: '1990-01-01' }),
      transponderCode: 'T2',
    };
    expect(findTransponderConflict([a, b], 'T1')).toBe(a);
    expect(findTransponderConflict([a, b], 'T1', 'a')).toBeUndefined();
    expect(findTransponderConflict([a, b], 'T3')).toBeUndefined();
  });
});
