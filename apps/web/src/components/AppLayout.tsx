import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { LanguageSwitcher, useI18n } from '../i18n';
import { ThemeSwitcher } from '../theme/ThemeSwitcher';
import { UpdatePrompt } from '../pwa/UpdatePrompt';
import { useApi } from '../api';
import type { AppMeta } from '../api/types';
import { useDemoStatus } from '../hooks/useDemoStatus';
import { Alert } from './Alert';
import { Button } from './Button';
import { DemoHint } from './DemoHint';
import { Loading } from './Loading';
import { Logo } from './Logo';
import { SkipLink } from './SkipLink';
import { VisuallyHidden } from './VisuallyHidden';
import './app-layout.css';

const MAIN_ID = 'main-content';

const REPO_URL = 'https://github.com/mla157/open-timing';
const SHA_PATTERN = /^[0-9a-f]{7,40}$/;

/** The instance metadata for the footer is the same on every page: fetch it once per session. */
let metaCache: AppMeta | undefined;
let metaRequest: Promise<AppMeta | undefined> | undefined;

function loadMeta(api: ReturnType<typeof useApi>): Promise<AppMeta | undefined> {
  metaRequest ??= api
    .meta()
    .then((meta) => {
      metaCache = meta;
      return meta;
    })
    .catch(() => {
      // Without the answer (offline, old server) the footer simply shows no version line.
      metaCache = undefined;
      return undefined;
    });
  return metaRequest;
}

function FooterMeta() {
  const { t } = useI18n();
  const api = useApi();
  const [meta, setMeta] = useState<AppMeta | undefined>(metaCache);

  useEffect(() => {
    if (metaCache !== undefined) {
      setMeta(metaCache);
      return undefined;
    }
    let active = true;
    void loadMeta(api).then((loaded) => {
      if (active && loaded !== undefined) setMeta(loaded);
    });
    return () => {
      active = false;
    };
  }, [api]);

  const revision =
    meta?.revision !== null && meta?.revision !== undefined && SHA_PATTERN.test(meta.revision)
      ? meta.revision
      : null;
  return (
    <p className="app-footer__meta">
      {meta === undefined ? null : (
        <>
          {t('layout.version', { version: meta.version })}
          {' · '}
        </>
      )}
      <Link to="/changelog">{t('layout.changelog')}</Link>
      {revision === null ? null : (
        <>
          {' · '}
          <a href={`${REPO_URL}/commit/${revision}`} target="_blank" rel="noreferrer">
            {revision.slice(0, 7)}
          </a>
        </>
      )}
      {' · '}
      <a href={REPO_URL} target="_blank" rel="noreferrer">
        {t('layout.sourceCode')}
      </a>
      {' · '}
      <Link to="/impressum">{t('layout.imprint')}</Link>
    </p>
  );
}

/** The initials for the avatar chip: the first letters of the first two words of the name. */
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return `${words[0]?.[0] ?? ''}${words[1]?.[0] ?? ''}`.toUpperCase();
  return name.trim().slice(0, 2).toUpperCase();
}

/**
 * The frame of every page: skip link, header with navigation, language switcher and login state,
 * the `main` landmark, footer. It also
 * - redirects to `/setup` while no administrator exists (Req 10.10),
 * - after a client-side navigation moves focus to `main` (unless the new page already focused
 *   something inside) and announces the page title, which a full page load would do by itself.
 */
export function AppLayout() {
  const { t } = useI18n();
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const mainRef = useRef<HTMLElement>(null);
  const firstRender = useRef(true);
  const [announcement, setAnnouncement] = useState('');
  // Demo accounts are shared by every visitor: signing out is pointless there, so it is hidden.
  const demoEnabled = useDemoStatus()?.enabled === true;

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    // The new page sets its title and may focus a control in the same tick; look afterwards.
    const timer = window.setTimeout(() => {
      const main = mainRef.current;
      const active = document.activeElement;
      if (
        main !== null &&
        (active === null || active === document.body || !main.contains(active))
      ) {
        main.focus({ preventScroll: true });
      }
      setAnnouncement(t('layout.navigated', { title: document.title }));
    }, 100);
    return () => {
      window.clearTimeout(timer);
    };
  }, [location.pathname, t]);

  if (auth.status === 'ready' && auth.setupRequired && location.pathname !== '/setup') {
    return <Navigate to="/setup" replace />;
  }

  const canManage = auth.hasAnyRole(['administrator', 'organizer']);

  return (
    <div className="app">
      <SkipLink targetId={MAIN_ID}>{t('layout.skipToContent')}</SkipLink>
      <header className="app-header">
        <div className="app-header__inner container">
          <Link to="/" className="app-header__brand">
            <span className="app-header__logo-badge">
              <Logo size={20} />
            </span>
            {t('app.name')}
          </Link>
          <nav className="app-header__nav" aria-label={t('layout.mainNavigation')}>
            <NavLink to="/" end>
              {t('layout.home')}
            </NavLink>
            {canManage ? <NavLink to="/admin">{t('layout.admin')}</NavLink> : null}
          </nav>
          <div className="app-header__tools">
            <LanguageSwitcher />
            <ThemeSwitcher />
            {auth.user === null && !auth.setupRequired ? (
              <NavLink to="/login" className="button button--secondary app-header__login">
                {t('layout.login')}
              </NavLink>
            ) : null}
            {auth.user === null ? null : (
              <div className="app-header__user">
                <NavLink to="/account" className="app-header__user-chip">
                  <span className="app-header__avatar" aria-hidden="true">
                    {initials(auth.user.displayName)}
                  </span>
                  <VisuallyHidden>{t('layout.account')}: </VisuallyHidden>
                  <span className="app-header__user-name-text">{auth.user.displayName}</span>
                </NavLink>
                {demoEnabled ? null : (
                  <Button
                    variant="secondary"
                    className="app-header__logout"
                    onClick={() => {
                      void auth.logout().then(() => navigate('/'));
                    }}
                  >
                    {t('layout.logout')}
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
      </header>
      <main id={MAIN_ID} ref={mainRef} tabIndex={-1} className="app-main container">
        <DemoHint />
        {auth.offline ? (
          <div className="app-main__notice">
            <Alert variant="warning">{t('layout.offline')}</Alert>
          </div>
        ) : null}
        <UpdatePrompt />
        {auth.status === 'loading' ? <Loading /> : <Outlet />}
      </main>
      <footer className="app-footer">
        <div className="container">
          {t('layout.footer')}
          <FooterMeta />
        </div>
      </footer>
      <VisuallyHidden role="status">{announcement}</VisuallyHidden>
    </div>
  );
}
