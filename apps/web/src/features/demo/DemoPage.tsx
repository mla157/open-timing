import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useApi, type DemoRole, type DemoStatus } from '../../api';
import { useAuth } from '../../auth/AuthProvider';
import { Alert, Button, ConfirmDialog, Loading } from '../../components';
import { usePageTitle } from '../../hooks/usePageTitle';
import { describeError, useI18n } from '../../i18n';
import './demo.css';

/**
 * The demo sandbox (roadmap 7.1). On an instance started with `DEMO_MODE=true` it offers the demo
 * accounts, one-click sign-in and the reset; everywhere else it explains that demo mode is off.
 */
export default function DemoPage() {
  const { t } = useI18n();
  const api = useApi();
  const auth = useAuth();
  const navigate = useNavigate();
  const [status, setStatus] = useState<DemoStatus>();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [confirmReset, setConfirmReset] = useState(false);
  usePageTitle(t('demo.title'));

  useEffect(() => {
    const controller = new AbortController();
    api.demo.status(controller.signal).then(
      (answer) => {
        if (!controller.signal.aborted) setStatus(answer);
      },
      (reason: unknown) => {
        if (!controller.signal.aborted) setError(reason);
      },
    );
    return () => {
      controller.abort();
    };
  }, [api]);

  const roleLabel = (role: DemoRole): string =>
    role === 'administrator' ? t('enums.roles.administrator') : t('enums.roles.timekeeper');

  const signIn = async (role: DemoRole): Promise<void> => {
    if (busy !== undefined) return;
    setBusy(`sign-in-${role}`);
    setError(undefined);
    setNotice(undefined);
    try {
      await api.demo.signIn(role);
      await auth.refresh();
      navigate(
        role === 'administrator'
          ? '/admin'
          : `/events/${status?.enabled ? status.eventId : ''}/timekeeping`,
      );
    } catch (reason) {
      setError(reason);
    } finally {
      setBusy(undefined);
    }
  };

  const reset = async (): Promise<void> => {
    setConfirmReset(false);
    setBusy('reset');
    setError(undefined);
    setNotice(undefined);
    try {
      await api.demo.reset();
      await auth.refresh();
      setNotice(t('demo.resetDone'));
    } catch (reason) {
      setError(reason);
    } finally {
      setBusy(undefined);
    }
  };

  let body;
  if (status === undefined) {
    body = error === undefined ? <Loading /> : null;
  } else if (!status.enabled) {
    body = (
      <Alert title={t('demo.disabledTitle')}>
        <p>{t('demo.disabled')}</p>
        <p>{t('demo.disabledHint')}</p>
      </Alert>
    );
  } else {
    body = (
      <>
        <p>{t('demo.intro')}</p>
        <section className="stack" aria-labelledby="demo-accounts">
          <h2 id="demo-accounts">{t('demo.accounts')}</h2>
          <ul className="demo-accounts">
            {status.accounts.map((account) => (
              <li key={account.role} className="demo-account">
                <div className="demo-account__who">
                  <strong>{roleLabel(account.role)}</strong>
                  <span>{account.email}</span>
                  <span>{t('demo.password', { password: account.password })}</span>
                </div>
                <Button
                  onClick={() => void signIn(account.role)}
                  aria-disabled={busy !== undefined || undefined}
                >
                  {t('demo.signInAs', { role: roleLabel(account.role) })}
                </Button>
              </li>
            ))}
          </ul>
        </section>
        <p>
          <Link to={`/events/${encodeURIComponent(status.eventId)}`}>{t('demo.openEvent')}</Link>
        </p>
        <section className="stack" aria-labelledby="demo-reset">
          <h2 id="demo-reset">{t('demo.resetHeading')}</h2>
          <p>{t('demo.resetText')}</p>
          <Button
            variant="danger"
            onClick={() => {
              setConfirmReset(true);
            }}
            aria-disabled={busy !== undefined || undefined}
          >
            {t('demo.reset')}
          </Button>
        </section>
        <ConfirmDialog
          open={confirmReset}
          title={t('demo.resetHeading')}
          confirmLabel={t('demo.reset')}
          danger
          onConfirm={() => void reset()}
          onCancel={() => {
            setConfirmReset(false);
          }}
        >
          <p>{t('demo.resetConfirm')}</p>
        </ConfirmDialog>
      </>
    );
  }

  return (
    <div className="demo stack">
      <h1>{t('demo.title')}</h1>
      {notice === undefined ? null : <Alert variant="success">{notice}</Alert>}
      {error === undefined ? null : <Alert variant="error">{describeError(t, error)}</Alert>}
      {body}
    </div>
  );
}
