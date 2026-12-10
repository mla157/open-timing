import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Willkommen bei open-timing',
  intro:
    'Anmeldung, Zeitnahme und Ergebnisse für Ihre Veranstaltung: freie Software für Vereine, die sie selbst betreiben.',
  login: 'Zur Anmeldung',
  admin: 'Zur Verwaltung',
  eventsHeading: 'Ihre Veranstaltungen',
  eventsLoading: 'Veranstaltungen werden geladen …',
  eventsEmpty: 'Ihnen ist noch keine Veranstaltung zugeordnet.',
  timekeeping: 'Zur Zeitnahme',
  results: 'Ergebnisse',
  manage: 'Verwalten',
};

export const en: Translation<typeof de> = {
  title: 'Welcome to open-timing',
  intro:
    'Registration, timekeeping and results for your event: free software that clubs run themselves.',
  login: 'Go to login',
  admin: 'Go to administration',
  eventsHeading: 'Your events',
  eventsLoading: 'Loading events …',
  eventsEmpty: 'No event is assigned to you yet.',
  timekeeping: 'Timekeeping',
  results: 'Results',
  manage: 'Manage',
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    home: typeof de;
  }
}
