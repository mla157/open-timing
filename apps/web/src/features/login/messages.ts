import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Anmelden',
  intro:
    'Melden Sie sich mit Ihrem Konto an, um Veranstaltungen zu verwalten oder Zeiten zu erfassen.',
  email: 'E-Mail-Adresse',
  password: 'Passwort',
  submit: 'Anmelden',
  forgot: 'Passwort vergessen?',
  required: 'Bitte füllen Sie dieses Feld aus.',
  emailInvalid: 'Bitte geben Sie eine gültige E-Mail-Adresse an.',
};

export const en: Translation<typeof de> = {
  title: 'Log in',
  intro: 'Log in with your account to manage events or record times.',
  email: 'Email address',
  password: 'Password',
  submit: 'Log in',
  forgot: 'Forgot your password?',
  required: 'Please fill in this field.',
  emailInvalid: 'Please enter a valid email address.',
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    login: typeof de;
  }
}
