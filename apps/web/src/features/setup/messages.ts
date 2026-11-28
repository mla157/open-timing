import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Ersteinrichtung',
  intro:
    'open-timing hat noch kein Benutzerkonto. Legen Sie jetzt das Konto des ersten Administrators an. Damit verwalten Sie danach Benutzer und Veranstaltungen.',
  displayName: 'Ihr Name',
  email: 'E-Mail-Adresse',
  password: 'Passwort',
  passwordHint: 'Mindestens {min} Zeichen.',
  passwordConfirm: 'Passwort wiederholen',
  submit: 'Administrator anlegen',
  required: 'Bitte füllen Sie dieses Feld aus.',
  emailInvalid: 'Bitte geben Sie eine gültige E-Mail-Adresse an.',
  nameTooLong: 'Bitte geben Sie höchstens {max} Zeichen ein.',
  passwordTooShort: 'Das Passwort muss mindestens {min} Zeichen lang sein.',
  passwordTooLong: 'Das Passwort darf höchstens {max} Zeichen lang sein.',
  passwordMismatch: 'Die beiden Passwörter stimmen nicht überein.',
  done: 'Die Einrichtung ist abgeschlossen. Es gibt bereits einen Administrator.',
  toLogin: 'Zur Anmeldung',
  toAdmin: 'Zur Verwaltung',
};

export const en: Translation<typeof de> = {
  title: 'First-run setup',
  intro:
    'open-timing has no user account yet. Create the account of the first administrator now. You then manage users and events with it.',
  displayName: 'Your name',
  email: 'Email address',
  password: 'Password',
  passwordHint: 'At least {min} characters.',
  passwordConfirm: 'Repeat the password',
  submit: 'Create administrator',
  required: 'Please fill in this field.',
  emailInvalid: 'Please enter a valid email address.',
  nameTooLong: 'Please enter at most {max} characters.',
  passwordTooShort: 'The password must be at least {min} characters long.',
  passwordTooLong: 'The password must be at most {max} characters long.',
  passwordMismatch: 'The two passwords do not match.',
  done: 'The setup is complete. An administrator exists already.',
  toLogin: 'Go to login',
  toAdmin: 'Go to the administration',
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    setup: typeof de;
  }
}
