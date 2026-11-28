import { describe, expect, it, vi } from 'vitest';
import { createTranslate, interpolate, placeholdersOf } from './translate';

describe('interpolate', () => {
  it('replaces placeholders and leaves unknown ones visible', () => {
    expect(interpolate('Hello {name}, {count} new', { name: 'Ada', count: 3 })).toBe(
      'Hello Ada, 3 new',
    );
    expect(interpolate('Hello {name}', {})).toBe('Hello {name}');
    expect(interpolate('Hello', undefined)).toBe('Hello');
  });

  it('lists placeholders', () => {
    expect(placeholdersOf('{b} and {a} and {b}')).toEqual(['a', 'b', 'b']);
  });
});

describe('createTranslate', () => {
  it('translates in the active language', () => {
    expect(createTranslate('de')('common.save')).toBe('Speichern');
    expect(createTranslate('en')('common.save')).toBe('Save');
  });

  it('inserts parameters', () => {
    expect(createTranslate('en')('layout.signedInAs', { name: 'Ada' })).toBe('Signed in as Ada');
  });

  it('shows the German text when the active language has none (fallback)', () => {
    // `fr` is not offered, so no dictionary exists for it at all.
    expect(createTranslate('fr')('common.save')).toBe('Speichern');
  });

  it('knows which keys exist', () => {
    const t = createTranslate('de');
    expect(t.has('common.save')).toBe(true);
    expect(t.has('common.nope')).toBe(false);
    expect(t.has('errors.api.invalid_credentials')).toBe(true);
  });

  it('returns the key for an unknown text instead of failing, and warns in development', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(createTranslate('de')('common.nope' as never)).toBe('common.nope');
    expect(warn).toHaveBeenCalledWith('Missing translation: common.nope');
    warn.mockRestore();
  });

  describe('plurals', () => {
    const texts: Record<string, string> = {
      'x.items_one': '{count} item',
      'x.items_other': '{count} items',
      'x.rooms_other': '{count} rooms',
    };
    const t = createTranslate('en', (_locale, key) => texts[key]) as unknown as (
      key: string,
      params?: Record<string, string | number>,
    ) => string;

    it('picks the form for the count', () => {
      expect(t('x.items', { count: 1 })).toBe('1 item');
      expect(t('x.items', { count: 0 })).toBe('0 items');
      expect(t('x.items', { count: 5 })).toBe('5 items');
    });

    it('uses the other form when the language needs a category the texts lack', () => {
      expect(t('x.rooms', { count: 1 })).toBe('1 rooms');
    });
  });
});
