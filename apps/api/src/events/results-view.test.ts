import { describe, expect, it } from 'vitest';
import { abbreviateName } from './results-view.js';

describe('abbreviated names (Req 7.9)', () => {
  it('keeps the first name and shortens the last name to its initial', () => {
    expect(abbreviateName('Max', 'Muster', false)).toEqual({ first: 'Max', last: 'M.' });
    expect(abbreviateName('  Max ', ' van der Berg', false)).toEqual({ first: 'Max', last: 'v.' });
  });

  it('keeps umlauts, decomposed accents and astral characters whole', () => {
    expect(abbreviateName('Jan', 'Östlund', false).last).toBe('Ö.');
    expect(abbreviateName('Jan', 'O\u0308stlund', false).last).toBe('Ö.');
    expect(abbreviateName('Jan', '😀 Smith', false).last).toBe('😀.');
  });

  it('shows no surname for an anonymized participant or an empty last name', () => {
    expect(abbreviateName('Anonymous', 'anon-1', true)).toEqual({ first: 'Anonymous', last: '' });
    expect(abbreviateName('Cher', '  ', false)).toEqual({ first: 'Cher', last: '' });
  });
});
