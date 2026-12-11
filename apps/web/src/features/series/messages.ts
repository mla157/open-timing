import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Serienwertung',
  loading: 'Die Serienwertung wird geladen …',
  notFoundTitle: 'Keine öffentliche Wertung',
  notFound:
    'Für diese Serie ist noch keine öffentliche Wertung verfügbar. Sobald ein Ergebnis veröffentlicht ist, erscheint die Wertung hier.',
  loadFailed: 'Die Serienwertung konnte nicht geladen werden.',
  scoringSum: 'Gewertet werden alle Ränge. Weniger Punkte sind besser.',
  scoringBestOf_one: 'Gewertet wird der beste Rang.',
  scoringBestOf_other: 'Gewertet werden die besten {count} Ränge.',
  minimum_one: 'Mindestens {count} gewertetes Ergebnis für eine Platzierung.',
  minimum_other: 'Mindestens {count} gewertete Ergebnisse für eine Platzierung.',
  participants_one: 'Ein Teilnehmender',
  participants_other: '{count} Teilnehmende',
  events: 'Veranstaltungen',
  eventsHint: 'Nur veröffentlichte Veranstaltungen erscheinen in der Wertung.',
  ranking: 'Gesamtwertung',
  noGroup: 'Ohne Altersklasse',
  noParticipants: 'Noch keine Ergebnisse in den veröffentlichten Veranstaltungen.',
  rank: 'Platz',
  participant: 'Name',
  points: 'Punkte',
  scored: 'Gewertet',
  noRank: '–',
};

export const en: Translation<typeof de> = {
  title: 'Series standings',
  loading: 'Loading the series standings …',
  notFoundTitle: 'No public standings',
  notFound:
    'No public standings are available for this series yet. As soon as a result is published, the standings appear here.',
  loadFailed: 'The series standings could not be loaded.',
  scoringSum: 'All placings count. Fewer points are better.',
  scoringBestOf_one: 'The best placing counts.',
  scoringBestOf_other: 'The best {count} placings count.',
  minimum_one: 'At least {count} scored result for a placing.',
  minimum_other: 'At least {count} scored results for a placing.',
  participants_one: 'One participant',
  participants_other: '{count} participants',
  events: 'Events',
  eventsHint: 'Only published events appear in the standings.',
  ranking: 'Overall standings',
  noGroup: 'No age group',
  noParticipants: 'No results in the published events yet.',
  rank: 'Place',
  participant: 'Name',
  points: 'Points',
  scored: 'Scored',
  noRank: '–',
};

export const fr: Translation<typeof de> = {
  title: 'Classement de la série',
  loading: 'Chargement du classement de la série …',
  notFoundTitle: 'Aucun classement public',
  notFound:
    'Aucun classement public n’est encore disponible pour cette série. Dès qu’un résultat est publié, le classement apparaît ici.',
  loadFailed: 'Le classement de la série n’a pas pu être chargé.',
  scoringSum: 'Tous les classements comptent. Moins de points valent mieux.',
  scoringBestOf_one: 'Le meilleur classement compte.',
  scoringBestOf_other: 'Les {count} meilleurs classements comptent.',
  minimum_one: 'Au moins {count} résultat comptabilisé pour être classé.',
  minimum_other: 'Au moins {count} résultats comptabilisés pour être classé.',
  participants_one: 'Un participant',
  participants_other: '{count} participants',
  events: 'Événements',
  eventsHint: 'Seuls les événements publiés apparaissent dans le classement.',
  ranking: 'Classement général',
  noGroup: 'Sans catégorie d’âge',
  noParticipants: 'Aucun résultat dans les événements publiés pour le moment.',
  rank: 'Place',
  participant: 'Nom',
  points: 'Points',
  scored: 'Comptabilisés',
  noRank: '–',
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    series: typeof de;
  }
}
