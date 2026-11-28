import { describe, expect, it, vi } from 'vitest';
import { newRecordIdentifier, newUuid } from './ids';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('record identifiers (Req 18.11)', () => {
  it('uses crypto.randomUUID when it exists', () => {
    const randomUUID = vi.fn(() => 'from-random-uuid');
    expect(newUuid({ randomUUID } as unknown as Crypto)).toBe('from-random-uuid');
    expect(randomUUID).toHaveBeenCalledOnce();
  });

  it('falls back to getRandomValues where randomUUID is missing (plain HTTP)', () => {
    const getRandomValues = vi.fn((bytes: Uint8Array) => {
      bytes.fill(0xff);
      return bytes;
    });
    const id = newUuid({ getRandomValues } as unknown as Crypto);
    expect(getRandomValues).toHaveBeenCalledOnce();
    expect(id).toMatch(UUID_V4);
    expect(id).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
  });

  it('falls back to Math.random when there is no crypto at all', () => {
    expect(newUuid(null)).toMatch(UUID_V4);
    expect(newUuid({})).toMatch(UUID_V4);
  });

  it('generates different identifiers', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => newRecordIdentifier()));
    expect(ids.size).toBe(1000);
    for (const id of ids) expect(id).toMatch(UUID_V4);
  });

  it('every fallback produces distinct identifiers', () => {
    const noRandomUuid = {
      getRandomValues: crypto.getRandomValues.bind(crypto),
    } as Partial<Crypto>;
    const ids = new Set(Array.from({ length: 500 }, () => newUuid(noRandomUuid)));
    expect(ids.size).toBe(500);
  });
});
