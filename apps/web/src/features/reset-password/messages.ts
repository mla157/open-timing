import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Passwort zurücksetzen',
  requestIntro:
    'Geben Sie die E-Mail-Adresse Ihres Kontos ein. Wir senden Ihnen einen Link, mit dem Sie ein neues Passwort festlegen.',
  email: 'E-Mail-Adresse',
  send: 'Link senden',
  sent: 'Wenn zu dieser Adresse ein Konto besteht, haben wir eine E-Mail mit einem Link gesendet. Der Link kann einmal verwendet werden und gilt 60 Minuten.',
  confirmIntro: 'Legen Sie ein neues Passwort für Ihr Konto fest.',
  password: 'Neues Passwort',
  passwordHint: 'Mindestens {min} Zeichen.',
  passwordConfirm: 'Neues Passwort wiederholen',
  submit: 'Passwort speichern',
  required: 'Bitte füllen Sie dieses Feld aus.',
  emailInvalid: 'Bitte geben Sie eine gültige E-Mail-Adresse an.',
  passwordTooShort: 'Das Passwort muss mindestens {min} Zeichen lang sein.',
  passwordTooLong: 'Das Passwort darf höchstens {max} Zeichen lang sein.',
  passwordMismatch: 'Die beiden Passwörter stimmen nicht überein.',
  done: 'Ihr neues Passwort ist gespeichert. Sie können sich jetzt anmelden.',
  toLogin: 'Zur Anmeldung',
  requestNew: 'Neuen Link anfordern',
  back: 'Zurück zur Anmeldung',
};

export const en: Translation<typeof de> = {
  title: 'Reset password',
  requestIntro:
    'Enter the email address of your account. We send you a link with which you set a new password.',
  email: 'Email address',
  send: 'Send link',
  sent: 'If an account exists for this address, we sent an email with a link. The link can be used once and is valid for 60 minutes.',
  confirmIntro: 'Set a new password for your account.',
  password: 'New password',
  passwordHint: 'At least {min} characters.',
  passwordConfirm: 'Repeat the new password',
  submit: 'Save password',
  required: 'Please fill in this field.',
  emailInvalid: 'Please enter a valid email address.',
  passwordTooShort: 'The password must be at least {min} characters long.',
  passwordTooLong: 'The password must be at most {max} characters long.',
  passwordMismatch: 'The two passwords do not match.',
  done: 'Your new password is saved. You can log in now.',
  toLogin: 'Go to login',
  requestNew: 'Request a new link',
  back: 'Back to login',
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    resetPassword: typeof de;
  }
}
