import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useApi } from '../../api';
import type { AccountSession } from '../../api/types';
import { useAuth } from '../../auth/AuthProvider';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { ErrorSummary, type ErrorSummaryItem } from '../../components/ErrorSummary';
import { TextField } from '../../components/TextField';
import { usePageTitle } from '../../hooks/usePageTitle';
import { useDemoStatus } from '../../hooks/useDemoStatus';
import { describeError, useI18n } from '../../i18n';
import './account.css';

const NAME_MAX_LENGTH = 100;
const PASSWORD_MIN_LENGTH = 10;
const PASSWORD_MAX_LENGTH = 256;

/**
 * `/account` (Req 10.7): the signed-in user changes their own display name and password, sees
 * their sessions and can sign out other devices or everywhere. A password change keeps the
 * current session and ends all others (the API enforces this). On a demo instance the password
 * change and the session controls are omitted — the accounts are shared (the API refuses both).
 */
export default function AccountPage() {
  const { t, format } = useI18n();
  const api = useApi();
  const auth = useAuth();
  const navigate = useNavigate();
  const prefix = useId();
  const id = (field: string) => `${prefix}-${field}`;
  usePageTitle(t('account.title'));
  // On a demo instance the accounts are shared by every visitor: changing the shared password or
  // ending sessions would lock out (or kick out) everyone else, so both are hidden there.
  const demoEnabled = useDemoStatus()?.enabled === true;

  const [name, setName] = useState(auth.user?.displayName ?? '');
  const [nameError, setNameError] = useState<string>();
  const [nameSaved, setNameSaved] = useState(false);
  const [nameBusy, setNameBusy] = useState(false);

  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [passwordErrors, setPasswordErrors] = useState<{
    current?: string;
    next?: string;
    confirm?: string;
  }>({});
  const [passwordServerError, setPasswordServerError] = useState<string>();
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [passwordAttempts, setPasswordAttempts] = useState(0);
  const [passwordBusy, setPasswordBusy] = useState(false);

  const [sessions, setSessions] = useState<AccountSession[] | null>(null);
  const [sessionError, setSessionError] = useState<string>();
  const [sessionNotice, setSessionNotice] = useState<string>();
  const [confirmLogout, setConfirmLogout] = useState(false);

  const loadSessions = useCallback(async () => {
    try {
      setSessions(await api.users.sessions());
      setSessionError(undefined);
    } catch (error) {
      setSessionError(describeError(t, error));
    }
  }, [api, t]);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const submitName = async (submitted: FormEvent) => {
    submitted.preventDefault();
    const trimmed = name.trim();
    setNameSaved(false);
    if (trimmed === '') {
      setNameError(t('account.profile.required'));
      return;
    }
    if (trimmed.length > NAME_MAX_LENGTH) {
      setNameError(t('account.profile.tooLong', { max: NAME_MAX_LENGTH }));
      return;
    }
    setNameError(undefined);
    setNameBusy(true);
    try {
      await api.users.updateMe({ displayName: trimmed });
      await auth.refresh();
      setNameSaved(true);
    } catch (error) {
      setNameError(describeError(t, error));
    } finally {
      setNameBusy(false);
    }
  };

  const submitPassword = async (submitted: FormEvent) => {
    submitted.preventDefault();
    setPasswordAttempts((n) => n + 1);
    setPasswordSaved(false);
    setPasswordServerError(undefined);
    const found: { current?: string; next?: string; confirm?: string } = {};
    if (current === '') found.current = t('account.password.required');
    if (next === '') found.next = t('account.password.required');
    else if (next.length < PASSWORD_MIN_LENGTH) {
      found.next = t('account.password.tooShort', { min: PASSWORD_MIN_LENGTH });
    }
    if (confirm === '') found.confirm = t('account.password.required');
    else if (confirm !== next) found.confirm = t('account.password.mismatch');
    setPasswordErrors(found);
    if (Object.keys(found).length > 0) return;

    setPasswordBusy(true);
    try {
      await api.users.updateMe({ currentPassword: current, newPassword: next });
      setCurrent('');
      setNext('');
      setConfirm('');
      setPasswordSaved(true);
    } catch (error) {
      setPasswordServerError(describeError(t, error));
    } finally {
      setPasswordBusy(false);
    }
  };

  const endOtherSessions = async () => {
    setSessionNotice(undefined);
    setSessionError(undefined);
    try {
      await api.users.logoutOthers();
      setSessionNotice(t('account.sessions.othersEnded'));
      await loadSessions();
    } catch (error) {
      setSessionError(describeError(t, error));
    }
  };

  const logoutEverywhere = async () => {
    setConfirmLogout(false);
    try {
      await api.users.logoutEverywhere();
    } catch {
      // The session may already be gone; the local sign-out below is what matters.
    }
    await auth.logout();
    void navigate('/login', { replace: true });
  };

  if (auth.user === null) return null;

  const passwordSummary: ErrorSummaryItem[] = [
    ...(passwordErrors.current === undefined
      ? []
      : [
          {
            targetId: id('current-password'),
            message: `${t('account.password.current')}: ${passwordErrors.current}`,
          },
        ]),
    ...(passwordErrors.next === undefined
      ? []
      : [
          {
            targetId: id('new-password'),
            message: `${t('account.password.new')}: ${passwordErrors.next}`,
          },
        ]),
    ...(passwordErrors.confirm === undefined
      ? []
      : [
          {
            targetId: id('confirm-password'),
            message: `${t('account.password.confirm')}: ${passwordErrors.confirm}`,
          },
        ]),
    ...(passwordServerError === undefined ? [] : [{ message: passwordServerError }]),
  ];

  return (
    <div className="account stack">
      <h1>{t('account.title')}</h1>
      <p>{t('account.intro')}</p>

      <section className="account__section stack" aria-labelledby="account-name-heading">
        <h2 id="account-name-heading">{t('account.profile.heading')}</h2>
        <form
          className="account__form stack"
          noValidate
          onSubmit={(submitted) => {
            void submitName(submitted);
          }}
        >
          {nameSaved ? <Alert variant="success">{t('account.profile.saved')}</Alert> : null}
          <TextField
            id={id('display-name')}
            label={t('account.profile.displayName')}
            autoComplete="name"
            maxLength={NAME_MAX_LENGTH}
            value={name}
            error={nameError}
            onChange={(changed) => {
              setName(changed.target.value);
            }}
          />
          <div>
            <Button type="submit" disabled={nameBusy}>
              {t('account.profile.submit')}
            </Button>
          </div>
        </form>
      </section>

      <section className="account__section stack" aria-labelledby="account-password-heading">
        <h2 id="account-password-heading">{t('account.password.heading')}</h2>
        {demoEnabled ? (
          <Alert variant="warning">{t('account.password.demoHint')}</Alert>
        ) : (
          <>
            <p>{t('account.password.intro')}</p>
            <form
              className="account__form stack"
              noValidate
              onSubmit={(submitted) => {
                void submitPassword(submitted);
              }}
            >
              <ErrorSummary errors={passwordSummary} focusKey={passwordAttempts} />
              {passwordSaved ? (
                <Alert variant="success">{t('account.password.saved')}</Alert>
              ) : null}
              <TextField
                id={id('current-password')}
                type="password"
                label={t('account.password.current')}
                autoComplete="current-password"
                required
                value={current}
                error={passwordErrors.current}
                onChange={(changed) => {
                  setCurrent(changed.target.value);
                }}
              />
              <TextField
                id={id('new-password')}
                type="password"
                label={t('account.password.new')}
                hint={t('account.password.hint', { min: PASSWORD_MIN_LENGTH })}
                autoComplete="new-password"
                required
                maxLength={PASSWORD_MAX_LENGTH}
                value={next}
                error={passwordErrors.next}
                onChange={(changed) => {
                  setNext(changed.target.value);
                }}
              />
              <TextField
                id={id('confirm-password')}
                type="password"
                label={t('account.password.confirm')}
                autoComplete="new-password"
                required
                maxLength={PASSWORD_MAX_LENGTH}
                value={confirm}
                error={passwordErrors.confirm}
                onChange={(changed) => {
                  setConfirm(changed.target.value);
                }}
              />
              <div>
                <Button type="submit" disabled={passwordBusy}>
                  {t('account.password.submit')}
                </Button>
              </div>
            </form>
          </>
        )}
      </section>

      <section className="account__section stack" aria-labelledby="account-sessions-heading">
        <h2 id="account-sessions-heading">{t('account.sessions.heading')}</h2>
        {demoEnabled ? (
          <Alert variant="warning">{t('account.sessions.demoHint')}</Alert>
        ) : (
          <>
            <p>{t('account.sessions.intro')}</p>
            {sessionError !== undefined ? <Alert variant="error">{sessionError}</Alert> : null}
            {sessionNotice !== undefined ? <Alert variant="success">{sessionNotice}</Alert> : null}
            {sessions === null ? (
              <p>{t('common.loading')}</p>
            ) : (
              <ul className="account__sessions">
                {sessions.map((session) => (
                  <li key={session.id} className="account__session">
                    <p className="account__session-meta">
                      {t('account.sessions.created', { date: format.dateTime(session.createdAt) })}
                    </p>
                    <p className="account__session-meta">
                      {t('account.sessions.lastSeen', {
                        date: format.dateTime(session.lastSeenAt),
                      })}
                    </p>
                    {session.current ? (
                      <p className="account__session-current">{t('account.sessions.current')}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            <div className="account__actions">
              <Button
                variant="secondary"
                disabled={sessions === null || sessions.length < 2}
                onClick={() => {
                  void endOtherSessions();
                }}
              >
                {t('account.sessions.logoutOthers')}
              </Button>
              <Button
                variant="danger-outline"
                onClick={() => {
                  setConfirmLogout(true);
                }}
              >
                {t('account.sessions.logoutEverywhere')}
              </Button>
            </div>
          </>
        )}
      </section>

      {demoEnabled ? null : (
        <ConfirmDialog
          open={confirmLogout}
          title={t('account.sessions.confirmTitle')}
          confirmLabel={t('account.sessions.logoutEverywhere')}
          danger
          onConfirm={() => {
            void logoutEverywhere();
          }}
          onCancel={() => {
            setConfirmLogout(false);
          }}
        >
          <p>{t('account.sessions.confirmText')}</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
