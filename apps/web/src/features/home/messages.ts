import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Willkommen bei open-timing',
  intro:
    'Anmeldung, Zeitnahme und Ergebnisse für Ihre Veranstaltung: freie Software für Vereine, die sie selbst betreiben.',
  login: 'Zur Anmeldung',
  admin: 'Zur Verwaltung',
  upcomingEvents: 'Kommende Veranstaltungen',
  eventsHeading: 'Ihre Veranstaltungen',
  eventsEmpty: 'Ihnen ist noch keine Veranstaltung zugeordnet.',
  timekeeping: 'Zur Zeitnahme',
  results: 'Ergebnisse',
  manage: 'Verwalten',
  factsHeading: 'Auf einen Blick',
  facts: {
    selfHosted: 'Selbst hosten: ein Docker-Image',
    database: 'SQLite inklusive',
    languages: 'Deutsch & Englisch',
    license: 'MIT-Lizenz',
  },
  featuresHeading: 'Was open-timing kann',
  features: {
    registration: {
      title: 'Selbst-Anmeldung',
      text: 'Teilnehmende melden sich über einen Link an: mit Datenschutzhinweis, Einwilligung und Duplikatserkennung.',
    },
    timekeeping: {
      title: 'Zeitnahme auf dem Handy',
      text: 'Start und Ziel per Tastatur, Hardware-Taste oder Transponder. Zeiten bleiben offline auf dem Gerät und werden später in Reihenfolge hochgeladen.',
    },
    results: {
      title: 'Ergebnisse und Ranglisten',
      text: 'Rangliste gesamt und je Altersklasse, konfigurierbare Zeitauflösung, öffentliche Ergebnisseite mit optionalem Passwortschutz.',
    },
    certificates: {
      title: 'Urkunden als PDF',
      text: 'Urkunden für Einzelpersonen oder alle Teilnehmenden auf einmal, optional mit Hintergrundbild.',
    },
    privacy: {
      title: 'Datenschutz eingebaut',
      text: 'Veranstaltungen anonymisieren statt löschen: Ergebnisse bleiben, personenbezogene Daten verschwinden.',
    },
    selfHosted: {
      title: 'Selbst hosten, ohne Abhängigkeiten',
      text: 'Ein Prozess bedient API und Web-App, SQLite ist eingebaut, PostgreSQL optional. Kein externer Dienst.',
    },
  },
  stepsHeading: 'So läuft ein Wettbewerb',
  steps: {
    create: {
      title: 'Veranstaltung anlegen',
      text: 'Altersklassen aus einer Vorlage, Anmeldeformular und Startliste mit Startzeiten im festen Intervall.',
    },
    record: {
      title: 'Zeiten erfassen',
      text: 'Am Start und im Ziel: Jede Zeit landet zuerst auf dem Gerät. Eine Internetverbindung ist beim Erfassen nicht nötig.',
    },
    publish: {
      title: 'Ergebnisse veröffentlichen',
      text: 'Rangliste prüfen, veröffentlichen, Urkunden ausgeben. Andere Zeitnehmer sehen neue Zeiten live.',
    },
  },
  infographicHeading: 'Vom Startschuss bis zur Rangliste',
  infographicCaption:
    'Jede Zeit wird auf dem Gerät erfasst, mit dem Uhrzeit-Abgleich des Servers verrechnet und in die Rangliste einsortiert.',
  legend: {
    startLine: 'Startlinie',
    bars: 'Zielzeiten',
    rank: 'Platz',
  },
};

export const en: Translation<typeof de> = {
  title: 'Welcome to open-timing',
  intro:
    'Registration, timekeeping and results for your event: free software that clubs run themselves.',
  login: 'Go to login',
  admin: 'Go to administration',
  upcomingEvents: 'Upcoming events',
  eventsHeading: 'Your events',
  eventsEmpty: 'No event is assigned to you yet.',
  timekeeping: 'Timekeeping',
  results: 'Results',
  manage: 'Manage',
  factsHeading: 'At a glance',
  facts: {
    selfHosted: 'Self-hosted: one Docker image',
    database: 'SQLite included',
    languages: 'German & English',
    license: 'MIT license',
  },
  featuresHeading: 'What open-timing does',
  features: {
    registration: {
      title: 'Self-registration',
      text: 'Participants register through a link: privacy notice, explicit consent and duplicate detection included.',
    },
    timekeeping: {
      title: 'Timekeeping on a phone',
      text: 'Start and finish by keyboard, hardware button or transponder. Times stay on the device while offline and upload later, in order.',
    },
    results: {
      title: 'Results and rankings',
      text: 'Ranking overall and per age group, configurable time resolution, a public results page with optional password.',
    },
    certificates: {
      title: 'PDF certificates',
      text: 'Certificates for single participants or all of them at once, optionally with a background image.',
    },
    privacy: {
      title: 'Privacy built in',
      text: 'Anonymize events instead of deleting them: results remain, personal data disappears.',
    },
    selfHosted: {
      title: 'Self-hosted, no dependencies',
      text: 'One process serves the API and the web app, SQLite is built in, PostgreSQL optional. No external service.',
    },
  },
  stepsHeading: 'How an event runs',
  steps: {
    create: {
      title: 'Create the event',
      text: 'Age groups from a template, the registration form and a start list with start times at a fixed interval.',
    },
    record: {
      title: 'Record the times',
      text: 'At the start and the finish: every time is stored on the device first. Recording does not need a connection.',
    },
    publish: {
      title: 'Publish the results',
      text: 'Check the ranking, publish it, hand out certificates. Other timekeepers see new times live.',
    },
  },
  infographicHeading: 'From the start signal to the ranking',
  infographicCaption:
    'Every time is recorded on the device, corrected by the measured clock offset against the server, and sorted into the ranking.',
  legend: {
    startLine: 'Start line',
    bars: 'Finish times',
    rank: 'Rank',
  },
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    home: typeof de;
  }
}
