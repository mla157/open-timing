import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import type { Role } from '../api/types';
import { Loading } from '../components/Loading';
import { usePageTitle } from '../hooks/usePageTitle';
import { useT } from '../i18n';
import { useAuth } from './AuthProvider';

function Forbidden() {
  const t = useT();
  usePageTitle(t('errors.forbiddenTitle'));
  return (
    <>
      <h1>{t('errors.forbiddenTitle')}</h1>
      <p>{t('errors.forbiddenText')}</p>
    </>
  );
}

export interface RequireRoleProps {
  /** The visitor needs one of these roles. Leave out to only require a login. */
  roles?: readonly Role[];
  /** The protected content. As a route element without children it renders the child routes. */
  children?: ReactNode;
}

/**
 * Guards routes. No session: redirect to `/login` (the page is kept for after the login).
 * Wrong role: a "no access" page. The server checks every call as well (HTTP 403); this keeps
 * the UI honest.
 */
export function RequireRole({ roles, children }: RequireRoleProps) {
  const auth = useAuth();
  const location = useLocation();
  if (auth.status === 'loading') return <Loading />;
  if (auth.user === null) {
    return (
      <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />
    );
  }
  if (roles !== undefined && !auth.hasAnyRole(roles)) return <Forbidden />;
  return children ?? <Outlet />;
}
