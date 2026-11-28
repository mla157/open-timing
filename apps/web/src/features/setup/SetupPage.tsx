import { useId, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useApi } from '../../api';
import { useAuth } from '../../auth/AuthProvider';
import { Alert } from '../../components/Alert';
import { Button, LinkButton } from '../../components/Button';
import { ErrorSummary, type ErrorSummaryItem } from '../../components/ErrorSummary';
import { TextField } from '../../components/TextField';
import { usePageTitle } from '../../hooks/usePageTitle';
import { describeError, useI18n } from '../../i18n';
import './setup.css';

/** The server's limits for a password (apps/api/src/auth/passwords.ts). */
const PASSWORD_MIN_LENGTH = 10;
const PASSWORD_MAX_LENGTH = 256;
const NAME_MAX_LENGTH = 100;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Field = 'displayName' | 'email' | 'password' | 'passwordConfirm';

/**
 * `/setup` (Req 10.10): guides the operator through creating the first administrator while the
 * database has no user. The app sends every page here until that is done. The server creates the
 * account and logs it in, so the backend opens right after.
 */
export default function SetupPage() {
  const { t } = useI18n();
  const api = useApi();
  const auth = useAuth();
  const navigate = useNavigate();
  const prefix = useId();
  const idOf = (field: Field) => `${prefix}-${field}`;
  const [values, setValues] = useState<Record<Field, string>>({
    displayName: '',
    email: '',
    password: '',
    passwordConfirm: '',
  });
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [serverError, setServerError] = useState<string>();
  const [attempts, setAttempts] = useState(0);
  const [busy, setBusy] = useState(false);
  usePageTitle(t('setup.title'));

  const labels: Record<Field, string> = {
    displayName: t('setup.displayName'),
    email: t('setup.email'),
    password: t('setup.password'),
    passwordConfirm: t('setup.passwordConfirm'),
  };

  const validate = (): Partial<Record<Field, string>> => {
    const found: Partial<Record<Field, string>> = {};
    const name = values.displayName.trim();
    if (name === '') found.displayName = t('setup.required');
    else if (name.length > NAME_MAX_LENGTH) {
      found.displayName = t('setup.nameTooLong', { max: NAME_MAX_LENGTH });
    }
    if (values.email.trim() === '') found.email = t('setup.required');
    else if (!EMAIL.test(values.email.trim())) found.email = t('setup.emailInvalid');
    if (values.password === '') found.password = t('setup.required');
    else if (values.password.length < PASSWORD_MIN_LENGTH) {
      found.password = t('setup.passwordTooShort', { min: PASSWORD_MIN_LENGTH });
    } else if (values.password.length > PASSWORD_MAX_LENGTH) {
      found.password = t('setup.passwordTooLong', { max: PASSWORD_MAX_LENGTH });
    }
    if (values.passwordConfirm === '') found.passwordConfirm = t('setup.required');
    else if (values.passwordConfirm !== values.password) {
      found.passwordConfirm = t('setup.passwordMismatch');
    }
    return found;
  };

  const submit = async (submitted: FormEvent) => {
    submitted.preventDefault();
    setAttempts((n) => n + 1);
    setServerError(undefined);
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setBusy(true);
    try {
      await api.setup.createAdmin({
        email: values.email.trim(),
        displayName: values.displayName.trim(),
        password: values.password,
      });
      // The server logged the new administrator in; the app learns about it and the missing
      // setup is gone, so the layout stops redirecting here.
      await auth.refresh();
      void navigate('/admin', { replace: true });
    } catch (error) {
      setServerError(describeError(t, error));
      setValues((current) => ({ ...current, password: '', passwordConfirm: '' }));
    } finally {
      setBusy(false);
    }
  };

  // Not needed (any more): somebody has set the system up already.
  if (auth.status === 'ready' && !auth.setupRequired) {
    return (
      <div className="stack">
        <h1>{t('setup.title')}</h1>
        <Alert variant="info">{t('setup.done')}</Alert>
        {auth.user === null ? (
          <LinkButton to="/login">{t('setup.toLogin')}</LinkButton>
        ) : auth.hasAnyRole(['administrator', 'organizer']) ? (
          <LinkButton to="/admin">{t('setup.toAdmin')}</LinkButton>
        ) : null}
      </div>
    );
  }

  const summary: ErrorSummaryItem[] = [
    ...(Object.keys(labels) as Field[]).flatMap((field) => {
      const message = errors[field];
      return message === undefined
        ? []
        : [{ targetId: idOf(field), message: `${labels[field]}: ${message}` }];
    }),
    ...(serverError === undefined ? [] : [{ message: serverError }]),
  ];

  const field = (name: Field) => ({
    id: idOf(name),
    value: values[name],
    error: errors[name],
    onChange: (changed: { target: { value: string } }) => {
      setValues((current) => ({ ...current, [name]: changed.target.value }));
    },
  });

  return (
    <div className="setup stack">
      <h1>{t('setup.title')}</h1>
      <p>{t('setup.intro')}</p>
      <p>{t('common.requiredLegend')}</p>
      <form
        className="setup__form stack"
        noValidate
        onSubmit={(submitted) => {
          void submit(submitted);
        }}
      >
        <ErrorSummary errors={summary} focusKey={attempts} />
        <TextField
          label={labels.displayName}
          required
          autoComplete="name"
          {...field('displayName')}
        />
        <TextField
          label={labels.email}
          type="email"
          required
          autoComplete="username"
          {...field('email')}
        />
        <TextField
          label={labels.password}
          type="password"
          required
          autoComplete="new-password"
          hint={t('setup.passwordHint', { min: PASSWORD_MIN_LENGTH })}
          {...field('password')}
        />
        <TextField
          label={labels.passwordConfirm}
          type="password"
          required
          autoComplete="new-password"
          {...field('passwordConfirm')}
        />
        <div>
          <Button type="submit" disabled={busy}>
            {t('setup.submit')}
          </Button>
        </div>
      </form>
    </div>
  );
}
