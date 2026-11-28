import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  ANONYMIZED_NAME,
  anonymizeEventRegistrations,
  anonymizedIdentifier,
  deleteRegistration,
  type PrivacyRegistration,
} from './privacy.js';

interface Reg extends PrivacyRegistration {
  birthDate: string;
}
interface Res {
  registrationId: string;
  elapsedTruncatedMs: number;
  overallRank: number | null;
  ageGroupRank: number | null;
  status: string;
}

const regArb = fc.record({
  id: fc.uuid(),
  eventId: fc.constantFrom('e1', 'e2'),
  firstName: fc.string({ minLength: 1 }),
  lastName: fc.string({ minLength: 1 }),
  contact: fc.option(fc.string(), { nil: null }),
  anonymized: fc.constant(false),
  birthDate: fc.constant('2000-01-01'),
});

const resultOf = (r: Reg, i: number): Res => ({
  registrationId: r.id,
  elapsedTruncatedMs: 1000 + i,
  overallRank: i + 1,
  ageGroupRank: i + 1,
  status: 'ok',
});

describe('anonymizeEventRegistrations', () => {
  it('Feature: open-timing, Property 26: anonymization keeps results and linkage', () => {
    // **Validates: Requirements 12.5, 12.8, 12.9**
    fc.assert(
      fc.property(fc.uniqueArray(regArb, { selector: (r) => r.id }), (regs) => {
        const results = regs.map(resultOf);
        const snapshot = JSON.stringify(results);
        const out = anonymizeEventRegistrations('e1', regs);
        expect(JSON.stringify(results)).toBe(snapshot);
        out.forEach((r, i) => {
          expect(r.id).toBe(regs[i]!.id);
          if (regs[i]!.eventId === 'e1') {
            expect(r.anonymized).toBe(true);
            expect(r.firstName).toBe(ANONYMIZED_NAME);
            expect(r.contact).toBeNull();
            expect(r.lastName).toBe(anonymizedIdentifier(r.id));
            expect(r.birthDate).toBe(regs[i]!.birthDate);
          } else {
            expect(r).toEqual(regs[i]);
          }
        });
        const ids = new Set(out.map((r) => r.id));
        for (const res of results) expect(ids.has(res.registrationId)).toBe(true);
      }),
      { numRuns: 100 },
    );
  });

  it('removes name and contact from an example registration', () => {
    const [out] = anonymizeEventRegistrations('e1', [
      {
        id: 'r1',
        eventId: 'e1',
        firstName: 'Anna',
        lastName: 'Muster',
        contact: 'anna@example.org',
        anonymized: false,
      },
    ]);
    expect(JSON.stringify(out)).not.toMatch(/Anna|Muster|example\.org/);
  });
});

describe('deleteRegistration', () => {
  it('Feature: open-timing, Property 27: deleting a registration removes personal data', () => {
    // **Validates: Requirements 12.4, 4.3**
    fc.assert(
      fc.property(
        fc.uniqueArray(regArb, { selector: (r) => r.id, minLength: 1 }),
        fc.nat(),
        (regs, n) => {
          const target = regs[n % regs.length]!;
          const store = {
            registrations: regs,
            timeRecords: regs.map((r) => ({ registrationId: r.id })),
            results: regs.map(resultOf),
          };
          const out = deleteRegistration(store, target.id);
          expect(out.registrations.some((r) => r.id === target.id)).toBe(false);
          expect(out.timeRecords.some((t) => t.registrationId === target.id)).toBe(false);
          expect(out.results.some((s) => s.registrationId === target.id)).toBe(false);
          expect(out.registrations).toHaveLength(regs.length - 1);
          expect(out.timeRecords).toHaveLength(regs.length - 1);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('keeps unassigned time records', () => {
    const out = deleteRegistration(
      { registrations: [], timeRecords: [{ registrationId: null }], results: [] },
      'x',
    );
    expect(out.timeRecords).toHaveLength(1);
  });
});
