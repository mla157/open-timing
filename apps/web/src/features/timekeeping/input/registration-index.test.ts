import { describe, expect, it } from 'vitest';
import {
  EMPTY_REGISTRATION_INDEX,
  MAX_START_NUMBER_DIGITS,
  buildRegistrationIndex,
  lookupStartNumber,
  lookupTransponderCode,
  parseStartNumber,
} from './registration-index';
import { registrations } from './test-support';

describe('buildRegistrationIndex', () => {
  it('builds Maps keyed by start number and transponder code', () => {
    const index = buildRegistrationIndex(registrations);
    expect(index.byStartNumber).toBeInstanceOf(Map);
    expect(index.byStartNumber.size).toBe(3);
    expect(index.byStartNumber.get(42)?.id).toBe('reg-42');
    expect(index.byTransponderCode.size).toBe(3);
    expect(index.byTransponderCode.get('NONUMBER')?.id).toBe('reg-no-number');
  });

  it('leaves out registrations without a start number or code, and empty codes', () => {
    const index = buildRegistrationIndex([
      { id: 'a' },
      { id: 'b', startNumber: 5, transponderCode: '' },
    ]);
    expect([...index.byStartNumber.keys()]).toEqual([5]);
    expect(index.byTransponderCode.size).toBe(0);
  });

  it('keeps the first registration when a value is held twice', () => {
    const index = buildRegistrationIndex([
      { id: 'first', startNumber: 3, transponderCode: 'X' },
      { id: 'second', startNumber: 3, transponderCode: 'X' },
    ]);
    expect(index.byStartNumber.get(3)?.id).toBe('first');
    expect(index.byTransponderCode.get('X')?.id).toBe('first');
  });

  it('keeps the type of the registrations, so the view can read names', () => {
    const index = buildRegistrationIndex([{ id: 'a', startNumber: 1, firstName: 'Ada' }]);
    expect(index.byStartNumber.get(1)?.firstName).toBe('Ada');
  });

  it('has an empty index for events without registrations', () => {
    expect(lookupStartNumber(EMPTY_REGISTRATION_INDEX, '1')).toEqual({
      kind: 'unknown',
      text: '1',
      startNumber: 1,
    });
  });
});

describe('parseStartNumber', () => {
  it.each([
    ['1', 1],
    ['42', 42],
    ['007', 7],
    ['123456789', 123456789],
  ])('reads %s as %d', (text, expected) => {
    expect(parseStartNumber(text)).toBe(expected);
  });

  it.each(['', '0', '000', '1a', ' 1', '-1', '1.5', '１２', '1234567890'])('rejects %j', (text) => {
    expect(parseStartNumber(text)).toBeUndefined();
  });

  it('accepts at most MAX_START_NUMBER_DIGITS digits', () => {
    expect(parseStartNumber('1'.repeat(MAX_START_NUMBER_DIGITS))).toBeDefined();
    expect(parseStartNumber('1'.repeat(MAX_START_NUMBER_DIGITS + 1))).toBeUndefined();
  });
});

describe('lookupStartNumber', () => {
  const index = buildRegistrationIndex(registrations);

  it('is empty for no text', () => {
    expect(lookupStartNumber(index, '')).toEqual({ kind: 'empty' });
  });

  it('finds the registration of a start number (Req 16.1)', () => {
    expect(lookupStartNumber(index, '7')).toEqual({
      kind: 'found',
      startNumber: 7,
      registration: registrations[1],
    });
  });

  it('ignores leading zeros', () => {
    expect(lookupStartNumber(index, '0042')).toMatchObject({ kind: 'found', startNumber: 42 });
  });

  it('reports an unknown number with the number (Req 16.2)', () => {
    expect(lookupStartNumber(index, '99')).toEqual({
      kind: 'unknown',
      text: '99',
      startNumber: 99,
    });
  });

  it('reports a text that is no start number without a number', () => {
    expect(lookupStartNumber(index, '0')).toEqual({ kind: 'unknown', text: '0' });
  });
});

describe('lookupTransponderCode', () => {
  const index = buildRegistrationIndex(registrations);

  it('finds the registration that holds the code, exact match', () => {
    expect(lookupTransponderCode(index, 'AB12')?.id).toBe('reg-1');
    expect(lookupTransponderCode(index, 'ab12')).toBeUndefined();
    expect(lookupTransponderCode(index, 'ZZ')).toBeUndefined();
  });
});
