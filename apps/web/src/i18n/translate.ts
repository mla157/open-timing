import { DEFAULT_LOCALE } from './detect';
import { flatDictionary } from './registry';
import type { Translate, TranslateParams } from './types';

const PLACEHOLDER = /\{(\w+)\}/g;

/** Replaces `{name}` with the parameter of that name. Unknown placeholders stay as they are. */
export function interpolate(text: string, params: TranslateParams | undefined): string {
  if (params === undefined) return text;
  return text.replace(PLACEHOLDER, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/** Names of the placeholders in a text, for checking that translations agree. */
export function placeholdersOf(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((m) => m[1] ?? '').sort();
}

type Lookup = (locale: string, key: string) => string | undefined;

/** The merged dictionaries of the app. German texts fill any gap. */
const appLookup: Lookup = (locale, key) =>
  flatDictionary(locale).get(key) ?? flatDictionary(DEFAULT_LOCALE).get(key);

/** Builds the translate function for a language. `lookup` is replaceable for tests. */
export function createTranslate(locale: string, lookup: Lookup = appLookup): Translate {
  const plural = new Intl.PluralRules(locale);
  const translate = (key: string, params?: TranslateParams): string => {
    let text: string | undefined;
    if (params !== undefined && typeof params['count'] === 'number') {
      text =
        lookup(locale, `${key}_${plural.select(params['count'])}`) ??
        lookup(locale, `${key}_other`);
    }
    text ??= lookup(locale, key);
    if (text === undefined) {
      if (import.meta.env.DEV) console.warn(`Missing translation: ${key}`);
      return key;
    }
    return interpolate(text, params);
  };
  translate.has = (key: string): boolean => lookup(locale, key) !== undefined;
  return translate as Translate;
}
