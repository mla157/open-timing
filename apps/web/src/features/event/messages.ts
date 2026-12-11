import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Veranstaltung',
  loading: 'Veranstaltung wird geladen …',
  notFoundTitle: 'Veranstaltung nicht gefunden',
  notFound: 'Diese Veranstaltung gibt es nicht. Bitte prüfen Sie den Link.',
  loadFailedTitle: 'Veranstaltung konnte nicht geladen werden',
  links: 'Seiten der Veranstaltung',
  registration: 'Anmeldung',
  registrationOpen: 'Anmeldung ist möglich',
  registrationClosed: 'Die Anmeldung ist geschlossen',
  startList: 'Startliste',
  startListText: 'Startnummern und Startzeiten',
  results: 'Ergebnisse',
  resultsText: 'Zeiten, Plätze und Urkunden',
  lookup: 'Ergebnis abrufen',
  lookupText: 'Startnummer und Geburtsjahr eingeben',
  addToCalendar: 'Zum Kalender hinzufügen (.ics)',
};

export const en: Translation<typeof de> = {
  title: 'Event',
  loading: 'Loading event …',
  notFoundTitle: 'Event not found',
  notFound: 'This event does not exist. Please check the link.',
  loadFailedTitle: 'The event could not be loaded',
  links: 'Event pages',
  registration: 'Registration',
  registrationOpen: 'Registration is open',
  registrationClosed: 'Registration is closed',
  startList: 'Start list',
  startListText: 'Start numbers and start times',
  results: 'Results',
  resultsText: 'Times, ranks and certificates',
  lookup: 'Look up a result',
  lookupText: 'Enter the start number and year of birth',
  addToCalendar: 'Add to calendar (.ics)',
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    event: typeof de;
  }
}
