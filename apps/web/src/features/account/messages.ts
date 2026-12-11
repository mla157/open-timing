import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Ihr Konto',
  intro: 'Ändern Sie hier Ihren Namen und Ihr Passwort und verwalten Sie Ihre Sitzungen.',
  profile: {
    heading: 'Name',
    displayName: 'Anzeigename',
    submit: 'Namen speichern',
    saved: 'Ihr Name wurde gespeichert.',
    required: 'Bitte geben Sie einen Namen ein.',
    tooLong: 'Der Name darf höchstens {max} Zeichen lang sein.',
  },
  password: {
    heading: 'Passwort ändern',
    intro: 'Andere Geräte werden danach abgemeldet und müssen sich neu anmelden.',
    current: 'Aktuelles Passwort',
    new: 'Neues Passwort',
    confirm: 'Neues Passwort wiederholen',
    hint: 'Mindestens {min} Zeichen.',
    submit: 'Passwort ändern',
    saved: 'Ihr Passwort wurde geändert.',
    required: 'Bitte füllen Sie dieses Feld aus.',
    tooShort: 'Das Passwort muss mindestens {min} Zeichen lang sein.',
    mismatch: 'Die beiden Passwörter stimmen nicht überein.',
    demoHint:
      'Auf dieser Demo-Instanz ist das Passwort für alle Besucher gleich und kann nicht geändert werden.',
  },
  sessions: {
    heading: 'Sitzungen',
    intro: 'Geräte, an denen Sie angemeldet sind.',
    current: 'Diese Sitzung',
    created: 'Angemeldet am {date}',
    lastSeen: 'Zuletzt aktiv am {date}',
    logoutOthers: 'Andere Sitzungen beenden',
    othersEnded: 'Alle anderen Sitzungen wurden beendet.',
    logoutEverywhere: 'Überall abmelden',
    confirmTitle: 'Überall abmelden?',
    confirmText:
      'Alle Sitzungen, auch diese, werden beendet. Sie müssen sich danach erneut anmelden.',
    loadFailed: 'Die Sitzungen konnten nicht geladen werden.',
    demoHint:
      'Die Demo-Konten werden von allen Besuchern gemeinsam genutzt. Sitzungen können hier nicht beendet werden.',
  },
};

export const en: Translation<typeof de> = {
  title: 'Your account',
  intro: 'Change your name and password, and manage your sessions here.',
  profile: {
    heading: 'Name',
    displayName: 'Display name',
    submit: 'Save name',
    saved: 'Your name was saved.',
    required: 'Please enter a name.',
    tooLong: 'The name must have at most {max} characters.',
  },
  password: {
    heading: 'Change password',
    intro: 'Other devices are signed out afterwards and have to sign in again.',
    current: 'Current password',
    new: 'New password',
    confirm: 'Repeat the new password',
    hint: 'At least {min} characters.',
    submit: 'Change password',
    saved: 'Your password was changed.',
    required: 'Please fill in this field.',
    tooShort: 'The password must have at least {min} characters.',
    mismatch: 'The two passwords do not match.',
    demoHint:
      'On this demo instance the password is the same for every visitor and cannot be changed.',
  },
  sessions: {
    heading: 'Sessions',
    intro: 'Devices you are signed in on.',
    current: 'This session',
    created: 'Signed in on {date}',
    lastSeen: 'Last active on {date}',
    logoutOthers: 'End other sessions',
    othersEnded: 'All other sessions were ended.',
    logoutEverywhere: 'Log out everywhere',
    confirmTitle: 'Log out everywhere?',
    confirmText:
      'Every session, including this one, is ended. You have to sign in again afterwards.',
    loadFailed: 'The sessions could not be loaded.',
    demoHint: 'The demo accounts are shared by every visitor. Sessions cannot be ended here.',
  },
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    account: typeof de;
  }
}
