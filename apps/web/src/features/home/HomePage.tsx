import { LinkButton } from '../../components/Button';
import { useAuth } from '../../auth/AuthProvider';
import { usePageTitle } from '../../hooks/usePageTitle';
import { useT } from '../../i18n';

export default function HomePage() {
  const t = useT();
  const auth = useAuth();
  usePageTitle(t('home.title'));
  return (
    <div className="stack">
      <h1>{t('home.title')}</h1>
      <p>{t('home.intro')}</p>
      {auth.user === null ? (
        <LinkButton to="/login">{t('home.login')}</LinkButton>
      ) : auth.hasAnyRole(['administrator', 'organizer']) ? (
        <LinkButton to="/admin">{t('home.admin')}</LinkButton>
      ) : null}
    </div>
  );
}
