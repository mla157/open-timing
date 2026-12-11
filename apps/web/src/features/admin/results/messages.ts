import type { Translation } from '../../../i18n/types';

export const de = {
  title: 'Ergebnisse',
  publishHeading: 'Veröffentlichung',
  statusPublished:
    'Die Ergebnisse sind veröffentlicht. Jeder mit der Adresse kann sie sehen, sofern Sie keinen Passwortschutz eingerichtet haben.',
  statusUnpublished:
    'Die Ergebnisse sind nicht veröffentlicht. Die Ergebnisseite zeigt „noch nicht veröffentlicht“.',
  publicAddress: 'Adresse der Ergebnisseite:',
  openScoreboard: 'Ergebnisanzeige öffnen',
  publish: 'Ergebnisse veröffentlichen',
  unpublish: 'Veröffentlichung zurücknehmen',
  published: 'Die Ergebnisse sind jetzt veröffentlicht.',
  unpublished: 'Die Ergebnisse sind nicht mehr öffentlich.',
  unpublishTitle: 'Veröffentlichung zurücknehmen?',
  unpublishBody:
    'Die Ergebnisseite ist danach nicht mehr erreichbar und zeigt „noch nicht veröffentlicht“. Urkunden können dann nicht mehr erstellt werden.',
  displayHeading: 'Darstellung',
  abbreviate: 'Namen abgekürzt anzeigen',
  abbreviateHint:
    'Auf der Ergebnisseite erscheint zum Beispiel „Anna M.“, um weniger personenbezogene Daten zu zeigen.',
  abbreviateSaved: 'Die Einstellung wurde gespeichert.',
  accessHeading: 'Passwortschutz',
  accessActive: 'Die Ergebnisseite ist durch ein Passwort geschützt.',
  accessInactive: 'Die Ergebnisseite hat keinen Passwortschutz.',
  password: 'Passwort',
  passwordNew: 'Neues Passwort',
  passwordHint:
    'Mindestens {min} Zeichen. Das Passwort wird nur als Hash gespeichert und lässt sich nicht mehr anzeigen.',
  passwordSet: 'Passwort setzen',
  passwordChange: 'Passwort ändern',
  passwordRemove: 'Passwortschutz entfernen',
  passwordSaved:
    'Das Passwort wurde gespeichert. Wer die Ergebnisse schon gesehen hat, muss es erneut eingeben.',
  passwordRemoved: 'Der Passwortschutz wurde entfernt.',
  passwordRemoveTitle: 'Passwortschutz entfernen?',
  passwordRemoveBody: 'Veröffentlichte Ergebnisse sind danach für jeden mit der Adresse sichtbar.',
  exportHeading: 'Export',
  exportText: 'Die Zeiten sind auf die Zeitauflösung der Veranstaltung gekürzt: {resolution}.',
  exportCsv: 'Ergebnisse als CSV herunterladen',
  exportPdf: 'Ergebnisse als PDF herunterladen',
  exportExcel: 'Ergebnisse als Excel herunterladen',
  notifyHeading: 'Teilnehmende benachrichtigen',
  notifyText:
    'Sendet allen Angemeldeten mit E-Mail-Adresse den Link zur Ergebnisseite. Jede Adresse erhält nur eine E-Mail; anonymisierte Anmeldungen werden übersprungen.',
  notifyUnpublished: 'Veröffentlichen Sie zuerst die Ergebnisse.',
  notifyAction: 'Benachrichtigung senden',
  notifyAskTitle: 'Benachrichtigung senden?',
  notifyAskBody:
    'Alle Angemeldeten mit E-Mail-Adresse erhalten eine E-Mail mit dem Link zur Ergebnisseite. Das lässt sich nicht zurücknehmen.',
  notifySent: 'Benachrichtigung: {sent} gesendet, {skipped} übersprungen, {failed} fehlgeschlagen.',
};

export const en: Translation<typeof de> = {
  title: 'Results',
  publishHeading: 'Publishing',
  statusPublished:
    'The results are published. Anyone with the address can see them, unless you set up password protection.',
  statusUnpublished: 'The results are not published. The results page says “not yet published”.',
  publicAddress: 'Address of the results page:',
  openScoreboard: 'Open scoreboard',
  publish: 'Publish results',
  unpublish: 'Withdraw publication',
  published: 'The results are now published.',
  unpublished: 'The results are no longer public.',
  unpublishTitle: 'Withdraw the publication?',
  unpublishBody:
    'The results page is then unavailable and says “not yet published”. Certificates can no longer be created.',
  displayHeading: 'Display',
  abbreviate: 'Show names abbreviated',
  abbreviateHint: 'The results page shows for example “Anna M.” to expose less personal data.',
  abbreviateSaved: 'The setting was saved.',
  accessHeading: 'Password protection',
  accessActive: 'The results page is protected by a password.',
  accessInactive: 'The results page has no password protection.',
  password: 'Password',
  passwordNew: 'New password',
  passwordHint:
    'At least {min} characters. The password is stored only as a hash and cannot be shown again.',
  passwordSet: 'Set password',
  passwordChange: 'Change password',
  passwordRemove: 'Remove password protection',
  passwordSaved:
    'The password was saved. Anyone who has already seen the results must enter it again.',
  passwordRemoved: 'The password protection was removed.',
  passwordRemoveTitle: 'Remove the password protection?',
  passwordRemoveBody: 'Published results are then visible to anyone with the address.',
  exportHeading: 'Export',
  exportText: 'The times are truncated to the time resolution of the event: {resolution}.',
  exportCsv: 'Download results as CSV',
  exportPdf: 'Download results as PDF',
  exportExcel: 'Download results as Excel',
  notifyHeading: 'Notify participants',
  notifyText:
    'Emails the results page link to every registered participant with an email contact. Each address receives one email; anonymized registrations are skipped.',
  notifyUnpublished: 'Publish the results first.',
  notifyAction: 'Send notification',
  notifyAskTitle: 'Send the notification?',
  notifyAskBody:
    'Every registered participant with an email address receives an email with the results link. This cannot be undone.',
  notifySent: 'Notification: {sent} sent, {skipped} skipped, {failed} failed.',
};
