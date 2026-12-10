import type { Translation } from '../../i18n/types';
import { de as ageGroups, en as ageGroupsEn } from './age-groups/messages';
import { de as audit, en as auditEn } from './audit/messages';
import { de as events, en as eventsEn } from './events/messages';
import { de as common, en as commonEn } from './lib/messages';
import { de as ops, en as opsEn } from './ops/messages';
import { de as registrations, en as registrationsEn } from './registrations/messages';
import { de as records, en as recordsEn } from './records/messages';
import { de as certificates, en as certificatesEn } from './results/certificates-messages';
import { de as results, en as resultsEn } from './results/messages';
import { de as series, en as seriesEn } from './series/messages';
import { de as startList, en as startListEn } from './start-list/messages';
import { de as timekeepers, en as timekeepersEn } from './timekeepers/messages';
import { de as users, en as usersEn } from './users/messages';

/**
 * Texts of the organizer backend (namespace `admin`). Each area keeps its texts beside its
 * pages; this file puts them together under one namespace, because the translation registry
 * only reads `features/<name>/messages.ts`.
 */
export const de = {
  title: 'Verwaltung',
  ...common,
  events,
  ageGroups,
  registrations,
  records,
  startList,
  results,
  certificates,
  series,
  timekeepers,
  users,
  audit,
  ops,
};

export const en: Translation<typeof de> = {
  title: 'Administration',
  ...commonEn,
  events: eventsEn,
  ageGroups: ageGroupsEn,
  registrations: registrationsEn,
  records: recordsEn,
  startList: startListEn,
  results: resultsEn,
  certificates: certificatesEn,
  series: seriesEn,
  timekeepers: timekeepersEn,
  users: usersEn,
  audit: auditEn,
  ops: opsEn,
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    admin: typeof de;
  }
}
