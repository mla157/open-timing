import type { Translation } from '../../i18n/types';

export const de = {
  title: 'Änderungen',
  intro:
    'Was sich von Version zu Version geändert hat. Die Liste wird bei jedem Release automatisch ergänzt.',
};

export const en: Translation<typeof de> = {
  title: 'Changelog',
  intro:
    'What changed from version to version. The list is extended automatically with every release.',
};

declare module '../../i18n/types' {
  interface FeatureMessages {
    changelog: typeof de;
  }
}
