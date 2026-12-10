import type { Translation } from '../../../i18n/types';

/** Texts that several pages of the backend share. */
export const de = {
  nav: {
    label: 'Bereiche der Verwaltung',
    events: 'Veranstaltungen',
    series: 'Serien',
    users: 'Benutzer',
    audit: 'Protokoll',
    ops: 'Betrieb',
  },
  common: {
    loadFailed: 'Die Daten konnten nicht geladen werden.',
    actions: 'Aktionen',
    fieldErrors: {
      required: 'Bitte füllen Sie dieses Feld aus.',
      blank: 'Der Wert darf nicht nur aus Leerzeichen bestehen.',
      tooShort: 'Bitte geben Sie mindestens {min} Zeichen ein.',
      tooLong: 'Bitte geben Sie höchstens {max} Zeichen ein.',
      date: 'Bitte geben Sie ein gültiges Datum an.',
      dateTime: 'Bitte geben Sie Datum und Uhrzeit an.',
      email: 'Bitte geben Sie eine gültige E-Mail-Adresse an.',
      integer: 'Bitte geben Sie eine ganze Zahl an.',
      decimal: 'Bitte geben Sie eine Zahl an, zum Beispiel 30 oder 0,5.',
      positive: 'Bitte geben Sie eine Zahl größer als 0 an.',
      min: 'Der Wert muss mindestens {min} sein.',
      max: 'Der Wert darf höchstens {max} sein.',
      choice: 'Bitte wählen Sie einen der angebotenen Werte.',
      consent: 'Die Einwilligung ist erforderlich.',
      minAboveMax: 'Das Minimum darf nicht größer sein als das Maximum.',
      invalid: 'Bitte prüfen Sie diese Eingabe.',
    },
  },
};

export const en: Translation<typeof de> = {
  nav: {
    label: 'Administration sections',
    events: 'Events',
    series: 'Series',
    users: 'Users',
    audit: 'Audit log',
    ops: 'Operations',
  },
  common: {
    loadFailed: 'The data could not be loaded.',
    actions: 'Actions',
    fieldErrors: {
      required: 'Please fill in this field.',
      blank: 'The value must not consist of spaces only.',
      tooShort: 'Please enter at least {min} characters.',
      tooLong: 'Please enter at most {max} characters.',
      date: 'Please enter a valid date.',
      dateTime: 'Please enter a date and a time.',
      email: 'Please enter a valid email address.',
      integer: 'Please enter a whole number.',
      decimal: 'Please enter a number, for example 30 or 0.5.',
      positive: 'Please enter a number greater than 0.',
      min: 'The value must be at least {min}.',
      max: 'The value must be at most {max}.',
      choice: 'Please choose one of the offered values.',
      consent: 'Consent is required.',
      minAboveMax: 'The minimum must not be greater than the maximum.',
      invalid: 'Please check this entry.',
    },
  },
};
