import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { detectLocale, storeLocale, type LocaleStorage } from './detect';
import { createFormatters, type Formatters } from './format';
import { localeCodes, locales, type LocaleInfo } from './registry';
import { createTranslate } from './translate';
import type { Translate } from './types';

export interface I18nValue {
  /** The active language code, for example `de`. Also set as `lang` of the document. */
  locale: string;
  setLocale(locale: string): void;
  /** The languages the visitor can choose from. */
  locales: readonly LocaleInfo[];
  t: Translate;
  format: Formatters;
}

const I18nContext = createContext<I18nValue | undefined>(undefined);

export interface I18nProviderProps {
  children: ReactNode;
  /** Overrides the detected language (tests). */
  initialLocale?: string;
  /** Where the visitor's choice is kept (tests). Defaults to `localStorage`. */
  storage?: LocaleStorage;
}

export function I18nProvider({ children, initialLocale, storage }: I18nProviderProps) {
  const [locale, setLocaleState] = useState(() =>
    initialLocale !== undefined && localeCodes.includes(initialLocale)
      ? initialLocale
      : detectLocale(localeCodes, globalThis.navigator, storage),
  );

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback(
    (next: string) => {
      if (!localeCodes.includes(next)) return;
      storeLocale(next, storage);
      setLocaleState(next);
    },
    [storage],
  );

  const value = useMemo<I18nValue>(
    () => ({
      locale,
      setLocale,
      locales,
      t: createTranslate(locale),
      format: createFormatters(locale),
    }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (value === undefined) throw new Error('useI18n needs an <I18nProvider>');
  return value;
}

/** Shortcut for components that only translate. */
export function useT(): Translate {
  return useI18n().t;
}
