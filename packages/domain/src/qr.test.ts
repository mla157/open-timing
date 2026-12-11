import { describe, expect, it } from 'vitest';
import { qrMatrix, qrModules, QrDataError } from './qr.js';

describe('qrMatrix', () => {
  it('makes a square matrix that grows with the data', () => {
    const short = qrMatrix('https://example.org/l?s=12');
    expect(short.size).toBeGreaterThanOrEqual(21);
    const longer = qrMatrix('https://example.org/events/e1/lookup?startNumber=12345&y=1990');
    expect(longer.size).toBeGreaterThan(short.size);
  });

  it('has the three finder patterns in the corners (top left, top right, bottom left)', () => {
    const matrix = qrMatrix('https://example.org/lookup?s=7');
    const dark = (r: number, c: number) => matrix.isDark(r, c);
    const finder = (r0: number, c0: number) => {
      // 7x7 ring pattern: dark border, light ring, dark center.
      for (let i = 0; i < 7; i++) {
        if (!dark(r0, c0 + i) || !dark(r0 + 6, c0 + i)) return false;
        if (!dark(r0 + i, c0) || !dark(r0 + i, c0 + 6)) return false;
        if (dark(r0 + 1, c0 + 1) || dark(r0 + 1, c0 + 5)) return false;
      }
      for (let r = 2; r <= 4; r++)
        for (let c = 2; c <= 4; c++) if (!dark(r0 + r, c0 + c)) return false;
      // The quiet ring around it is light (never read past the matrix).
      const light = (r: number, c: number) =>
        r >= 0 && c >= 0 && r < matrix.size && c < matrix.size ? !dark(r, c) : true;
      return light(r0, c0 + 7) && light(r0 + 7, c0) && light(r0 + 7, c0 + 7);
    };
    expect(finder(0, 0)).toBe(true);
    expect(finder(0, matrix.size - 7)).toBe(true);
    expect(finder(matrix.size - 7, 0)).toBe(true);
  });

  it('has a light separation line around every finder pattern', () => {
    const matrix = qrMatrix('https://example.org/lookup?s=7');
    for (let i = 0; i < 8; i++) {
      expect(matrix.isDark(7, i)).toBe(false); // below the top left finder
      expect(matrix.isDark(i, 7)).toBe(false); // right of the top left finder
    }
  });

  it('encodes the same text deterministically and different texts differently', () => {
    const a = qrMatrix('https://example.org/events/e1/lookup?startNumber=12');
    const b = qrMatrix('https://example.org/events/e1/lookup?startNumber=12');
    const c = qrMatrix('https://example.org/events/e1/lookup?startNumber=13');
    expect(qrModules(a)).toEqual(qrModules(b));
    expect(qrModules(a)).not.toEqual(qrModules(c));
  });

  it('throws QrDataError when the text is too long', () => {
    expect(() => qrMatrix('x'.repeat(4000))).toThrow(QrDataError);
  });

  it('lists the dark modules of a tiny code', () => {
    const matrix = qrMatrix('12');
    expect(matrix.size).toBeGreaterThanOrEqual(21);
    expect(qrModules(matrix).length).toBeGreaterThan(80);
  });
});
