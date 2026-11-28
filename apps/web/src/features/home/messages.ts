import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Willkommen bei open-timing',
  intro:
    'Anmeldung, Zeitnahme und Ergebnisse für Ihre Veranstaltung: freie Software für Vereine, die sie selbst betreiben.',
  login: 'Zur Anmeldung',
  admin: 'Zur Verwaltung',
};

export const en: Translation<typeof de> = {
  title: 'Welcome to open-timing',
  intro:
    'Registration, timekeeping and results for your event: free software that clubs run themselves.',
  login: 'Go to login',
  admin: 'Go to administration',
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    home: typeof de;
  }
}
