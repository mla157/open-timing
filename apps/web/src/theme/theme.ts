/**
 * Theme choice per device (roadmap 6.3): light, dark or follow the operating system. The
 * resolved scheme is written to `<html data-theme="light|dark">`; styles/theme.css reads the
 * attribute. Outdoor mode (Req 20) is a display mode of its own and still wins in the style
 * sheet, whatever the theme is.
 */
export const THEME_ATTRIBUTE = 'data-theme';
export const THEME_STORAGE_KEY = 'open-timing.theme';

export type ThemeChoice = 'system' | 'light' | 'dark';

export type ColorScheme = 'light' | 'dark';

export const THEME_CHOICES: readonly ThemeChoice[] = ['system', 'light', 'dark'];

/** The part of `Storage` the theme needs. */
export interface ThemeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): ThemeStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    // Access is denied in some privacy modes.
    return undefined;
  }
}

/** Anything unknown or missing means "follow the system". */
export function parseTheme(raw: string | null): ThemeChoice {
  return raw === 'light' || raw === 'dark' ? raw : 'system';
}

export function loadTheme(storage: ThemeStorage | undefined = defaultStorage()): ThemeChoice {
  try {
    return parseTheme(storage?.getItem(THEME_STORAGE_KEY) ?? null);
  } catch {
    return 'system';
  }
}

export function saveTheme(
  choice: ThemeChoice,
  storage: ThemeStorage | undefined = defaultStorage(),
): void {
  try {
    storage?.setItem(THEME_STORAGE_KEY, choice);
  } catch {
    // The choice then only lasts until the page is closed.
  }
}

/** The scheme to show: the explicit choice, or the system preference for `system`. */
export function resolveTheme(choice: ThemeChoice, systemPrefersDark: boolean): ColorScheme {
  if (choice === 'system') return systemPrefersDark ? 'dark' : 'light';
  return choice;
}

export function systemPrefersDark(): boolean {
  return (
    typeof globalThis.matchMedia === 'function' &&
    globalThis.matchMedia('(prefers-color-scheme: dark)').matches
  );
}

/** Writes the resolved scheme to the document, where styles/theme.css picks it up. */
export function applyTheme(
  choice: ThemeChoice,
  root: HTMLElement = document.documentElement,
  prefersDark: boolean = systemPrefersDark(),
): void {
  root.setAttribute(THEME_ATTRIBUTE, resolveTheme(choice, prefersDark));
}
