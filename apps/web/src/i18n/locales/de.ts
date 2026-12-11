import type { Messages } from '../types';

/** Name of the language in that language, shown in the language switcher. */
export const languageName = 'Deutsch';

/**
 * German is the source of truth and the fallback language: every key exists here first, and
 * `en.ts` (and any added language) must provide the same keys. Namespaces of features live in
 * `src/features/<name>/messages.ts`. Plural texts use the suffixes `_one` and `_other`.
 */
export const messages = {
  app: {
    name: 'open-timing',
    tagline: 'Open-Source-Zeitnahme für Sportveranstaltungen',
  },
  common: {
    loading: 'Wird geladen …',
    save: 'Speichern',
    cancel: 'Abbrechen',
    close: 'Schließen',
    delete: 'Löschen',
    edit: 'Bearbeiten',
    back: 'Zurück',
    confirm: 'Bestätigen',
    retry: 'Erneut versuchen',
    search: 'Suchen',
    download: 'Herunterladen',
    print: 'Drucken',
    yes: 'Ja',
    no: 'Nein',
    none: 'Keine',
    required: 'Pflichtfeld',
    requiredLegend: 'Pflichtfelder sind mit * markiert.',
    comingSoon: 'Diese Ansicht ist noch in Arbeit.',
    error: 'Fehler',
  },
  language: {
    label: 'Sprache',
  },
  theme: {
    label: 'Darstellung',
    system: 'System',
    light: 'Hell',
    dark: 'Dunkel',
  },
  layout: {
    skipToContent: 'Zum Inhalt springen',
    mainNavigation: 'Hauptnavigation',
    home: 'Start',
    login: 'Anmelden',
    logout: 'Abmelden',
    admin: 'Verwaltung',
    account: 'Konto',
    signedInAs: 'Angemeldet als {name}',
    offline: 'Keine Verbindung zum Server. Die zuletzt geladene Version wird verwendet.',
    demoHintTitle: 'Demo-Instanz',
    demoHint:
      'Alle Daten sind Beispieldaten, die von allen Besuchern geteilt werden. Geben Sie keine echten Daten ein und melden Sie sich zum Ausprobieren mit einem Demo-Konto an:',
    demoHintAccount: '{role}: {email} (Passwort: {password})',
    demoHintLink: 'Zur Demo-Seite mit Ein-Klick-Anmeldung und Zurücksetzen',
    footer: 'open-timing ist freie Software.',
    version: 'Version {version}',
    changelog: 'Änderungen',
    sourceCode: 'Quellcode auf GitHub',
    imprint: 'Impressum',
    navigated: 'Seite geöffnet: {title}',
  },
  pwa: {
    updateAvailable: 'Eine neue Version von open-timing ist verfügbar.',
    reload: 'Jetzt aktualisieren',
    offlineReady: 'open-timing ist jetzt auch ohne Netzverbindung nutzbar.',
    dismiss: 'Hinweis ausblenden',
  },
  errors: {
    generic: 'Es ist ein Fehler aufgetreten. Bitte versuchen Sie es erneut.',
    network: 'Der Server ist nicht erreichbar. Bitte prüfen Sie die Netzwerkverbindung.',
    unexpectedResponse: 'Der Server hat eine unerwartete Antwort gesendet.',
    pageTitle: 'Etwas ist schiefgelaufen',
    pageText:
      'Die Seite konnte nicht angezeigt werden. Laden Sie sie neu oder kehren Sie zur Startseite zurück.',
    reloadPage: 'Seite neu laden',
    forbiddenTitle: 'Kein Zugriff',
    forbiddenText: 'Ihr Konto hat keine Berechtigung für diese Seite.',
    /** Texts for the error codes of the API (`ApiError.code`). */
    api: {
      validation_error: 'Bitte prüfen Sie Ihre Eingaben.',
      unauthorized: 'Bitte melden Sie sich an.',
      forbidden: 'Sie haben keine Berechtigung für diese Aktion.',
      not_found: 'Der Eintrag wurde nicht gefunden.',
      invalid_credentials: 'E-Mail-Adresse oder Passwort ist falsch.',
      invalid_current_password: 'Das aktuelle Passwort ist falsch.',
      password_change_incomplete: 'Bitte geben Sie das aktuelle und das neue Passwort ein.',
      too_many_attempts: 'Zu viele Versuche. Bitte warten Sie einige Minuten.',
      too_many_requests: 'Zu viele Anfragen. Bitte warten Sie einige Minuten.',
      invalid_access_password: 'Das Passwort ist falsch.',
      access_password_required: 'Für diese Ergebnisse ist ein Passwort erforderlich.',
      registration_closed: 'Die Anmeldung für diese Veranstaltung ist geschlossen.',
      duplicate_registration:
        'Für diese Person (Vorname, Nachname, Geburtsdatum) gibt es bereits eine Anmeldung.',
      transponder_in_use: 'Dieser Transponder-Code ist bereits vergeben.',
      start_number_in_use: 'Diese Startnummer ist bereits vergeben.',
      email_taken: 'Für diese E-Mail-Adresse gibt es bereits ein Konto.',
      last_administrator: 'Es muss mindestens ein aktiver Administrator bleiben.',
      setup_already_completed: 'Der erste Administrator wurde bereits angelegt.',
      invalid_or_expired_token: 'Der Link ist ungültig oder abgelaufen.',
      age_group_overlap: 'Die Altersklasse überschneidet sich mit einer anderen Altersklasse.',
      confirmation_required: 'Bitte bestätigen Sie die Aktion.',
      not_published: 'Die Ergebnisse sind noch nicht veröffentlicht.',
      certificates_disabled: 'Urkunden sind für diese Veranstaltung nicht verfügbar.',
      certificate_not_available: 'Für diesen Eintrag ist keine Urkunde verfügbar.',
      no_ranked_results: 'Es gibt noch keine gewerteten Ergebnisse.',
      invalid_csv: 'Die CSV-Datei ist ungültig.',
      invalid_event_json: 'Die Veranstaltungsdatei ist ungültig.',
      invalid_image: 'Das Bild ist ungültig. Erlaubt sind PNG und JPEG.',
      image_too_large: 'Das Bild ist zu groß (höchstens 2 MiB).',
      start_interval_required: 'Legen Sie ein Startintervall fest.',
      first_start_time_required: 'Geben Sie die erste Startzeit an.',
    },
  },
  enums: {
    roles: {
      administrator: 'Administrator',
      organizer: 'Veranstalter',
      timekeeper: 'Zeitnehmer',
    },
    genders: {
      male: 'männlich',
      female: 'weiblich',
    },
    genderFilters: {
      male: 'männlich',
      female: 'weiblich',
      any: 'alle',
    },
    timeResolutions: {
      seconds: 'Sekunden',
      tenths: 'Zehntelsekunden',
      hundredths: 'Hundertstelsekunden',
      milliseconds: 'Millisekunden',
    },
    ageBases: {
      event_date: 'Alter am Veranstaltungstag',
      event_year: 'Alter im Veranstaltungsjahr',
    },
    eventTypes: {
      individual_time_trial: 'Einzelzeitfahren',
    },
    assignmentStatuses: {
      assigned: 'zugeordnet',
      unassigned: 'nicht zugeordnet',
    },
    participationStatuses: {
      ok: 'am Start',
      DNS: 'DNS (nicht gestartet)',
      DNF: 'DNF (nicht im Ziel)',
      DSQ: 'DSQ (disqualifiziert)',
    },
    resultStatuses: {
      ok: 'gewertet',
      incomplete: 'unvollständig',
      DNS: 'DNS (nicht gestartet)',
      DNF: 'DNF (nicht im Ziel)',
      DSQ: 'DSQ (disqualifiziert)',
    },
    recordTypes: {
      start: 'Start',
      finish: 'Ziel',
    },
  },
  components: {
    alert: {
      info: 'Hinweis',
      success: 'Erfolg',
      warning: 'Warnung',
      error: 'Fehler',
    },
    errorSummary: {
      title: 'Bitte korrigieren Sie die folgenden Eingaben',
    },
    table: {
      sortBy: '{column}: Sortierung ändern',
      sortedAscending: 'Sortiert nach {column}, aufsteigend',
      sortedDescending: 'Sortiert nach {column}, absteigend',
      empty: 'Keine Einträge vorhanden.',
    },
    dialog: {
      close: 'Dialog schließen',
    },
    copy: {
      label: 'Link kopieren',
      copied: 'Kopiert',
      failed: 'Der Link konnte nicht kopiert werden.',
    },
  },
} satisfies Messages;
