import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Demo',
  intro:
    'Dies ist eine Demo-Instanz: Alle Daten sind Beispieldaten, werden von allen Besuchern geteilt und können jederzeit zurückgesetzt werden. Geben Sie keine echten Daten ein.',
  disabledTitle: 'Demo-Modus ist nicht aktiviert',
  disabled: 'Diese Instanz läuft nicht im Demo-Modus.',
  disabledHint:
    'Starten Sie den Server mit DEMO_MODE=true, um die Demo mit Beispieldaten einzuschalten.',
  accounts: 'Demo-Konten',
  password: 'Passwort: {password}',
  signInAs: 'Als {role} anmelden',
  openEvent: 'Demo-Veranstaltung öffnen',
  resetHeading: 'Demo zurücksetzen',
  resetText: 'Löscht alle Änderungen und stellt die Beispieldaten wieder her.',
  resetConfirm:
    'Alle Veranstaltungen, Anmeldungen und Zeiten, die seit dem letzten Zurücksetzen angelegt wurden, werden gelöscht. Fortfahren?',
  reset: 'Demo zurücksetzen',
  resetDone: 'Die Demo wurde zurückgesetzt.',
};

export const en: Translation<typeof de> = {
  title: 'Demo',
  intro:
    'This is a demo instance: all data is sample data, shared by every visitor and may be reset at any time. Do not enter real data.',
  disabledTitle: 'Demo mode is not enabled',
  disabled: 'This instance does not run in demo mode.',
  disabledHint: 'Start the server with DEMO_MODE=true to turn on the demo with sample data.',
  accounts: 'Demo accounts',
  password: 'Password: {password}',
  signInAs: 'Sign in as {role}',
  openEvent: 'Open the demo event',
  resetHeading: 'Reset the demo',
  resetText: 'Deletes every change and restores the sample data.',
  resetConfirm:
    'Every event, registration and time created since the last reset will be deleted. Continue?',
  reset: 'Reset the demo',
  resetDone: 'The demo was reset.',
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    demo: typeof de;
  }
}
