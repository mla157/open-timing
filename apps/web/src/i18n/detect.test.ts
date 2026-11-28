import { describe, expect, it } from 'vitest';
import {
  detectLocale,
  LOCALE_STORAGE_KEY,
  pickLocale,
  readStoredLocale,
  storeLocale,
  type LocaleStorage,
} from './detect';

const available = ['de', 'en'];

function memoryStorage(initial: Record<string, string> = {}): LocaleStorage & {
  data: Record<string, string>;
} {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe('pickLocale (Req 13.2, 13.6)', () => {
  it.each([
    [['de'], 'de'],
    [['en'], 'en'],
    [['de-AT', 'en'], 'de'],
    [['en-US', 'de'], 'en'],
    [['EN-gb'], 'en'],
    [['de_CH'], 'de'],
    // The first language the app offers wins, even when it is not the first preference.
    [['fr-FR', 'en-US', 'de'], 'en'],
  ])('%j gives %s', (preferred, expected) => {
    expect(pickLocale(preferred, available)).toBe(expected);
  });

  it.each([[['fr']], [['fr-FR', 'it', 'ja']], [[]], [['']], [['x-klingon']]])(
    'falls back to German when %j offers neither German nor English',
    (preferred) => {
      expect(pickLocale(preferred, available)).toBe('de');
    },
  );

  it('offers added languages without code changes', () => {
    expect(pickLocale(['fr-CA'], ['de', 'en', 'fr'])).toBe('fr');
  });
});

describe('detectLocale', () => {
  const nav = (languages: string[], language = languages[0] ?? '') => ({
    languages,
    language,
  });

  it('uses the browser preference', () => {
    expect(detectLocale(available, nav(['en-US', 'de']), memoryStorage())).toBe('en');
  });

  it('uses German for an unsupported browser language', () => {
    expect(detectLocale(available, nav(['fr-FR']), memoryStorage())).toBe('de');
  });

  it('falls back to navigator.language when the list is empty', () => {
    expect(detectLocale(available, nav([], 'en-GB'), memoryStorage())).toBe('en');
  });

  it('prefers the visitor\u2019s own choice over the browser (Req 13.2)', () => {
    const storage = memoryStorage({ [LOCALE_STORAGE_KEY]: 'en' });
    expect(detectLocale(available, nav(['de']), storage)).toBe('en');
  });

  it('ignores a stored language that is no longer offered', () => {
    const storage = memoryStorage({ [LOCALE_STORAGE_KEY]: 'xx' });
    expect(readStoredLocale(available, storage)).toBeUndefined();
    expect(detectLocale(available, nav(['en']), storage)).toBe('en');
  });

  it('keeps working when storage is unavailable', () => {
    const broken: LocaleStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(detectLocale(available, nav(['en']), broken)).toBe('en');
    expect(() => {
      storeLocale('en', broken);
    }).not.toThrow();
  });
});
