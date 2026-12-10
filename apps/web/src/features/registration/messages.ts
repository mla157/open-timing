import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Anmeldung zur Veranstaltung',
  loading: 'Veranstaltung wird geladen …',
  event: {
    date: 'Datum',
    location: 'Ort',
    deadline: 'Anmeldeschluss',
  },
  loadFailed: {
    title: 'Die Veranstaltung konnte nicht geladen werden',
  },
  notFound: {
    title: 'Veranstaltung nicht gefunden',
    text: 'Zu diesem Link gibt es keine Veranstaltung. Bitte prüfen Sie den Link, den Sie vom Veranstalter erhalten haben.',
  },
  closed: {
    title: 'Die Anmeldung ist geschlossen',
    closed: 'Der Veranstalter hat die Anmeldung für diese Veranstaltung geschlossen.',
    deadlinePassed: 'Die Anmeldefrist ist am {deadline} abgelaufen.',
    limitReached:
      'Die Höchstzahl der Teilnehmenden ist erreicht. Es sind keine weiteren Anmeldungen möglich.',
    help: 'Bei Fragen wenden Sie sich bitte an den Veranstalter.',
  },
  form: {
    intro: 'Für die Anmeldung brauchen Sie kein Benutzerkonto.',
    firstName: 'Vorname',
    lastName: 'Nachname',
    birthDate: 'Geburtsdatum',
    birthDateFormat: 'JJJJ-MM-TT',
    birthDateHint:
      'Wählen Sie das Datum aus oder geben Sie es im Format JJJJ-MM-TT ein, zum Beispiel 1985-03-27.',
    gender: 'Geschlecht',
    genderPlaceholder: 'Bitte wählen',
    contact: 'E-Mail-Adresse oder Telefonnummer',
    contactHint: 'Der Veranstalter erreicht Sie darüber bei Rückfragen.',
    privacyTitle: 'Datenschutzhinweis',
    privacyFallback:
      'Der Veranstalter hat keinen eigenen Datenschutzhinweis hinterlegt. Ihre Angaben (Name, Geburtsdatum, Geschlecht und Kontakt) werden für die Organisation und Auswertung dieser Veranstaltung gespeichert.',
    consent:
      'Ich habe den Datenschutzhinweis gelesen und willige in die Verarbeitung meiner Angaben für diese Veranstaltung ein.',
    submit: 'Anmeldung absenden',
    submitting: 'Anmeldung wird gesendet …',
  },
  errors: {
    submitFailedTitle: 'Die Anmeldung konnte nicht gesendet werden',
    firstName: {
      required: 'Geben Sie Ihren Vornamen ein.',
      tooLong: 'Der Vorname darf höchstens {max} Zeichen lang sein.',
    },
    lastName: {
      required: 'Geben Sie Ihren Nachnamen ein.',
      tooLong: 'Der Nachname darf höchstens {max} Zeichen lang sein.',
    },
    birthDate: {
      required: 'Geben Sie Ihr Geburtsdatum ein.',
      invalid:
        'Geben Sie ein gültiges Geburtsdatum im Format JJJJ-MM-TT ein, zum Beispiel 1985-03-27.',
    },
    gender: {
      required: 'Wählen Sie Ihr Geschlecht aus.',
    },
    contact: {
      required: 'Geben Sie Ihre E-Mail-Adresse oder Telefonnummer ein.',
      tooLong: 'Die E-Mail-Adresse oder Telefonnummer darf höchstens {max} Zeichen lang sein.',
    },
    consent: {
      required: 'Stimmen Sie dem Datenschutzhinweis zu, um sich anzumelden.',
    },
    serverInvalid: 'Bitte prüfen Sie Ihre Eingabe im Feld „{field}“.',
    duplicate:
      'Für diesen Vornamen, Nachnamen und dieses Geburtsdatum gibt es bereits eine Anmeldung. Prüfen Sie Ihre Eingaben. Wenn Sie bereits angemeldet sind, müssen Sie nichts weiter tun.',
    rateLimited: 'Von Ihrem Netzwerk wurden zu viele Anmeldungen gesendet.',
    retryAfter_one: 'Bitte versuchen Sie es in {count} Minute erneut.',
    retryAfter_other: 'Bitte versuchen Sie es in {count} Minuten erneut.',
    retryLater: 'Bitte versuchen Sie es in einigen Minuten erneut.',
  },
  offline: {
    banner:
      'Keine Verbindung. Anmeldungen werden auf diesem Gerät gespeichert und gesendet, sobald die Verbindung wieder da ist.',
    cached:
      'Der Server ist nicht erreichbar. Angezeigt wird die zuletzt geladene Version der Veranstaltung.',
    savedTitle: 'Anmeldung gespeichert',
    savedText:
      'Danke, {name}! Die Anmeldung für „{event}“ ist auf diesem Gerät gespeichert und wird übertragen, sobald die Verbindung wieder da ist.',
    queued_one: '{count} gespeicherte Anmeldung wartet auf die Übertragung.',
    queued_other: '{count} gespeicherte Anmeldungen warten auf die Übertragung.',
    sent_one: '{count} gespeicherte Anmeldung wurde übertragen.',
    sent_other: '{count} gespeicherte Anmeldungen wurden übertragen.',
    failed_one: '{count} Anmeldung konnte noch nicht übertragen werden.',
    failed_other: '{count} Anmeldungen konnten noch nicht übertragen werden.',
    sendNow: 'Jetzt senden',
    sending: 'Wird gesendet …',
    storageFailed:
      'Die Anmeldung konnte auf diesem Gerät nicht gespeichert werden. Bitte versuchen Sie es erneut, sobald die Verbindung wieder da ist.',
  },
  success: {
    title: 'Anmeldung eingegangen',
    text: 'Danke, {name}! Ihre Anmeldung für „{event}“ ist eingegangen.',
    another: 'Weitere Person anmelden',
  },
};

