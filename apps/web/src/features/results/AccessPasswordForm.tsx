import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { isApiError, useApi } from '../../api';
import { Alert, Button, ErrorSummary, TextField } from '../../components';
import { describeError, useI18n } from '../../i18n';

export interface AccessPasswordFormProps {
  eventId: string;
  /** The server accepted the password and set the access cookie: load the results now. */
  onGranted: () => void;
  /** Explanation above the field. Defaults to the results introduction. */
  intro?: string;
}

/**
 * The prompt of a password-protected event (Req 8.1, 8.2). The password goes to the server in the
 * body of a POST, never in the address (Req 8.3). A wrong password gets the one generic answer of
 * the server; 429 means the address is blocked for a while (Req 8.4) and says for how long.
 */
export function AccessPasswordForm({ eventId, onGranted, intro }: AccessPasswordFormProps) {
  const { t } = useI18n();
  const api = useApi();
  const fieldId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const pendingRef = useRef(false);
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [fieldError, setFieldError] = useState<string>();
  const [blockMessage, setBlockMessage] = useState<string>();
  const [attempts, setAttempts] = useState(0);

  // The prompt is the only thing to do on the page, so it takes the focus. Its heading and
  // introduction are read as the description of the field.
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  /** The wait the server asks for in `Retry-After` (Req 8.4), in the unit that reads best. */
  const lockedMessage = (seconds: number | undefined): string => {
    if (seconds === undefined) return t('errors.api.too_many_attempts');
    return seconds < 60
      ? t('results.lockedSeconds', { count: Math.ceil(seconds) })
      : t('results.lockedMinutes', { count: Math.ceil(seconds / 60) });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pendingRef.current) return;
    setAttempts((count) => count + 1);
    setBlockMessage(undefined);
    if (password === '') {
      setFieldError(t('results.passwordMissing'));
      return;
    }
    setFieldError(undefined);
    pendingRef.current = true;
    setPending(true);
    try {
      await api.public.enterAccessPassword(eventId, password);
      setPassword('');
      onGranted();
    } catch (error) {
      if (isApiError(error) && error.status === 429) {
        setBlockMessage(lockedMessage(error.retryAfterSeconds));
      } else if (isApiError(error) && error.code === 'invalid_access_password') {
        // Generic on purpose: it never says how close the guess was (Req 8.3).
        setFieldError(describeError(t, error));
        inputRef.current?.select();
      } else {
        setBlockMessage(describeError(t, error));
      }
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  };

  return (
    <section className="results-password stack" aria-labelledby={`${fieldId}-title`}>
      <h2 id={`${fieldId}-title`}>{t('results.passwordTitle')}</h2>
      {blockMessage === undefined ? null : <Alert variant="error">{blockMessage}</Alert>}
      <ErrorSummary
        errors={fieldError === undefined ? [] : [{ targetId: fieldId, message: fieldError }]}
        focusKey={attempts}
      />
      {/* method="post": if the page is submitted before the script runs, the password still
          does not end up in the address. */}
      <form method="post" onSubmit={(event) => void submit(event)}>
        <TextField
          ref={inputRef}
          id={fieldId}
          type="password"
          name="password"
          label={t('results.passwordLabel')}
          hint={intro ?? t('results.passwordIntro')}
          error={fieldError}
          autoComplete="off"
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
          }}
        />
        <Button type="submit" aria-disabled={pending || undefined}>
          {pending ? t('results.passwordChecking') : t('results.passwordSubmit')}
        </Button>
      </form>
    </section>
  );
}
