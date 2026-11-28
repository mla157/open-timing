import { useId, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { isApiError, useApi } from '../../api';
import { Alert } from '../../components/Alert';
import { Button, LinkButton } from '../../components/Button';
import { ErrorSummary, type ErrorSummaryItem } from '../../components/ErrorSummary';
import { TextField } from '../../components/TextField';
import { usePageTitle } from '../../hooks/usePageTitle';
import { describeError, useI18n } from '../../i18n';
import './reset-password.css';

/** The server's limits for a password (apps/api/src/auth/passwords.ts). */
const PASSWORD_MIN_LENGTH = 10;
const PASSWORD_MAX_LENGTH = 256;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * `/reset-password` (Req 10.9). Without a token it asks for the email address and requests the
 * link; the answer is the same whether or not the account exists (Req 10.4). With the token of the
 * emailed link (`?token=…`) it sets the new password. A link works once and for 60 minutes.
 */
export default function ResetPasswordPage() {
  const { t } = useI18n();
  const [params] = useSearchParams();
  usePageTitle(t('resetPassword.title'));
  const token = params.get('token');
  return (
    <div className="reset-password stack">
      <h1>{t('resetPassword.title')}</h1>
      {token === null || token === '' ? <RequestForm /> : <ConfirmForm token={token} />}
    </div>
  );
}

function RequestForm() {
  const { t } = useI18n();
  const api = useApi();
  const emailId = useId();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string>();
  const [serverError, setServerError] = useState<string>();
  const [sent, setSent] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [busy, setBusy] = useState(false);

  const submit = async (submitted: FormEvent) => {
    submitted.preventDefault();
    setAttempts((n) => n + 1);
    setServerError(undefined);
    const problem =
      email.trim() === ''
        ? t('resetPassword.required')
        : EMAIL.test(email.trim())
          ? undefined
          : t('resetPassword.emailInvalid');
    setError(problem);
    if (problem !== undefined) return;
    setBusy(true);
    try {
      await api.auth.requestPasswordReset(email.trim());
      setSent(true);
    } catch (failure) {
      setServerError(describeError(t, failure));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <div className="stack">
        <Alert variant="success">{t('resetPassword.sent')}</Alert>
        <p>
          <Link to="/login">{t('resetPassword.back')}</Link>
        </p>
      </div>
    );
  }

  const summary: ErrorSummaryItem[] = [
    ...(error === undefined
      ? []
      : [{ targetId: emailId, message: `${t('resetPassword.email')}: ${error}` }]),
    ...(serverError === undefined ? [] : [{ message: serverError }]),
  ];

  return (
    <>
      <p>{t('resetPassword.requestIntro')}</p>
      <form
        className="reset-password__form stack"
        noValidate
        onSubmit={(submitted) => {
          void submit(submitted);
        }}
      >
        <ErrorSummary errors={summary} focusKey={attempts} />
        <TextField
          id={emailId}
          type="email"
          label={t('resetPassword.email')}
          required
          autoComplete="username"
          value={email}
          error={error}
          onChange={(changed) => {
            setEmail(changed.target.value);
          }}
        />
        <div>
          <Button type="submit" disabled={busy}>
            {t('resetPassword.send')}
          </Button>
        </div>
      </form>
    </>
  );
}

function ConfirmForm({ token }: { token: string }) {
  const { t } = useI18n();
  const api = useApi();
  const prefix = useId();
  const passwordId = `${prefix}-password`;
  const confirmId = `${prefix}-confirm`;
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<{ password?: string; confirm?: string }>({});
  const [serverError, setServerError] = useState<{ message: string; expired: boolean }>();
  const [done, setDone] = useState(false);
  const [attempts, setAttempts] = useState(0);
  const [busy, setBusy] = useState(false);

  const submit = async (submitted: FormEvent) => {
    submitted.preventDefault();
    setAttempts((n) => n + 1);
    setServerError(undefined);
    const found: { password?: string; confirm?: string } = {};
    if (password === '') found.password = t('resetPassword.required');
    else if (password.length < PASSWORD_MIN_LENGTH) {
      found.password = t('resetPassword.passwordTooShort', { min: PASSWORD_MIN_LENGTH });
    } else if (password.length > PASSWORD_MAX_LENGTH) {
      found.password = t('resetPassword.passwordTooLong', { max: PASSWORD_MAX_LENGTH });
    }
    if (confirm === '') found.confirm = t('resetPassword.required');
    else if (confirm !== password) found.confirm = t('resetPassword.passwordMismatch');
    setErrors(found);
    if (found.password !== undefined || found.confirm !== undefined) return;

    setBusy(true);
    try {
      await api.auth.confirmPasswordReset({ token, password });
      setDone(true);
    } catch (failure) {
      setServerError({
        message: describeError(t, failure),
        expired: isApiError(failure) && failure.code === 'invalid_or_expired_token',
      });
      setPassword('');
      setConfirm('');
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="stack">
        <Alert variant="success">{t('resetPassword.done')}</Alert>
        <LinkButton to="/login">{t('resetPassword.toLogin')}</LinkButton>
      </div>
    );
  }

  const summary: ErrorSummaryItem[] = [
    ...(errors.password === undefined
      ? []
      : [{ targetId: passwordId, message: `${t('resetPassword.password')}: ${errors.password}` }]),
    ...(errors.confirm === undefined
      ? []
      : [
          {
            targetId: confirmId,
            message: `${t('resetPassword.passwordConfirm')}: ${errors.confirm}`,
          },
        ]),
    ...(serverError === undefined ? [] : [{ message: serverError.message }]),
  ];

  return (
    <>
      <p>{t('resetPassword.confirmIntro')}</p>
      <form
        className="reset-password__form stack"
        noValidate
        onSubmit={(submitted) => {
          void submit(submitted);
        }}
      >
        <ErrorSummary errors={summary} focusKey={attempts} />
        {serverError?.expired === true ? (
          <p>
            <Link to="/reset-password">{t('resetPassword.requestNew')}</Link>
          </p>
        ) : null}
        <TextField
          id={passwordId}
          type="password"
          label={t('resetPassword.password')}
          required
          autoComplete="new-password"
          hint={t('resetPassword.passwordHint', { min: PASSWORD_MIN_LENGTH })}
          value={password}
          error={errors.password}
          onChange={(changed) => {
            setPassword(changed.target.value);
          }}
        />
        <TextField
          id={confirmId}
          type="password"
          label={t('resetPassword.passwordConfirm')}
          required
          autoComplete="new-password"
          value={confirm}
          error={errors.confirm}
          onChange={(changed) => {
            setConfirm(changed.target.value);
          }}
        />
        <div>
          <Button type="submit" disabled={busy}>
            {t('resetPassword.submit')}
          </Button>
        </div>
      </form>
    </>
  );
}
