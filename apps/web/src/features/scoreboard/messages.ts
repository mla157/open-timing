import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Live-Ergebnisanzeige',
  titleWithEvent: 'Live: {name}',
  loading: 'Die Ergebnisanzeige wird geladen …',
  live: 'Live',
  connecting: 'Verbinde …',
  reconnecting: 'Verbindung unterbrochen – Aktualisierung läuft weiter',
  outdoor: 'Outdoor-Modus',
  fullscreen: 'Vollbild',
  exitFullscreen: 'Vollbild beenden',
  filterLabel: 'Altersklasse',
  filterAll: 'Alle Altersklassen',
  notPublishedTitle: 'Noch nicht veröffentlicht',
  notPublished:
    'Veröffentlichen Sie die Ergebnisse, damit die Ergebnisanzeige die aktuellen Platzierungen zeigt.',
  checkAgain: 'Erneut prüfen',
  loadFailed: 'Die Ergebnisanzeige konnte nicht geladen werden.',
  eventNotFound: 'Diese Veranstaltung wurde nicht gefunden. Bitte prüfen Sie den Link.',
  topHeading: 'Die ersten {count}',
  count_one: '{shown} von {total} Platzierung',
  count_other: '{shown} von {total} Platzierungen',
  more_one: 'und {count} weitere Platzierung',
  more_other: 'und {count} weitere Platzierungen',
  empty: 'Noch keine Platzierungen.',
  emptyHint:
    'Sobald Zielzeiten vorliegen und die Ergebnisse veröffentlicht sind, erscheinen sie hier.',
  caption: 'Live-Ergebnisliste {name}',
  captionInGroup: 'Live-Ergebnisliste {name}, Altersklasse {ageGroup}',
};

export const en: Translation<typeof de> = {
  title: 'Live scoreboard',
  titleWithEvent: 'Live: {name}',
  loading: 'Loading the scoreboard …',
  live: 'Live',
  connecting: 'Connecting …',
  reconnecting: 'Connection interrupted – updates continue',
  outdoor: 'Outdoor mode',
  fullscreen: 'Fullscreen',
  exitFullscreen: 'Exit fullscreen',
  filterLabel: 'Age group',
  filterAll: 'All age groups',
  notPublishedTitle: 'Not yet published',
  notPublished: 'Publish the results so the scoreboard can show the current rankings.',
  checkAgain: 'Check again',
  loadFailed: 'The scoreboard could not be loaded.',
  eventNotFound: 'This event was not found. Please check the link.',
  topHeading: 'The first {count}',
  count_one: '{shown} of {total} ranking',
  count_other: '{shown} of {total} rankings',
  more_one: 'and {count} more ranking',
  more_other: 'and {count} more rankings',
  empty: 'No rankings yet.',
  emptyHint:
    'As soon as finish times are available and the results are published, they appear here.',
  caption: 'Live results list {name}',
  captionInGroup: 'Live results list {name}, age group {ageGroup}',
};

export const fr: Translation<typeof de> = {
  title: 'Classement en direct',
  titleWithEvent: 'En direct : {name}',
  loading: 'Chargement du classement …',
  live: 'En direct',
  connecting: 'Connexion …',
  reconnecting: 'Connexion interrompue – les mises à jour continuent',
  outdoor: 'Mode extérieur',
  fullscreen: 'Plein écran',
  exitFullscreen: 'Quitter le plein écran',
  filterLabel: 'Catégorie d’âge',
  filterAll: 'Toutes les catégories d’âge',
  notPublishedTitle: 'Pas encore publié',
  notPublished: 'Publiez les résultats pour que le classement affiche les positions actuelles.',
  checkAgain: 'Vérifier à nouveau',
  loadFailed: 'Le classement n’a pas pu être chargé.',
  eventNotFound: 'Cet événement est introuvable. Veuillez vérifier le lien.',
  topHeading: 'Les {count} premiers',
  count_one: '{shown} classement sur {total}',
  count_other: '{shown} classements sur {total}',
  more_one: 'et {count} classement supplémentaire',
  more_other: 'et {count} classements supplémentaires',
  empty: 'Aucun classement pour le moment.',
  emptyHint:
    'Dès que des temps d’arrivée sont disponibles et que les résultats sont publiés, ils apparaissent ici.',
  caption: 'Classement en direct {name}',
  captionInGroup: 'Classement en direct {name}, catégorie {ageGroup}',
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    scoreboard: typeof de;
  }
}
