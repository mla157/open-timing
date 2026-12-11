import { Link, useLocation } from 'react-router';
import { useI18n } from '../i18n';
import { useDemoStatus } from '../hooks/useDemoStatus';
import type { DemoRole } from '../api';
import { Alert } from './Alert';
import './demo-hint.css';

/**
 * A hint on every page of a demo instance (roadmap 7.1) with the demo credentials, so visitors do
 * not have to find the demo page first. Hidden when demo mode is off and on the demo page itself,
 * which already lists the accounts with one-click sign-in. A failed request (offline, old server)
 * simply shows no hint.
 */
export function DemoHint() {
  const { t } = useI18n();
  const location = useLocation();
  const onDemoPage = location.pathname === '/demo';
  const status = useDemoStatus(!onDemoPage);

  if (onDemoPage || status === undefined || !status.enabled) return null;

  const roleLabel = (role: DemoRole): string =>
    role === 'administrator' ? t('enums.roles.administrator') : t('enums.roles.timekeeper');

  return (
    <div className="app-main__notice">
      <Alert variant="warning" title={t('layout.demoHintTitle')}>
        <p>{t('layout.demoHint')}</p>
        <ul className="demo-hint__accounts">
          {status.accounts.map((account) => (
            <li key={account.role}>
              {t('layout.demoHintAccount', {
                role: roleLabel(account.role),
                email: account.email,
                password: account.password,
              })}
            </li>
          ))}
        </ul>
        <p>
          <Link to="/demo">{t('layout.demoHintLink')}</Link>
        </p>
      </Alert>
    </div>
  );
}
