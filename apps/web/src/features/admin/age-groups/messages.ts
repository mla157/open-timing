import type { Translation } from '../../../i18n/types';

export const de = {
  title: 'Altersklassen',
  intro:
    'Jede Altersklasse hat einen Namen, einen Geschlechtsfilter und einen Bereich von Lebensjahren (einschließlich der Grenzen). Das Alter wird so berechnet: {basis}. Änderungen ordnen alle Anmeldungen neu zu.',
  caption: 'Altersklassen der Veranstaltung',
  empty: 'Es gibt noch keine Altersklassen. Fügen Sie eine hinzu oder wenden Sie eine Vorlage an.',
  add: 'Altersklasse hinzufügen',
  saved_one: 'Die Altersklasse wurde gespeichert. {count} Anmeldung wurde neu zugeordnet.',
  saved_other: 'Die Altersklasse wurde gespeichert. {count} Anmeldungen wurden neu zugeordnet.',
  deleted_one: 'Die Altersklasse „{name}“ wurde gelöscht. {count} Anmeldung wurde neu zugeordnet.',
  deleted_other:
    'Die Altersklasse „{name}“ wurde gelöscht. {count} Anmeldungen wurden neu zugeordnet.',
  columns: {
    name: 'Name',
    genderFilter: 'Geschlecht',
    minValue: 'Alter von',
    maxValue: 'Alter bis',
  },
  editNamed: 'Altersklasse {name} bearbeiten',
  deleteNamed: 'Altersklasse {name} löschen',
  deleteTitle: 'Altersklasse „{name}“ löschen?',
  deleteBody:
    'Die Anmeldungen dieser Altersklasse werden einer anderen passenden Altersklasse zugeordnet. Gibt es keine, gelten sie als „nicht zugeordnet“.',
  templateHeading: 'Vorlage anwenden',
  templateText:
    'Eine Vorlage legt mehrere Altersklassen auf einmal an. Sie können sie danach bearbeiten.',
  template: 'Vorlage',
  templatePlaceholder: 'Vorlage wählen',
  applyTemplate: 'Vorlage anwenden',
  templateAskTitle: 'Vorlage zu den vorhandenen Altersklassen hinzufügen?',
  templateAskBody:
    'Es gibt bereits Altersklassen. Die Vorlage fügt weitere hinzu und löscht keine. Bereiche, die sich überschneiden, werden angezeigt.',
  templateApplied_one: 'Die Vorlage wurde angewendet: {count} Altersklasse angelegt.',
  templateApplied_other: 'Die Vorlage wurde angewendet: {count} Altersklassen angelegt.',
  templateAppliedOverlaps_one:
    'Die Vorlage wurde angewendet: {count} Altersklasse angelegt. {overlaps} Altersklassen überschneiden sich mit anderen. Bitte prüfen Sie die Bereiche.',
  templateAppliedOverlaps_other:
    'Die Vorlage wurde angewendet: {count} Altersklassen angelegt. {overlaps} Altersklassen überschneiden sich mit anderen. Bitte prüfen Sie die Bereiche.',
  templateNames: {
    tenYear: 'Zehnjahresgruppen',
    fiveYear: 'Fünfjahresgruppen',
    youthAdults: 'Jugend und Erwachsene (alle Geschlechter)',
    germanCyclingRoad: 'German Cycling (BDR) Straßenradsport',
  },
  form: {
    createTitle: 'Altersklasse hinzufügen',
    editTitle: 'Altersklasse bearbeiten',
    name: 'Name',
    genderFilter: 'Geschlecht',
    minValue: 'Alter von (Jahre)',
    maxValue: 'Alter bis (Jahre)',
    saveAnyway: 'Trotzdem speichern',
    overlapTitle: 'Überschneidung',
    overlapText:
      'Diese Altersklasse überschneidet sich mit Altersklassen desselben Geschlechtsfilters. Eine Person kann dann nur in die erste passende Klasse eingeordnet werden.',
    overlapItem: '{name} ({min} bis {max} Jahre)',
  },
};

export const en: Translation<typeof de> = {
  title: 'Age groups',
  intro:
    'Each age group has a name, a gender filter and a range of ages in years (limits included). Age is computed like this: {basis}. A change reassigns all registrations.',
  caption: 'Age groups of the event',
  empty: 'There are no age groups yet. Add one or apply a template.',
  add: 'Add age group',
  saved_one: 'The age group was saved. {count} registration was reassigned.',
  saved_other: 'The age group was saved. {count} registrations were reassigned.',
  deleted_one: 'The age group “{name}” was deleted. {count} registration was reassigned.',
  deleted_other: 'The age group “{name}” was deleted. {count} registrations were reassigned.',
  columns: {
    name: 'Name',
    genderFilter: 'Gender',
    minValue: 'Age from',
    maxValue: 'Age to',
  },
  editNamed: 'Edit age group {name}',
  deleteNamed: 'Delete age group {name}',
  deleteTitle: 'Delete the age group “{name}”?',
  deleteBody:
    'The registrations of this age group are assigned to another matching age group. If there is none, they count as “not assigned”.',
  templateHeading: 'Apply a template',
  templateText: 'A template creates several age groups at once. You can edit them afterwards.',
  template: 'Template',
  templatePlaceholder: 'Choose a template',
  applyTemplate: 'Apply template',
  templateAskTitle: 'Add the template to the existing age groups?',
  templateAskBody:
    'There are age groups already. The template adds more and deletes none. Ranges that overlap are shown.',
  templateApplied_one: 'The template was applied: {count} age group created.',
  templateApplied_other: 'The template was applied: {count} age groups created.',
  templateAppliedOverlaps_one:
    'The template was applied: {count} age group created. {overlaps} age groups overlap others. Please check the ranges.',
  templateAppliedOverlaps_other:
    'The template was applied: {count} age groups created. {overlaps} age groups overlap others. Please check the ranges.',
  templateNames: {
    tenYear: 'Ten-year bands',
    fiveYear: 'Five-year bands',
    youthAdults: 'Youth and adults (all genders)',
    germanCyclingRoad: 'German Cycling (BDR) road racing',
  },
  form: {
    createTitle: 'Add age group',
    editTitle: 'Edit age group',
    name: 'Name',
    genderFilter: 'Gender',
    minValue: 'Age from (years)',
    maxValue: 'Age to (years)',
    saveAnyway: 'Save anyway',
    overlapTitle: 'Overlap',
    overlapText:
      'This age group overlaps age groups with the same gender filter. A person can then only be placed in the first matching group.',
    overlapItem: '{name} ({min} to {max} years)',
  },
};
