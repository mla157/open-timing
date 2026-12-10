import type { Translation } from '../../../i18n/types';

export const de = {
  title: 'Audit-Protokoll',
  intro:
    'Anmeldungen und administrative Änderungen, neueste zuerst. Das Protokoll ist schreibgeschützt.',
  time: 'Zeit',
  user: 'Benutzer',
  action: 'Aktion',
  entity: 'Objekt',
  details: 'Details',
  loadMore: 'Weitere Einträge laden',
  loading: 'Einträge werden geladen …',
  empty: 'Es gibt noch keine Einträge.',
  loadFailed: 'Das Protokoll konnte nicht geladen werden.',
  unknownUser: 'Unbekannt',
};

export const en: Translation<typeof de> = {
  title: 'Audit log',
  intro: 'Sign-ins and administrative changes, newest first. The log is read-only.',
  time: 'Time',
  user: 'User',
  action: 'Action',
  entity: 'Entity',
  details: 'Details',
  loadMore: 'Load more entries',
  loading: 'Loading entries …',
  empty: 'There are no entries yet.',
  loadFailed: 'The log could not be loaded.',
  unknownUser: 'Unknown',
};
