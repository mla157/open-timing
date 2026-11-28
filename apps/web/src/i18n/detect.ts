/** German is used when nothing the browser prefers is available (Req 13.6). */
export const DEFAULT_LOCALE = 'de';

export const LOCALE_STORAGE_KEY = 'open-timing.locale';

/** `de-AT`, `de_AT` and `DE` all give `de`. */
export function primaryTag(tag: string): string {
  return (tag.split(/[-_]/)[0] ?? '').toLowerCase();
}

/**
 * Picks the first language of the browser preference list that the app offers. With no match
 * (for example only French), the fallback is used (Req 13.2, 13.6).
 */
export function pickLocale(
  preferred: readonly string[],
  available: readonly string[],
  fallback: string = DEFAULT_LOCALE,
): string {
  for (const tag of preferred) {
    const primary = primaryTag(tag);
    if (available.includes(primary)) return primary;
  }
  return fallback;
}

export interface LocaleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): LocaleStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    // Access is denied in some privacy modes.
    return undefined;
  }
}

export function readStoredLocale(
  available: readonly string[],
  storage: LocaleStorage | undefined = defaultStorage(),
): string | undefined {
  try {
    const stored = storage?.getItem(LOCALE_STORAGE_KEY);
    return stored != null && available.includes(stored) ? stored : undefined;
  } catch {
    return undefined;
  }
}

export function storeLocale(
  locale: string,
  storage: LocaleStorage | undefined = defaultStorage(),
): void {
  try {
    storage?.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // The choice then only lasts until the page is closed.
  }
}

/** The visitor's choice if there is one, otherwise the browser preference. */
export function detectLocale(
  available: readonly string[],
  nav: Pick<Navigator, 'languages' | 'language'> | undefined = globalThis.navigator,
  storage: LocaleStorage | undefined = defaultStorage(),
): string {
  const stored = readStoredLocale(available, storage);
  if (stored !== undefined) return stored;
  const preferred =
    nav === undefined
      ? []
      : nav.languages.length > 0
        ? nav.languages
        : nav.language
          ? [nav.language]
          : [];
  return pickLocale(preferred, available);
}
