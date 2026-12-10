import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Veranstaltungen',
  intro: 'Kommende Veranstaltungen mit offener Anmeldung.',
  loading: 'Veranstaltungen werden geladen …',
  loadFailed: 'Die Veranstaltungen konnten nicht geladen werden.',
  empty: 'Zurzeit ist keine Veranstaltung zur Anmeldung geöffnet.',
  registrationDeadline: 'Anmeldeschluss: {date}',
};

export const en: Translation<typeof de> = {
  title: 'Events',
  intro: 'Upcoming events with open registration.',
  loading: 'Loading events …',
  loadFailed: 'The events could not be loaded.',
  empty: 'No event is open for registration right now.',
  registrationDeadline: 'Registration deadline: {date}',
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    events: typeof de;
  }
}
