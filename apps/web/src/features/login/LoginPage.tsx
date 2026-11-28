import { useId, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { useAuth } from '../../auth/AuthProvider';
import { postLoginPath } from '../../auth/redirect';
import { Button } from '../../components/Button';
import { ErrorSummary, type ErrorSummaryItem } from '../../components/ErrorSummary';
import { TextField } from '../../components/TextField';
import { usePageTitle } from '../../hooks/usePageTitle';
import { describeError, useI18n } from '../../i18n';
import './login.css';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * `/login` (Req 10.2-10.5): email and password. A wrong email or password gets the same message
 * as an unknown account, so the page reveals nothing about which accounts exist (Req 10.4). After
 * the login the visitor returns to the page they wanted, or to the backend.
 */
export default function LoginPage() {
  const { t } = useI18n();
  const auth = useAuth();
  const location = useLocation();
  const prefix = useId();
  const emailId = `${prefix}-email`;
  const passwordId = `${prefix}-password`;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const [serverError, setServerError] = useState<string>();
  const [attempts, setAttempts] = useState(0);
  const [busy, setBusy] = useState(false);
  usePageTitle(t('login.title'));

  // Signed in (also: opened while signed in): continue to the wanted page.
  if (auth.user !== null) {
    const fallback = auth.hasAnyRole(['administrator', 'organizer']) ? '/admin' : '/';
    return <Navigate to={postLoginPath(location.state, fallback)} replace />;
  }

  const submit = async (submitted: FormEvent) => {
    submitted.preventDefault();
    setAttempts((n) => n + 1);
    setServerError(undefined);
    const found: { email?: string; password?: string } = {};
    if (email.trim() === '') found.email = t('login.required');
    else if (!EMAIL.test(email.trim())) found.email = t('login.emailInvalid');
    if (password === '') found.password = t('login.required');
    setFieldErrors(found);
    if (found.email !== undefined || found.password !== undefined) return;

    setBusy(true);
    try {
      await auth.login(email.trim(), password);
      // The page now renders the redirect above.
    } catch (error) {
      setServerError(describeError(t, error));
      setPassword('');
    } finally {
      setBusy(false);
    }
  };

  const summary: ErrorSummaryItem[] = [
    ...(fieldErrors.email === undefined
      ? []
      : [{ targetId: emailId, message: `${t('login.email')}: ${fieldErrors.email}` }]),
    ...(fieldErrors.password === undefined
      ? []
      : [{ targetId: passwordId, message: `${t('login.password')}: ${fieldErrors.password}` }]),
    ...(serverError === undefined ? [] : [{ message: serverError }]),
  ];

  return (
    <div className="login stack">
      <h1>{t('login.title')}</h1>
      <p>{t('login.intro')}</p>
      <form
        className="login__form stack"
        noValidate
        onSubmit={(submitted) => {
          void submit(submitted);
        }}
      >
        <ErrorSummary errors={summary} focusKey={attempts} />
        <TextField
          id={emailId}
          type="email"
          label={t('login.email')}
          required
          autoComplete="username"
          value={email}
          error={fieldErrors.email}
          onChange={(changed) => {
            setEmail(changed.target.value);
          }}
        />
        <TextField
          id={passwordId}
          type="password"
          label={t('login.password')}
          required
          autoComplete="current-password"
          value={password}
          error={fieldErrors.password}
          onChange={(changed) => {
            setPassword(changed.target.value);
          }}
        />
        <div className="login__actions">
          <Button type="submit" disabled={busy}>
            {t('login.submit')}
          </Button>
          <Link to="/reset-password">{t('login.forgot')}</Link>
        </div>
      </form>
    </div>
  );
}
