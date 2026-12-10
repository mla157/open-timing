import { describe, expect, it } from 'vitest';
import {
  applyTheme,
  loadTheme,
  parseTheme,
  resolveTheme,
  saveTheme,
  THEME_ATTRIBUTE,
  THEME_STORAGE_KEY,
  type ThemeStorage,
} from './theme';

function memoryStorage(initial: Record<string, string> = {}): ThemeStorage & {
  data: Map<string, string>;
} {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

const brokenStorage: ThemeStorage = {
  getItem: () => {
    throw new Error('access denied');
  },
  setItem: () => {
    throw new Error('access denied');
  },
};

describe('theme choice (roadmap 6.3)', () => {
  it('accepts light and dark and follows the system for everything else', () => {
    expect(parseTheme('light')).toBe('light');
    expect(parseTheme('dark')).toBe('dark');
    expect(parseTheme('system')).toBe('system');
    expect(parseTheme('sepia')).toBe('system');
    expect(parseTheme(null)).toBe('system');
  });

  it('keeps the choice on the device', () => {
    const storage = memoryStorage();
    expect(loadTheme(storage)).toBe('system');
    saveTheme('dark', storage);
    expect(storage.data.get(THEME_STORAGE_KEY)).toBe('dark');
    expect(loadTheme(storage)).toBe('dark');
  });

  it('falls back to the system when the storage is unreadable or broken', () => {
    expect(loadTheme(memoryStorage({ [THEME_STORAGE_KEY]: 'nonsense' }))).toBe('system');
    expect(loadTheme(brokenStorage)).toBe('system');
    expect(loadTheme(undefined)).toBe('system');
    expect(() => saveTheme('light', brokenStorage)).not.toThrow();
  });

  it('resolves an explicit choice over the system preference', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('writes the resolved scheme to the document', () => {
    const root = document.createElement('div');
    applyTheme('dark', root, false);
    expect(root.getAttribute(THEME_ATTRIBUTE)).toBe('dark');
    applyTheme('system', root, true);
    expect(root.getAttribute(THEME_ATTRIBUTE)).toBe('dark');
    applyTheme('system', root, false);
    expect(root.getAttribute(THEME_ATTRIBUTE)).toBe('light');
    applyTheme('light', root, true);
    expect(root.getAttribute(THEME_ATTRIBUTE)).toBe('light');
  });
});
