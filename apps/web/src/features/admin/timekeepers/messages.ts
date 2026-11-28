import type { Translation } from '../../../i18n/types';

export const de = {
  title: 'Zeitnehmer',
  intro:
    'Zeitnehmer dürfen nur für Veranstaltungen Zeiten erfassen, für die sie Zugriff haben. Veranstalter und Administratoren brauchen keinen Zugriff.',
  caption: 'Zeitnehmer und ihr Zugriff auf diese Veranstaltung',
  grantsCaption: 'Zeitnehmer mit Zugriff auf diese Veranstaltung',
  noTimekeepers:
    'Es gibt noch keine Benutzer mit der Rolle Zeitnehmer. Ein Administrator legt sie unter „Benutzer“ an.',
  noGrants: 'Noch kein Zeitnehmer hat Zugriff auf diese Veranstaltung.',
  noDirectory:
    'Die Benutzerliste sehen nur Administratoren. Sie können hier die Benutzer-ID eines Zeitnehmers eintragen, die Ihnen ein Administrator nennt.',
  columns: {
    name: 'Name',
    email: 'E-Mail',
    access: 'Zugriff',
    userId: 'Benutzer-ID',
    grantedAt: 'Zugriff erteilt am',
  },
  hasAccess: 'hat Zugriff',
  noAccess: 'kein Zugriff',
  grant: 'Zugriff erteilen',
  grantNamed: 'Zugriff für {name} erteilen',
  revoke: 'Zugriff entziehen',
  revokeNamed: 'Zugriff für {name} entziehen',
  granted: 'Der Zugriff wurde erteilt.',
  grantedNamed: '{name} hat jetzt Zugriff auf diese Veranstaltung.',
  revoked: '{name} hat keinen Zugriff mehr auf diese Veranstaltung.',
  userIdLabel: 'Benutzer-ID des Zeitnehmers',
  userIdHint: 'Der Benutzer muss die Rolle Zeitnehmer haben.',
  notATimekeeper: 'Dieser Benutzer hat nicht die Rolle Zeitnehmer.',
};

export const en: Translation<typeof de> = {
  title: 'Timekeepers',
  intro:
    'Timekeepers may only record times for events they have access to. Organizers and administrators need no access.',
  caption: 'Timekeepers and their access to this event',
  grantsCaption: 'Timekeepers with access to this event',
  noTimekeepers:
    'There are no users with the timekeeper role yet. An administrator creates them under “Users”.',
  noGrants: 'No timekeeper has access to this event yet.',
  noDirectory:
    'Only administrators see the list of users. You can enter the user id of a timekeeper here, which an administrator gives you.',
  columns: {
    name: 'Name',
    email: 'Email',
    access: 'Access',
    userId: 'User id',
    grantedAt: 'Access granted on',
  },
  hasAccess: 'has access',
  noAccess: 'no access',
  grant: 'Grant access',
  grantNamed: 'Grant access to {name}',
  revoke: 'Revoke access',
  revokeNamed: 'Revoke access of {name}',
  granted: 'Access was granted.',
  grantedNamed: '{name} now has access to this event.',
  revoked: '{name} no longer has access to this event.',
  userIdLabel: 'User id of the timekeeper',
  userIdHint: 'The user must have the timekeeper role.',
  notATimekeeper: 'This user does not have the timekeeper role.',
};