export const en: Translation<typeof de> = {
  title: 'Event registration',
  loading: 'Loading the event …',
  event: {
    date: 'Date',
    location: 'Location',
    deadline: 'Registration deadline',
  },
  loadFailed: {
    title: 'The event could not be loaded',
  },
  notFound: {
    title: 'Event not found',
    text: 'There is no event for this link. Please check the link you received from the organizer.',
  },
  closed: {
    title: 'Registration is closed',
    closed: 'The organizer has closed registration for this event.',
    deadlinePassed: 'The registration deadline passed on {deadline}.',
    limitReached:
      'The maximum number of participants has been reached. No more registrations are possible.',
    help: 'If you have questions, please contact the organizer.',
  },
  form: {
    intro: 'You do not need a user account to register.',
    firstName: 'First name',
    lastName: 'Last name',
    birthDate: 'Date of birth',
    birthDateFormat: 'YYYY-MM-DD',
    birthDateHint: 'Pick the date or type it as YYYY-MM-DD, for example 1985-03-27.',
    gender: 'Gender',
    genderPlaceholder: 'Please choose',
    contact: 'Email address or phone number',
    contactHint: 'The organizer uses it to reach you with questions.',
    privacyTitle: 'Privacy notice',
    privacyFallback:
      'The organizer has not provided a privacy notice. Your details (name, date of birth, gender and contact) are stored to organize and evaluate this event.',
    consent:
      'I have read the privacy notice and consent to the processing of my details for this event.',
    submit: 'Submit registration',
    submitting: 'Sending your registration …',
  },
  errors: {
    submitFailedTitle: 'Your registration could not be sent',
    firstName: {
      required: 'Enter your first name.',
      tooLong: 'The first name can have at most {max} characters.',
    },
    lastName: {
      required: 'Enter your last name.',
      tooLong: 'The last name can have at most {max} characters.',
    },
    birthDate: {
      required: 'Enter your date of birth.',
      invalid: 'Enter a valid date of birth as YYYY-MM-DD, for example 1985-03-27.',
    },
    gender: {
      required: 'Choose your gender.',
    },
    contact: {
      required: 'Enter your email address or phone number.',
      tooLong: 'The email address or phone number can have at most {max} characters.',
    },
    consent: {
      required: 'Agree to the privacy notice to register.',
    },
    serverInvalid: 'Please check your entry in the field “{field}”.',
    duplicate:
      'A registration with this first name, last name and date of birth already exists. Check your entries. If you have already registered, you do not need to do anything else.',
    rateLimited: 'Too many registrations were sent from your network.',
    retryAfter_one: 'Please try again in {count} minute.',
    retryAfter_other: 'Please try again in {count} minutes.',
    retryLater: 'Please try again in a few minutes.',
  },
  offline: {
    banner:
      'No connection. Registrations are saved on this device and sent when the connection returns.',
    cached: 'The server cannot be reached. Showing the last loaded version of the event page.',
    savedTitle: 'Registration saved',
    savedText:
      'Thank you, {name}! The registration for “{event}” is saved on this device and will be sent when the connection returns.',
    queued_one: '{count} saved registration is waiting to be sent.',
    queued_other: '{count} saved registrations are waiting to be sent.',
    sent_one: '{count} saved registration was sent.',
    sent_other: '{count} saved registrations were sent.',
    failed_one: '{count} registration could not be sent yet.',
    failed_other: '{count} registrations could not be sent yet.',
    sendNow: 'Send now',
    sending: 'Sending …',
    storageFailed:
      'The registration could not be saved on this device. Please try again when the connection returns.',
  },
  success: {
    title: 'Registration received',
    text: 'Thank you, {name}! Your registration for “{event}” has been received.',
    another: 'Register another person',
  },
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    registration: typeof de;
  }
}
