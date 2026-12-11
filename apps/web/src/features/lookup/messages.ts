import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Ergebnis abrufen',
  intro:
    'Startnummer und Geburtsjahr eingeben. Das Geburtsjahr ist die Prüfung, damit nur die Person ihr Ergebnis sieht.',
  startNumber: 'Startnummer',
  birthYear: 'Geburtsjahr',
  birthYearHint: 'Vierstellig, zum Beispiel 1990.',
  submit: 'Abrufen',
  notFound:
    'Zu dieser Startnummer mit diesem Geburtsjahr wurde kein Ergebnis gefunden. Die Ergebnisse sind vielleicht noch nicht veröffentlicht.',
  blocked: 'Zu viele Versuche. Bitte warten Sie einige Minuten.',
  passwordIntro: 'Diese Veranstaltung schützt ihre Ergebnisse mit einem Passwort.',
  rank: 'Gesamtplatz',
  ageGroup: 'Altersklasse',
  time: 'Zeit',
  certificate: 'Urkunde herunterladen (PDF)',
};

export const en: Translation<typeof de> = {
  title: 'Look up your result',
  intro:
    'Enter the start number and the year of birth. The year of birth is the check, so only the participant sees their own result.',
  startNumber: 'Start number',
  birthYear: 'Year of birth',
  birthYearHint: 'Four digits, for example 1990.',
  submit: 'Look up',
  notFound:
    'No result was found for this start number with this year of birth. The results may not be published yet.',
  blocked: 'Too many attempts. Please wait a few minutes.',
  passwordIntro: 'This event protects its results with a password.',
  rank: 'Overall rank',
  ageGroup: 'Age group',
  time: 'Time',
  certificate: 'Download the certificate (PDF)',
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    lookup: typeof de;
  }
}
