import { describe, expect, it } from 'vitest';
import { recordOrdinal, type DisplayRecord, type Participant } from './display-records';

const participant = (startNumber?: number): Participant => ({
  id: 'r1',
  ...(startNumber !== undefined ? { startNumber } : {}),
  firstName: 'Anna',
  lastName: 'Muster',
  participationStatus: 'ok',
});

const rec = (
  id: string,
  type: 'start' | 'finish',
  effectiveTimeMs: number,
  startNumber?: number,
): DisplayRecord => ({
  recordIdentifier: id,
  type,
  source: 'online',
  effectiveTimeMs,
  ...(startNumber !== undefined ? { startNumber } : {}),
  unassigned: startNumber === undefined,
  uncorrected: false,
  flaggedForReview: false,
  pending: false,
});

describe('recordOrdinal', () => {
  it('counts the records of the same start number and type, oldest first', () => {
    const first = rec('a', 'finish', 1000, 7);
    const second = rec('b', 'finish', 2000, 7);
    const start = rec('c', 'start', 500, 7);
    const other = rec('d', 'finish', 1500, 8);
    const records = [second, first, start, other];
    expect(recordOrdinal(first, records)).toBe(1);
    expect(recordOrdinal(second, records)).toBe(2);
    // Start and finish are counted separately.
    expect(recordOrdinal(start, records)).toBe(1);
    expect(recordOrdinal(other, records)).toBe(1);
  });

  it('is undefined for a record without a start number', () => {
    const record = rec('x', 'finish', 1000);
    expect(recordOrdinal(record, [record])).toBeUndefined();
  });

  it('uses the start number of the linked participant', () => {
    const record: DisplayRecord = {
      ...rec('x', 'finish', 1000),
      participant: participant(3),
      unassigned: false,
    };
    const earlier: DisplayRecord = {
      ...rec('y', 'finish', 900),
      participant: participant(3),
      unassigned: false,
    };
    expect(recordOrdinal(record, [record, earlier])).toBe(2);
  });
});
