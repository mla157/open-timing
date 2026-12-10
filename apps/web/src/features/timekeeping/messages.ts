import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Zeitnahme',
  backHome: 'Zurück zur Startseite',
  loading: 'Zeitnahme wird geladen …',
  loadFailed: 'Die Zeitnahme konnte nicht geladen werden.',
  forbidden: {
    title: 'Kein Zugriff auf diese Veranstaltung',
    text: 'Ihr Konto hat keine Freigabe für die Zeitnahme dieser Veranstaltung. Bitten Sie den Veranstalter, Ihnen den Zugriff zu geben.',
  },
  notFound: {
    title: 'Veranstaltung nicht gefunden',
    text: 'Diese Veranstaltung gibt es nicht. Bitte prüfen Sie den Link.',
    home: 'Zur Startseite',
  },
  sync: {
    stationPromptTitle: 'Name dieser Station',
    stationNameLabel: 'Stationsname',
    stationNameHint:
      'Zum Beispiel „Start“ oder „Ziel 1“. Der Name bleibt auf diesem Gerät gespeichert und wird mit jeder Zeit gesendet.',
    stationNameSubmit: 'Speichern',
    stationNameEmpty: 'Bitte geben Sie einen Stationsnamen ein.',
    stationNameTooLong: 'Der Stationsname darf höchstens {max} Zeichen lang sein.',
    stationNameSaveFailed: 'Der Stationsname konnte nicht gespeichert werden.',
    station: 'Station: {name}',
    stationRename: 'Station umbenennen',
    stationRenameCancel: 'Abbrechen',
  },
  clock: {
    now: 'Uhrzeit (mit Abgleich)',
    countdown: 'Nächster Start in',
    nextStart: 'Startnummer {number}, {name}, um {time}',
    noNextStart: 'Kein weiterer Start geplant.',
  },
  record: {
    heading: 'Zeit erfassen',
    typeLegend: 'Art der Zeit für Enter und {key}',
    typeStart: 'Start',
    typeFinish: 'Ziel',
    startButton: 'Start erfassen',
    finishButton: 'Ziel erfassen',
    buttonsHint:
      'Die Schaltflächen erfassen sofort mit der angezeigten Art, unabhängig von der Auswahl.',
    inputStartNumber: 'Startnummer',
    inputTransponder: 'Transponder-Code',
    hintStartNumber:
      'Ziffern eingeben, dann Enter oder {key} drücken. Ohne Nummer wird die Zeit nicht zugeordnet gespeichert.',
    hintTransponder:
      'Der Leser sendet den Code mit Enter am Ende. Mit {key} wird eine Zeit ohne Code erfasst.',
  },
  check: {
    found: '{name} (Startnummer {number})',
    countStart_one: 'Bisher {count} Startzeit gespeichert.',
    countStart_other: 'Bisher {count} Startzeiten gespeichert.',
    countFinish_one: 'Bisher {count} Zielzeit gespeichert.',
    countFinish_other: 'Bisher {count} Zielzeiten gespeichert.',
    maxReached:
      'Höchstzahl erreicht: Pro Startnummer sind höchstens {max} vorgesehen. Die Zeit wird trotzdem gespeichert und zur Prüfung markiert.',
    unknownNumber: 'Startnummer {number} ist keiner Anmeldung zugeordnet.',
    invalidNumber: '„{text}“ ist keine gültige Startnummer.',
    transponderKnown: '{name} (Startnummer {number}) gehört zum Code {code}.',
    transponderUnknown: 'Der Transponder-Code {code} ist keiner Anmeldung zugeordnet.',
  },
  last: {
    heading: 'Zuletzt erfasst',
    none: 'Noch keine Zeit auf diesem Gerät erfasst.',
    unassigned: 'nicht zugeordnet',
    saved: 'Die Zeit ist auf dem Gerät gespeichert.',
    undo: 'Letzte Zeit rückgängig machen',
    undone: 'Die letzte Zeit wurde rückgängig gemacht.',
    saveFailed:
      'Die Zeit konnte nicht auf dem Gerät gespeichert werden. Bitte erfassen Sie sie erneut.',
    warnUnknownNumber:
      'Startnummer {number} ist keiner Anmeldung zugeordnet. Die Zeit bleibt unzugeordnet, bis sie einer Startnummer zugeordnet wird.',
    warnInvalidNumber:
      '„{text}“ ist keine gültige Startnummer. Die Zeit wurde nicht zugeordnet gespeichert.',
    warnMax:
      'Startnummer {number} hatte schon {count} gespeicherte Zeiten (Höchstzahl {max}). Die Zeit wurde gespeichert und zur Prüfung markiert.',
    warnUnknownTransponder:
      'Der Transponder-Code {code} ist keiner Anmeldung zugeordnet. Die Zeit wurde nicht zugeordnet gespeichert.',
  },
  records: {
    heading: 'Zeiten',
    empty: 'Noch keine Zeiten.',
    shown: 'Die neuesten {shown} von {total} Zeiten, neueste zuerst.',
    loadFailed: 'Die Liste der Zeiten konnte nicht geladen werden.',
    liveLost:
      'Die Live-Verbindung ist unterbrochen. Zeiten anderer Stationen erscheinen nach dem Wiederverbinden.',
    startNumber: 'Startnummer {number}',
    unassigned: 'Nicht zugeordnet',
    badgePending: 'Wartet auf Upload',
    badgeUncorrected: 'Unkorrigiert',
    badgeFlagged: 'Zur Prüfung markiert',
    flaggedReason:
      'Ungewöhnliche Eingabe oder nachträglich geänderte Zeit. Bitte prüfen und ggf. korrigieren.',
    flaggedReasonCount:
      'Die {ordinal}. Zeit für diese Startnummer, erlaubt sind höchstens {max}. Bitte prüfen.',
    badgeTransponder: 'Transponder',
    assign: 'Zuordnen',
    assignNamed: 'Zeit von {time} zuordnen',
    suggestion: 'Vorschlag: Startnummer {number}, {name} (geplanter Start {time}).',
    suggestionConfirm: 'Übernehmen',
    suggestionNamed: 'Vorschlag für die Zeit von {time} übernehmen',
    announceNew: 'Neue Zeit: {type}, {who}, {time}',
    announceAssigned: 'Zeit zugeordnet: {who}, {time}',
    correct: 'Korrigieren',
    correctNamed: 'Zeit {time} korrigieren',
    announceCorrected: 'Zeit korrigiert: {time}',
  },
  assign: {
    title: 'Zeit zuordnen',
    intro: '{type} um {time} einer Startnummer zuordnen.',
    numberLabel: 'Startnummer',
    submit: 'Zuordnen',
    invalid: 'Bitte geben Sie eine gültige Startnummer ein.',
    unknownNumber: 'Diese Startnummer ist keiner Anmeldung zugeordnet.',
  },
  correct: {
    title: 'Zeit korrigieren',
    intro: 'Gespeicherte {type} um {time}. Die Korrektur wird protokolliert.',
    type: 'Art',
    time: 'Zeit',
    timeHint: 'Stunden:Minuten:Sekunden, zum Beispiel 10:32:05.120',
    flagged: 'Zur Prüfung markieren',
    flaggedHint: 'Für eine ungewöhnliche Zeit oder eine unklare Zuordnung.',
    submit: 'Korrektur speichern',
    invalidTime: 'Geben Sie die Zeit als HH:MM:SS.mmm ein, zum Beispiel 10:32:05.120.',
  },
  status: {
    heading: 'Verbindung und Uhr',
    online: 'Online',
    offline: 'Offline',
    offlineWarning:
      'Keine Verbindung zum Server. Zeiten werden auf dem Gerät gespeichert und später in der Reihenfolge der Erfassung hochgeladen.',
    queued_one: '{count} Zeit wartet auf den Upload',
    queued_other: '{count} Zeiten warten auf den Upload',
    allUploaded: 'Alle Zeiten sind hochgeladen.',
    lastUpload: 'Letzter Upload: {time}',
    clockOffset: 'Uhrabweichung {offset} ms (±{uncertainty} ms)',
    clockUnknown: 'Uhr nicht abgeglichen',
    clockNotSynchronized:
      'Die Geräteuhr ist nicht mit dem Server abgeglichen. Neue Zeiten werden als „unkorrigiert“ gespeichert.',
    clockOffsetExceeds:
      'Die Abweichung der Geräteuhr von {offset} ms überschreitet die Schwelle von {threshold} ms.',
    clockUncertaintyExceeds:
      'Die Unsicherheit des Uhrenabgleichs von {uncertainty} ms überschreitet die Schwelle von {threshold} ms.',
    clockFailed:
      'Der letzte Uhrenabgleich ist fehlgeschlagen. Die zuletzt gemessene Abweichung wird weiter verwendet.',
    uploadErrorTitle: 'Upload-Fehler',
    uploadNetwork: 'Der Server ist nicht erreichbar. Die Zeiten bleiben auf dem Gerät.',
    uploadServer:
      'Der Server meldet einen Fehler (Status {status}). Die Zeiten bleiben auf dem Gerät.',
    uploadStorage: 'Der Gerätespeicher meldet einen Fehler. Die Zeiten bleiben auf dem Gerät.',
    uploadUnauthorized:
      'Die Sitzung ist abgelaufen. Melden Sie sich erneut an. Die Zeiten bleiben auf dem Gerät.',
    uploadForbidden:
      'Ihr Konto darf für diese Veranstaltung keine Zeiten senden. Die Zeiten bleiben auf dem Gerät.',
    uploadRejected:
      'Der Server hat eine Zeit abgelehnt (Kennung {id}). Die Zeiten bleiben auf dem Gerät.',
    retryAt: 'Nächster Versuch um {time}.',
    resume: 'Upload fortsetzen',
    flush: 'Jetzt hochladen',
    notPersistent:
      'Dieses Gerät kann Zeiten nicht dauerhaft speichern. Schließen Sie die Seite nicht, solange Zeiten auf den Upload warten.',
  },
  settings: {
    heading: 'Einstellungen',
    outdoor: 'Outdoor-Modus',
    outdoorHint: 'Große Schrift und hoher Kontrast für helles Sonnenlicht.',
    beep: 'Signalton bei jeder erfassten Zeit',
    warningSound: 'Warnton bei unbekannter Startnummer',
    haptic: 'Vibration bei jeder erfassten Zeit',
    hapticUnsupported: 'Dieses Gerät kann nicht vibrieren.',
    test: 'Testen',
    testNamed: '{what} testen',
    countdown: 'Countdown bis zum nächsten Start anzeigen',
    keepStartNumber: 'Startnummer nach dem Erfassen beibehalten',
    keepStartNumberHint:
      'Praktisch, wenn Start und Ziel derselben Person direkt nacheinander erfasst werden.',
    transponder: 'Transponder-Modus',
    transponderHint:
      'Das Eingabefeld nimmt die Zeichenfolge eines Transponder-Lesers statt einer Startnummer an.',
    recordingKey: 'Aufnahmetaste: {key}',
    recordingKeyChange: 'Aufnahmetaste ändern',
    recordingKeyListening: 'Drücken Sie jetzt die gewünschte Taste. Esc bricht ab.',
    recordingKeyInvalid:
      'Diese Taste kann nicht verwendet werden. Wählen Sie eine benannte Taste wie F5, F9 oder Bild ab.',
    recordingKeySaved: 'Die Aufnahmetaste ist jetzt {key}.',
    recordingKeyReset: 'Auf {key} zurücksetzen',
    reloadStartList: 'Startliste aktualisieren',
    startListReloaded_one: 'Startliste aktualisiert: {count} Startnummer.',
    startListReloaded_other: 'Startliste aktualisiert: {count} Startnummern.',
    startListFailed: 'Die Startliste konnte nicht aktualisiert werden.',
    storageUnavailable:
      'Einstellungen können auf diesem Gerät nicht gespeichert werden und gelten nur bis zum Schließen der Seite.',
  },
};

