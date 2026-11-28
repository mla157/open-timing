import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Seite nicht gefunden',
  text: 'Die angeforderte Seite gibt es nicht.',
  home: 'Zur Startseite',
};

export const en: Translation<typeof de> = {
  title: 'Page not found',
  text: 'The requested page does not exist.',
  home: 'Go to the start page',
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    notFound: typeof de;
  }
}
