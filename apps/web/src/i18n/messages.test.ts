import { describe, expect, it } from 'vitest';
import {
  coreMessages,
  dictionaryFor,
  featureEntries,
  flatten,
  localeCodes,
  locales,
} from './registry';
import { placeholdersOf } from './translate';

/**
 * Guards the translation files of every feature, including those added later: any
 * `src/features/<name>/messages.ts` and `src/i18n/locales/<lang>.ts` is found automatically.
 */
describe('translation files (Req 13.1, 13.3)', () => {
  it('offers German and English, German first', () => {
    expect(localeCodes.slice(0, 2)).toEqual(['de', 'en']);
    expect(locales.map((l) => l.name).slice(0, 2)).toEqual(['Deutsch', 'English']);
  });

  const german = flatten(coreMessages('de'));

  it.each(localeCodes.filter((c) => c !== 'de'))(
    'core texts of %s have exactly the keys and placeholders of German',
    (code) => {
      const other = flatten(coreMessages(code));
      expect([...other.keys()].sort()).toEqual([...german.keys()].sort());
      for (const [key, text] of german) {
        expect(placeholdersOf(other.get(key) ?? ''), key).toEqual(placeholdersOf(text));
      }
    },
  );

  it('has no empty texts', () => {
    for (const code of localeCodes) {
      for (const [key, text] of flatten(dictionaryFor(code))) {
        expect(text.trim(), `${code}: ${key}`).not.toBe('');
      }
    }
  });

  it('has a plural form for every `_one` text', () => {
    for (const code of localeCodes) {
      const keys = [...flatten(dictionaryFor(code)).keys()];
      for (const key of keys.filter((k) => k.endsWith('_one'))) {
        expect(keys, `${code}: ${key}`).toContain(key.replace(/_one$/, '_other'));
      }
    }
  });

  describe.each(featureEntries.map((f) => [f.namespace, f] as const))(
    'feature "%s"',
    (_, feature) => {
      it('has German texts (the source of truth) and English texts', () => {
        expect(Object.keys(feature.dictionaries)).toEqual(expect.arrayContaining(['de', 'en']));
      });

      it('does not use the namespace of the core texts', () => {
        expect(Object.keys(coreMessages('de'))).not.toContain(feature.namespace);
      });

      it('has the same keys and placeholders in every language it translates', () => {
        const reference = flatten(feature.dictionaries['de'] ?? {});
        for (const [code, dictionary] of Object.entries(feature.dictionaries)) {
          const other = flatten(dictionary);
          expect([...other.keys()].sort(), code).toEqual([...reference.keys()].sort());
          for (const [key, text] of reference) {
            expect(placeholdersOf(other.get(key) ?? ''), `${code}: ${key}`).toEqual(
              placeholdersOf(text),
            );
          }
        }
      });
    },
  );

  it('merges every feature into the dictionary under its own namespace', () => {
    const merged = flatten(dictionaryFor('de'));
    expect(merged.get('home.title')).toBe('Willkommen bei open-timing');
    expect(merged.get('notFound.title')).toBe('Seite nicht gefunden');
    expect(featureEntries.map((f) => f.namespace)).toEqual(
      expect.arrayContaining([
        'admin',
        'home',
        'login',
        'notFound',
        'registration',
        'resetPassword',
        'results',
        'setup',
        'timekeeping',
      ]),
    );
  });
});
