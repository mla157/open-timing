import { useEffect, useRef } from 'react';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { useI18n } from '../../i18n';

export interface ConfirmationProps {
  eventName: string;
  /** The only personal data the page repeats (Req 12). */
  firstName: string;
  /** Saved on the device instead of sent (no connection, roadmap 6.4). */
  queued?: boolean;
  onRegisterAnother(): void;
}

/** Shown after the server accepted the registration (Req 1.2) or the device saved it. */
export function Confirmation({
  eventName,
  firstName,
  queued = false,
  onRegisterAnother,
}: ConfirmationProps) {
  const { t } = useI18n();
  const heading = useRef<HTMLHeadingElement>(null);

  // The form that had focus is gone. Keyboard and screen reader users continue at the result.
  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <div className="registration-success stack">
      <h2 ref={heading} tabIndex={-1}>
        {queued ? t('registration.offline.savedTitle') : t('registration.success.title')}
      </h2>
      <Alert variant={queued ? 'warning' : 'success'}>
        <p>
          {queued
            ? t('registration.offline.savedText', { name: firstName, event: eventName })
            : t('registration.success.text', { name: firstName, event: eventName })}
        </p>
      </Alert>
      <Button variant="secondary" onClick={onRegisterAnother}>
        {t('registration.success.another')}
      </Button>
    </div>
  );
}
