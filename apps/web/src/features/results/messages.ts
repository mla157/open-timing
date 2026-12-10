import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Ergebnisse',
  titleWithEvent: 'Ergebnisse: {name}',
  loading: 'Ergebnisse werden geladen …',
  eventNotFound: 'Diese Veranstaltung wurde nicht gefunden. Bitte prüfen Sie den Link.',
  loadFailed: 'Die Ergebnisse konnten nicht geladen werden.',
  checking: 'Wird geprüft …',

  notPublishedTitle: 'Noch nicht veröffentlicht',
  notPublished:
    'Die Ergebnisse dieser Veranstaltung sind noch nicht veröffentlicht. Bitte schauen Sie später noch einmal vorbei.',
  checkAgain: 'Erneut prüfen',

  passwordTitle: 'Passwort erforderlich',
  passwordIntro:
    'Die Ergebnisse dieser Veranstaltung sind passwortgeschützt. Geben Sie das Passwort ein, das Sie vom Veranstalter erhalten haben.',
  passwordLabel: 'Passwort',
  passwordSubmit: 'Ergebnisse anzeigen',
  passwordChecking: 'Passwort wird geprüft …',
  passwordMissing: 'Bitte geben Sie das Passwort ein.',
  lockedMinutes_one:
    'Zu viele falsche Eingaben. Bitte warten Sie {count} Minute und versuchen Sie es dann erneut.',
  lockedMinutes_other:
    'Zu viele falsche Eingaben. Bitte warten Sie {count} Minuten und versuchen Sie es dann erneut.',
  lockedSeconds_one:
    'Zu viele falsche Eingaben. Bitte warten Sie {count} Sekunde und versuchen Sie es dann erneut.',
  lockedSeconds_other:
    'Zu viele falsche Eingaben. Bitte warten Sie {count} Sekunden und versuchen Sie es dann erneut.',

  filterLabel: 'Altersklasse',
  filterAll: 'Alle Altersklassen',
  count_one: '{count} Ergebnis',
  count_other: '{count} Ergebnisse',
  countInGroup_one: '{count} Ergebnis in der Altersklasse {ageGroup}',
  countInGroup_other: '{count} Ergebnisse in der Altersklasse {ageGroup}',
  caption: 'Ergebnisliste {name}',
  captionInGroup: 'Ergebnisliste {name}, Altersklasse {ageGroup}',
  empty: 'Es liegen noch keine Ergebnisse vor.',
  emptyHint: 'Erfassen Sie Start- und Zielzeiten und veröffentlichen Sie die Ergebnisse.',
  emptyInGroup: 'In dieser Altersklasse liegen noch keine Ergebnisse vor.',

  columns: {
    rank: 'Platz',
    ageGroupRank: 'Platz in Altersklasse',
    overallRank: 'Gesamtplatz',
    name: 'Name',
    startNumber: 'Startnr.',
    ageGroup: 'Altersklasse',
    time: 'Zeit',
    certificate: 'Urkunde',
  },
  missing: {
    rank: 'kein Platz',
    startNumber: 'keine Startnummer',
    ageGroup: 'keine Altersklasse',
  },

  certificate: 'Urkunde erstellen',
  certificateBusy: 'Wird erstellt …',
  certificateFor: 'für {name}',
  certificateDone: 'Die Urkunde für {name} wurde heruntergeladen.',
  certificateFailed: 'Die Urkunde für {name} konnte nicht erstellt werden. {reason}',
};

export const en: Translation<typeof de> = {
  title: 'Results',
  titleWithEvent: 'Results: {name}',
  loading: 'Loading results …',
  eventNotFound: 'This event was not found. Please check the link.',
  loadFailed: 'The results could not be loaded.',
  checking: 'Checking …',

  notPublishedTitle: 'Not yet published',
  notPublished: 'The results of this event have not been published yet. Please come back later.',
  checkAgain: 'Check again',

  passwordTitle: 'Password required',
  passwordIntro:
    'The results of this event are password-protected. Enter the password you received from the organizer.',
  passwordLabel: 'Password',
  passwordSubmit: 'Show results',
  passwordChecking: 'Checking password …',
  passwordMissing: 'Please enter the password.',
  lockedMinutes_one: 'Too many incorrect attempts. Please wait {count} minute, then try again.',
  lockedMinutes_other: 'Too many incorrect attempts. Please wait {count} minutes, then try again.',
  lockedSeconds_one: 'Too many incorrect attempts. Please wait {count} second, then try again.',
  lockedSeconds_other: 'Too many incorrect attempts. Please wait {count} seconds, then try again.',

  filterLabel: 'Age group',
  filterAll: 'All age groups',
  count_one: '{count} result',
  count_other: '{count} results',
  countInGroup_one: '{count} result in age group {ageGroup}',
  countInGroup_other: '{count} results in age group {ageGroup}',
  caption: 'Results of {name}',
  captionInGroup: 'Results of {name}, age group {ageGroup}',
  empty: 'There are no results yet.',
  emptyHint: 'Record start and finish times, then publish the results.',
  emptyInGroup: 'There are no results in this age group yet.',

  columns: {
    rank: 'Rank',
    ageGroupRank: 'Rank in age group',
    overallRank: 'Overall rank',
    name: 'Name',
    startNumber: 'Start no.',
    ageGroup: 'Age group',
    time: 'Time',
    certificate: 'Certificate',
  },
  missing: {
    rank: 'no rank',
    startNumber: 'no start number',
    ageGroup: 'no age group',
  },

  certificate: 'Generate certificate',
  certificateBusy: 'Generating …',
  certificateFor: 'for {name}',
  certificateDone: 'The certificate for {name} has been downloaded.',
  certificateFailed: 'The certificate for {name} could not be created. {reason}',
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    results: typeof de;
  }
}
