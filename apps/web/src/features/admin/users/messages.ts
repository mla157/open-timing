import type { Translation } from '../../../i18n/types';

export const de = {
  title: 'Benutzer',
  intro:
    'Hier legen Administratoren Konten an und vergeben Rollen. Ein deaktiviertes Konto kann sich nicht mehr anmelden.',
  caption: 'Benutzer',
  empty: 'Es gibt noch keine Benutzer.',
  add: 'Benutzer anlegen',
  columns: {
    name: 'Name',
    email: 'E-Mail',
    roles: 'Rollen',
    status: 'Status',
  },
  active: 'aktiv',
  inactive: 'deaktiviert',
  lockedUntil: 'gesperrt bis {time}',
  editNamed: 'Benutzer {name} bearbeiten',
  deactivateNamed: 'Benutzer {name} deaktivieren',
  reactivateNamed: 'Benutzer {name} aktivieren',
  deactivate: 'Deaktivieren',
  reactivate: 'Aktivieren',
  deactivateTitle: '{name} deaktivieren?',
  deactivateBody:
    'Alle Sitzungen des Benutzers werden beendet, und weitere Anmeldungen werden abgelehnt.',
  deactivateSelf: 'Das ist Ihr eigenes Konto: Sie werden danach abgemeldet.',
  saved: 'Der Benutzer {name} wurde gespeichert.',
  deactivated: 'Der Benutzer {name} wurde deaktiviert.',
  reactivated: 'Der Benutzer {name} ist wieder aktiv.',
  form: {
    createTitle: 'Benutzer anlegen',
    editTitle: 'Benutzer bearbeiten',
    email: 'E-Mail-Adresse',
    displayName: 'Anzeigename',
    roles: 'Rollen',
    rolesRequired: 'Bitte wählen Sie mindestens eine Rolle.',
    password: 'Passwort',
    passwordNew: 'Neues Passwort',
    passwordHintCreate:
      'Leer lassen: Der Benutzer erhält eine E-Mail mit einem Link, über den er sein Passwort selbst festlegt. Sonst mindestens {min} Zeichen.',
    passwordHintEdit:
      'Leer lassen, um das Passwort zu behalten. Ein neues Passwort (mindestens {min} Zeichen) beendet alle Sitzungen des Benutzers.',
  },
};

export const en: Translation<typeof de> = {
  title: 'Users',
  intro:
    'Administrators create accounts and assign roles here. A deactivated account can no longer log in.',
  caption: 'Users',
  empty: 'There are no users yet.',
  add: 'Create user',
  columns: {
    name: 'Name',
    email: 'Email',
    roles: 'Roles',
    status: 'Status',
  },
  active: 'active',
  inactive: 'deactivated',
  lockedUntil: 'locked until {time}',
  editNamed: 'Edit user {name}',
  deactivateNamed: 'Deactivate user {name}',
  reactivateNamed: 'Activate user {name}',
  deactivate: 'Deactivate',
  reactivate: 'Activate',
  deactivateTitle: 'Deactivate {name}?',
  deactivateBody: 'All sessions of the user end, and further logins are rejected.',
  deactivateSelf: 'This is your own account: you will be logged out afterwards.',
  saved: 'The user {name} was saved.',
  deactivated: 'The user {name} was deactivated.',
  reactivated: 'The user {name} is active again.',
  form: {
    createTitle: 'Create user',
    editTitle: 'Edit user',
    email: 'Email address',
    displayName: 'Display name',
    roles: 'Roles',
    rolesRequired: 'Please choose at least one role.',
    password: 'Password',
    passwordNew: 'New password',
    passwordHintCreate:
      'Leave empty: the user receives an email with a link to set their own password. Otherwise at least {min} characters.',
    passwordHintEdit:
      'Leave empty to keep the password. A new password (at least {min} characters) ends all sessions of the user.',
  },
};
