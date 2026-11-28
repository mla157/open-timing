/**
 * Finds the translation files at build time and merges them into one dictionary per language
 * (Req 13.3). Nothing here lists a language or a feature:
 *
 * - `locales/<lang>.ts` is a language. Adding a file adds the language to the switcher.
 * - `features/<name>/messages.ts` exports one dictionary per language (`de`, `en`, …) and
 *   becomes the namespace `<name>` (camel case: `not-found` gives `notFound`).
 *
 * A feature that has no dictionary for the active language shows the German texts.
 */
import { DEFAULT_LOCALE } from './detect';
import type { Messages } from './types';

interface LocaleModule {
  languageName: string;
  messages: Messages;
}

const localeModules = import.meta.glob<LocaleModule>(['./locales/*.ts', '!./locales/*.test.ts'], {
  eager: true,
});
const featureModules = import.meta.glob<Record<string, unknown>>('../features/*/messages.ts', {
  eager: true,
});

export interface LocaleInfo {
  /** Primary language tag, for example `de`. */
  code: string;
  /** The language's name in that language. */
  name: string;
}

export interface FeatureEntry {
  namespace: string;
  /** Dictionaries by language code. */
  dictionaries: Readonly<Record<string, Messages>>;
}

const LANGUAGE_EXPORT = /^[a-z]{2,3}$/;

function isMessages(value: unknown): value is Messages {
  return typeof value === 'object' && value !== null;
}

function camelCase(folder: string): string {
  return folder.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
}

export const locales: readonly LocaleInfo[] = Object.entries(localeModules)
  .map(([path, mod]) => ({
    code: /\/([a-z]{2,3})\.ts$/.exec(path)?.[1] ?? '',
    name: mod.languageName,
  }))
  .filter((l) => l.code !== '')
  .sort((a, b) =>
    a.code === DEFAULT_LOCALE ? -1 : b.code === DEFAULT_LOCALE ? 1 : a.code.localeCompare(b.code),
  );

export const localeCodes: readonly string[] = locales.map((l) => l.code);

export const featureEntries: readonly FeatureEntry[] = Object.entries(featureModules)
  .map(([path, mod]): FeatureEntry => {
    const folder = /\/features\/([^/]+)\/messages\.ts$/.exec(path)?.[1] ?? path;
    const dictionaries: Record<string, Messages> = {};
    for (const [exportName, value] of Object.entries(mod)) {
      if (LANGUAGE_EXPORT.test(exportName) && isMessages(value)) dictionaries[exportName] = value;
    }
    return { namespace: camelCase(folder), dictionaries };
  })
  .sort((a, b) => a.namespace.localeCompare(b.namespace));

/** Top-level namespaces of the core dictionary of a language. */
export function coreMessages(code: string): Messages {
  for (const [path, mod] of Object.entries(localeModules)) {
    if (path.endsWith(`/${code}.ts`)) return mod.messages;
  }
  return {};
}

/** The merged dictionary of a language: core namespaces plus one namespace per feature. */
export function dictionaryFor(code: string): Messages {
  const tree: Record<string, string | Messages> = { ...coreMessages(code) };
  for (const feature of featureEntries) {
    const dictionary = feature.dictionaries[code];
    if (dictionary !== undefined) tree[feature.namespace] = dictionary;
  }
  return tree;
}

/** Flattens a nested dictionary to dotted keys: `{ a: { b: 'x' } }` gives `a.b`. */
export function flatten(messages: Messages, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(messages)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    if (typeof value === 'string') out.set(path, value);
    else for (const [k, v] of flatten(value, path)) out.set(k, v);
  }
  return out;
}

const flat = new Map<string, Map<string, string>>(
  localeCodes.map((code) => [code, flatten(dictionaryFor(code))]),
);

/** The flat dictionary of a language, or an empty one for an unknown language. */
export function flatDictionary(code: string): ReadonlyMap<string, string> {
  return flat.get(code) ?? new Map<string, string>();
}