export const en: Translation<typeof de> = {
  title: 'Timekeeping',
  backHome: 'Back to home',
  loading: 'Loading timekeeping …',
  loadFailed: 'Timekeeping could not be loaded.',
  forbidden: {
    title: 'No access to this event',
    text: 'Your account has no grant for timekeeping in this event. Ask the organizer to give you access.',
  },
  notFound: {
    title: 'Event not found',
    text: 'This event does not exist. Please check the link.',
    home: 'Go to the home page',
  },
  sync: {
    stationPromptTitle: 'Name of this station',
    stationNameLabel: 'Station name',
    stationNameHint:
      'For example “Start” or “Finish 1”. The name stays on this device and is sent with every time.',
    stationNameSubmit: 'Save',
    stationNameEmpty: 'Please enter a station name.',
    stationNameTooLong: 'The station name must have at most {max} characters.',
    stationNameSaveFailed: 'The station name could not be saved.',
    station: 'Station: {name}',
    stationRename: 'Rename station',
    stationRenameCancel: 'Cancel',
  },
  clock: {
    now: 'Time of day (synchronized)',
    countdown: 'Next start in',
    nextStart: 'Start number {number}, {name}, at {time}',
    noNextStart: 'No further start scheduled.',
  },
  record: {
    heading: 'Record a time',
    typeLegend: 'Type of time for Enter and {key}',
    typeStart: 'Start',
    typeFinish: 'Finish',
    startButton: 'Record start',
    finishButton: 'Record finish',
    buttonsHint: 'The buttons record at once with the type shown, whatever is selected above.',
    inputStartNumber: 'Start number',
    inputTransponder: 'Transponder code',
    hintStartNumber:
      'Type digits, then press Enter or {key}. Without a number the time is saved unassigned.',
    hintTransponder:
      'The reader sends the code followed by Enter. {key} records a time without a code.',
  },
  check: {
    found: '{name} (start number {number})',
    countStart_one: '{count} start time stored so far.',
    countStart_other: '{count} start times stored so far.',
    countFinish_one: '{count} finish time stored so far.',
    countFinish_other: '{count} finish times stored so far.',
    maxReached:
      'Maximum reached: at most {max} per start number are expected. The time is still stored and flagged for review.',
    unknownNumber: 'Start number {number} is not assigned to any registration.',
    invalidNumber: '“{text}” is not a valid start number.',
    transponderKnown: '{name} (start number {number}) holds the code {code}.',
    transponderUnknown: 'The transponder code {code} is not assigned to any registration.',
  },
  last: {
    heading: 'Last recorded',
    none: 'No time recorded on this device yet.',
    unassigned: 'unassigned',
    saved: 'The time is stored on the device.',
    undo: 'Undo the last time',
    undone: 'The last time was undone.',
    saveFailed: 'The time could not be stored on the device. Please record it again.',
    warnUnknownNumber:
      'Start number {number} is not assigned to any registration. The time stays unassigned until it is assigned to a start number.',
    warnInvalidNumber: '“{text}” is not a valid start number. The time was saved unassigned.',
    warnMax:
      'Start number {number} already had {count} stored times (maximum {max}). The time was stored and flagged for review.',
    warnUnknownTransponder:
      'The transponder code {code} is not assigned to any registration. The time was saved unassigned.',
  },
  records: {
    heading: 'Times',
    empty: 'No times yet.',
    shown: 'The newest {shown} of {total} times, newest first.',
    loadFailed: 'The list of times could not be loaded.',
    liveLost:
      'The live connection is interrupted. Times of other stations appear after it reconnects.',
    startNumber: 'Start number {number}',
    unassigned: 'Unassigned',
    badgePending: 'Waiting for upload',
    badgeUncorrected: 'Uncorrected',
    badgeFlagged: 'Flagged for review',
    flaggedReason:
      'Unusual entry or a time that was changed afterwards. Please check and correct it if needed.',
    flaggedReasonCount:
      'Time {ordinal} for this start number, at most {max} allowed. Please check.',
    badgeTransponder: 'Transponder',
    assign: 'Assign',
    assignNamed: 'Assign the time of {time}',
    suggestion: 'Suggestion: start number {number}, {name} (scheduled start {time}).',
    suggestionConfirm: 'Apply',
    suggestionNamed: 'Apply the suggestion for the time of {time}',
    announceNew: 'New time: {type}, {who}, {time}',
    announceAssigned: 'Time assigned: {who}, {time}',
    correct: 'Correct',
    correctNamed: 'Correct time {time}',
    announceCorrected: 'Time corrected: {time}',
  },
  assign: {
    title: 'Assign time',
    intro: 'Assign the {type} at {time} to a start number.',
    numberLabel: 'Start number',
    submit: 'Assign',
    invalid: 'Please enter a valid start number.',
    unknownNumber: 'This start number is not assigned to any registration.',
  },
  correct: {
    title: 'Correct time',
    intro: 'Stored {type} at {time}. The correction is recorded in the audit log.',
    type: 'Type',
    time: 'Time',
    timeHint: 'Hours:minutes:seconds, for example 10:32:05.120',
    flagged: 'Flag for review',
    flaggedHint: 'For an unusual time or an unclear assignment.',
    submit: 'Save correction',
    invalidTime: 'Enter the time as HH:MM:SS.mmm, for example 10:32:05.120.',
  },
  status: {
    heading: 'Connection and clock',
    online: 'Online',
    offline: 'Offline',
    offlineWarning:
      'No connection to the server. Times are stored on the device and uploaded later in the order they were recorded.',
    queued_one: '{count} time is waiting for upload',
    queued_other: '{count} times are waiting for upload',
    allUploaded: 'All times are uploaded.',
    lastUpload: 'Last upload: {time}',
    clockOffset: 'Clock offset {offset} ms (±{uncertainty} ms)',
    clockUnknown: 'Clock not synchronized',
    clockNotSynchronized:
      'The device clock is not synchronized with the server. New times are stored as “uncorrected”.',
    clockOffsetExceeds:
      'The device clock offset of {offset} ms exceeds the threshold of {threshold} ms.',
    clockUncertaintyExceeds:
      'The uncertainty of the clock synchronization of {uncertainty} ms exceeds the threshold of {threshold} ms.',
    clockFailed:
      'The last clock synchronization failed. The most recent measured offset is still in use.',
    uploadErrorTitle: 'Upload error',
    uploadNetwork: 'The server cannot be reached. The times stay on the device.',
    uploadServer: 'The server reports an error (status {status}). The times stay on the device.',
    uploadStorage: 'The device storage reports an error. The times stay on the device.',
    uploadUnauthorized: 'The session has ended. Sign in again. The times stay on the device.',
    uploadForbidden:
      'Your account may not send times for this event. The times stay on the device.',
    uploadRejected: 'The server rejected a time (identifier {id}). The times stay on the device.',
    retryAt: 'Next attempt at {time}.',
    resume: 'Resume upload',
    flush: 'Upload now',
    notPersistent:
      'This device cannot store times permanently. Do not close the page while times are waiting for upload.',
  },
  settings: {
    heading: 'Settings',
    outdoor: 'Outdoor mode',
    outdoorHint: 'Large type and high contrast for bright sunlight.',
    beep: 'Beep for every recorded time',
    warningSound: 'Warning sound for an unknown start number',
    haptic: 'Vibration for every recorded time',
    hapticUnsupported: 'This device cannot vibrate.',
    test: 'Test',
    testNamed: 'Test {what}',
    countdown: 'Show countdown to the next start',
    keepStartNumber: 'Keep the start number after recording',
    keepStartNumberHint:
      'Useful when the start and finish of the same person are recorded one after the other.',
    transponder: 'Transponder mode',
    transponderHint:
      'The input takes the character sequence of a transponder reader, not a start number.',
    recordingKey: 'Recording key: {key}',
    recordingKeyChange: 'Change recording key',
    recordingKeyListening: 'Press the key you want to use now. Esc cancels.',
    recordingKeyInvalid: 'This key cannot be used. Choose a named key such as F5, F9 or Page Down.',
    recordingKeySaved: 'The recording key is now {key}.',
    recordingKeyReset: 'Reset to {key}',
    reloadStartList: 'Refresh start list',
    startListReloaded_one: 'Start list refreshed: {count} start number.',
    startListReloaded_other: 'Start list refreshed: {count} start numbers.',
    startListFailed: 'The start list could not be refreshed.',
    storageUnavailable:
      'Settings cannot be stored on this device and only last until the page is closed.',
  },
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    timekeeping: typeof de;
  }
}
