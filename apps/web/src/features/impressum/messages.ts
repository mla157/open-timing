import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Impressum',
  lead: 'Angaben gemäß § 5 Digitale-Dienste-Gesetz (DDG).',
  providerHeading: 'Diensteanbieter',
  representedBy: 'Vertreten durch',
  contactHeading: 'Kontakt',
  email: 'E-Mail',
  phone: 'Telefon',
  registerHeading: 'Registereintrag',
  registerCourt: 'Registergericht',
  registerNumber: 'Registernummer',
  vatIdHeading: 'Umsatzsteuer-Identifikationsnummer',
  vatIdText: 'Umsatzsteuer-Identifikationsnummer gemäß § 27 a Umsatzsteuergesetz: {id}',
  responsibleHeading: 'Verantwortlich für den Inhalt',
  responsibleText: 'Verantwortlich für den Inhalt nach § 18 Abs. 2 Medienstaatsvertrag (MStV):',
  supervisoryHeading: 'Aufsichtsbehörde',
  disputeHeading: 'Verbraucherstreitbeilegung',
  notConfiguredTitle: 'Impressum nicht eingerichtet',
  notConfiguredText:
    'Für diese Instanz sind noch keine Betreiberangaben hinterlegt. Wer die Instanz betreibt, muss die LEGAL_*-Variablen setzen (siehe docs/configuration.md).',
  loadErrorTitle: 'Impressum konnte nicht geladen werden',
  bindingNote: 'Die deutsche Fassung ist maßgeblich.',
};

export const en: Translation<typeof de> = {
  title: 'Legal notice (Impressum)',
  lead: 'Information pursuant to § 5 of the German Digital Services Act (DDG).',
  providerHeading: 'Service provider',
  representedBy: 'Represented by',
  contactHeading: 'Contact',
  email: 'Email',
  phone: 'Phone',
  registerHeading: 'Register entry',
  registerCourt: 'Register court',
  registerNumber: 'Register number',
  vatIdHeading: 'VAT identification number',
  vatIdText: 'VAT identification number pursuant to § 27 a of the German VAT Act: {id}',
  responsibleHeading: 'Responsible for the content',
  responsibleText:
    'Responsible for the content pursuant to § 18 (2) of the German Interstate Media Treaty (MStV):',
  supervisoryHeading: 'Supervisory authority',
  disputeHeading: 'Consumer dispute resolution',
  notConfiguredTitle: 'Legal notice not configured',
  notConfiguredText:
    'No operator details are configured for this instance yet. Whoever runs the instance must set the LEGAL_* environment variables (see docs/configuration.md).',
  loadErrorTitle: 'The legal notice could not be loaded',
  bindingNote: 'The German version is legally binding.',
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    impressum: typeof de;
  }
}
