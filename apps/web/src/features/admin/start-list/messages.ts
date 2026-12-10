import type { Translation } from '../../../i18n/types';

export const de = {
  title: 'Startliste',
  columns: {
    startNumber: 'Startnr.',
    startTime: 'Startzeit',
    name: 'Name',
    ageGroup: 'Altersklasse',
    status: 'Status',
  },
  empty: 'Noch keine Startnummern vergeben.',
  summary_one: '{assigned} von {count} Anmeldung hat Startnummer und Startzeit.',
  summary_other: '{assigned} von {count} Anmeldungen haben Startnummer und Startzeit.',
  generateHeading: 'Startliste erzeugen',
  regenerateHeading: 'Startliste ergänzen',
  generateText:
    'Nur Anmeldungen ohne Startnummer und Startzeit erhalten neue Werte. Bereits vergebene Startnummern und Startzeiten bleiben unverändert, auch wenn Sie die Startliste erneut erzeugen.',
  nothingPending: 'Alle Anmeldungen haben Startnummer und Startzeit. Es gibt nichts zu ergänzen.',
  noRegistrations:
    'Es gibt noch keine Anmeldungen. Eine Startliste kann erst erzeugt werden, wenn Anmeldungen vorliegen.',
  form: {
    order: 'Reihenfolge',
    firstStartTime: 'Erste Startzeit',
    firstStartTimeHint:
      'Datum und Uhrzeit des ersten Starts. Sind schon Startzeiten vergeben, beginnen neue Starts ein Intervall nach der letzten vergebenen Startzeit und dieser Wert wird nicht gebraucht.',
    firstStartTimeRequired: 'Bitte geben Sie die erste Startzeit an.',
    firstStartNumber: 'Erste Startnummer',
    firstStartNumberHint:
      'Leer lassen für die Nummer 1. Sind schon Startnummern vergeben, folgen neue Nummern auf die höchste.',
    interval: 'Startintervall (Sekunden)',
    intervalHint:
      'Abstand zwischen zwei Startzeiten, zum Beispiel 30 oder 0,5. Leer lassen, um das Intervall der Veranstaltung zu verwenden.',
    intervalRequired: 'Bitte geben Sie ein Startintervall an. Die Veranstaltung hat keines.',
    preview_one: 'Beim Absenden erhält {count} Anmeldung Startnummer und Startzeit.',
    preview_other: 'Beim Absenden erhalten {count} Anmeldungen Startnummer und Startzeit.',
    generate: 'Startliste erzeugen',
    regenerate: 'Fehlende Startnummern ergänzen',
  },
  orders: {
    random: 'Zufällig',
    registration_time: 'Nach Anmeldezeitpunkt',
    manual: 'Von Hand',
  },
  manual: {
    intro:
      'Ordnen Sie die Anmeldungen ohne Startnummer in der Reihenfolge des Starts. Mit den Pfeilen verschieben Sie einen Eintrag um eine Stelle.',
    listLabel: 'Startreihenfolge der Anmeldungen ohne Startnummer',
    up: '{name} nach oben verschieben',
    down: '{name} nach unten verschieben',
    moved: '{name} steht jetzt an Position {position} von {total}.',
  },
  generated_one:
    'Die Startliste wurde ergänzt: {count} Anmeldung hat Startnummer und Startzeit erhalten.',
  generated_other:
    'Die Startliste wurde ergänzt: {count} Anmeldungen haben Startnummer und Startzeit erhalten.',
  listHeading: 'Aktuelle Startliste',
  openPrint: 'Druckansicht öffnen',
  openTimekeeping: 'Zeitnahme öffnen',
  caption: 'Startliste',
  print: {
    title: 'Startliste: {name}',
    back: 'Zurück zur Startliste',
  },
};

export const en: Translation<typeof de> = {
  title: 'Start list',
  columns: {
    startNumber: 'Start no.',
    startTime: 'Start time',
    name: 'Name',
    ageGroup: 'Age group',
    status: 'Status',
  },
  empty: 'No start numbers assigned yet.',
  summary_one: '{assigned} of {count} registration has a start number and start time.',
  summary_other: '{assigned} of {count} registrations have a start number and start time.',
  generateHeading: 'Generate the start list',
  regenerateHeading: 'Complete the start list',
  generateText:
    'Only registrations without a start number and start time receive new values. Start numbers and start times that are already assigned stay unchanged, even if you generate the start list again.',
  nothingPending: 'All registrations have a start number and start time. There is nothing to add.',
  noRegistrations:
    'There are no registrations yet. A start list can only be generated once registrations exist.',
  form: {
    order: 'Order',
    firstStartTime: 'First start time',
    firstStartTimeHint:
      'Date and time of the first start. If start times are assigned already, new starts begin one interval after the last assigned start time and this value is not needed.',
    firstStartTimeRequired: 'Please enter the first start time.',
    firstStartNumber: 'First start number',
    firstStartNumberHint:
      'Leave empty for number 1. If start numbers are assigned already, new numbers follow the highest one.',
    interval: 'Start interval (seconds)',
    intervalHint:
      'Time between two start times, for example 30 or 0.5. Leave empty to use the interval of the event.',
    intervalRequired: 'Please enter a start interval. The event has none.',
    preview_one: 'When submitted, {count} registration receives a start number and time.',
    preview_other: 'When submitted, {count} registrations receive a start number and time.',
    generate: 'Generate start list',
    regenerate: 'Add missing start numbers',
  },
  orders: {
    random: 'Random',
    registration_time: 'By registration time',
    manual: 'By hand',
  },
  manual: {
    intro:
      'Put the registrations without a start number in the order of the start. The arrows move an entry by one place.',
    listLabel: 'Start order of the registrations without a start number',
    up: 'Move {name} up',
    down: 'Move {name} down',
    moved: '{name} is now at position {position} of {total}.',
  },
  generated_one:
    'The start list was completed: {count} registration received a start number and start time.',
  generated_other:
    'The start list was completed: {count} registrations received a start number and start time.',
  listHeading: 'Current start list',
  openPrint: 'Open print view',
  openTimekeeping: 'Open timekeeping',
  caption: 'Start list',
  print: {
    title: 'Start list: {name}',
    back: 'Back to the start list',
  },
};
