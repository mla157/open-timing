import { useEffect, useRef } from 'react';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { useI18n } from '../../i18n';

export interface ConfirmationProps {
  eventName: string;
  /** The only personal data the page repeats (Req 12). */
  firstName: string;
  onRegisterAnother(): void;
}

/** Shown after the server accepted the registration (Req 1.2). */
export function Confirmation({ eventName, firstName, onRegisterAnother }: ConfirmationProps) {
  const { t } = useI18n();
  const heading = useRef<HTMLHeadingElement>(null);

  // The form that had focus is gone. Keyboard and screen reader users continue at the result.
  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <div className="registration-success stack">
      <h2 ref={heading} tabIndex={-1}>
        {t('registration.success.title')}
      </h2>
      <Alert variant="success">
        <p>{t('registration.success.text', { name: firstName, event: eventName })}</p>
      </Alert>
      <Button variant="secondary" onClick={onRegisterAnother}>
        {t('registration.success.another')}
      </Button>
    </div>
  );
}
