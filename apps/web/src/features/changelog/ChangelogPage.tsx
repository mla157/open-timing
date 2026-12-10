import changelogSource from '../../../../../CHANGELOG.md?raw';
import { usePageTitle } from '../../hooks/usePageTitle';
import { useT } from '../../i18n';
import { ChangelogMarkdown } from './markdown';
import './changelog.css';

export default function ChangelogPage() {
  const t = useT();
  usePageTitle(t('changelog.title'));
  return (
    <div className="changelog stack">
      <h1>{t('changelog.title')}</h1>
      <p className="changelog__intro">{t('changelog.intro')}</p>
      <ChangelogMarkdown source={changelogSource} />
    </div>
  );
}
