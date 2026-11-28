import { Link, useRouteError } from 'react-router';
import { usePageTitle } from '../hooks/usePageTitle';
import { useT } from '../i18n';
import { Button } from './Button';

/**
 * Shown when a page throws while rendering or its code cannot be loaded (for example a new
 * version was deployed, or the connection broke). It offers a reload and a way home.
 */
export function RouteError() {
  const t = useT();
  const error = useRouteError();
  usePageTitle(t('errors.pageTitle'));
  if (import.meta.env.DEV) console.error(error);
  return (
    <div className="container stack" role="alert">
      <h1>{t('errors.pageTitle')}</h1>
      <p>{t('errors.pageText')}</p>
      <p>
        <Button
          onClick={() => {
            window.location.reload();
          }}
        >
          {t('errors.reloadPage')}
        </Button>{' '}
        <Link to="/">{t('layout.home')}</Link>
      </p>
    </div>
  );
}
