import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Startliste',
  titleWithEvent: 'Startliste: {name}',
  loading: 'Startliste wird geladen …',
  eventNotFound: 'Diese Veranstaltung wurde nicht gefunden. Bitte prüfen Sie den Link.',
  loadFailed: 'Die Startliste konnte nicht geladen werden.',
  passwordIntro:
    'Die Startliste dieser Veranstaltung ist passwortgeschützt. Geben Sie das Passwort ein, das Sie vom Veranstalter erhalten haben.',
  count_one: '{count} Starter',
  count_other: '{count} Starter',
  caption: 'Startliste {name}',
  empty: 'Die Startliste ist noch nicht erstellt.',
  emptyHint: 'Sobald Startnummern und Startzeiten vergeben sind, erscheinen sie hier.',
  columns: {
    startNumber: 'Startnr.',
    name: 'Name',
    ageGroup: 'Altersklasse',
    startTime: 'Startzeit',
  },
  missing: {
    ageGroup: '–',
    startTime: 'offen',
  },
};

export const en: Translation<typeof de> = {
  title: 'Start list',
  titleWithEvent: 'Start list: {name}',
  loading: 'Loading start list …',
  eventNotFound: 'This event was not found. Please check the link.',
  loadFailed: 'The start list could not be loaded.',
  passwordIntro:
    'The start list of this event is password-protected. Enter the password you received from the organizer.',
  count_one: '{count} starter',
  count_other: '{count} starters',
  caption: 'Start list of {name}',
  empty: 'The start list has not been created yet.',
  emptyHint: 'Start numbers and start times appear here once they are assigned.',
  columns: {
    startNumber: 'Start no.',
    name: 'Name',
    ageGroup: 'Age group',
    startTime: 'Start time',
  },
  missing: {
    ageGroup: '–',
    startTime: 'not set',
  },
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    startList: typeof de;
  }
}
