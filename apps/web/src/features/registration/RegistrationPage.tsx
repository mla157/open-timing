import { useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import type { RegistrationClosedReason } from '../../api';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { usePageTitle } from '../../hooks/usePageTitle';
import { describeError, useI18n } from '../../i18n';
import { ClosedNotice } from './ClosedNotice';
import { Confirmation } from './Confirmation';
import { EventSummary } from './EventSummary';
import { RegistrationForm } from './RegistrationForm';
import { useRegistrationEvent } from './use-registration-event';
import './registration.css';

/**
 * Public self-registration (Req 1, 12.3, 13.4): no login. Shows the event, then one of: the form,
 * the message that registration is closed (the form is not rendered then), or the confirmation.
 */
export default function RegistrationPage() {
  const { eventId = '' } = useParams();
  // A new event id starts over with fresh state.
  return <RegistrationView key={eventId} eventId={eventId} />;
}

function RegistrationView({ eventId }: { eventId: string }) {
  const { t } = useI18n();
  usePageTitle(t('registration.title'));
  const { load, reload, markNotFound } = useRegistrationEvent(eventId);
  /** Set when the server refuses a submission because registration closed in the meantime. */
  const [closedNow, setClosedNow] = useState<RegistrationClosedReason>();
  const [confirmed, setConfirmed] = useState<{ firstName: string }>();
  const [again, setAgain] = useState(false);

  let body: ReactNode;
  switch (load.status) {
    case 'loading':
      body = <Loading label={t('registration.loading')} />;
      break;
    case 'not-found':
      body = (
        <Alert variant="warning" title={t('registration.notFound.title')}>
          <p>{t('registration.notFound.text')}</p>
        </Alert>
      );
      break;
    case 'failed':
      body = (
        <Alert variant="error" title={t('registration.loadFailed.title')}>
          <p>{describeError(t, load.error)}</p>
          <Button variant="secondary" onClick={reload}>
            {t('common.retry')}
          </Button>
        </Alert>
      );
      break;
    case 'ready': {
      const { event } = load;
      const reason =
        closedNow ??
        (event.registration.open ? undefined : (event.registration.reason ?? 'closed'));
      body = (
        <>
          <EventSummary event={event} />
          {reason !== undefined ? (
            <ClosedNotice event={event} reason={reason} />
          ) : confirmed !== undefined ? (
            <Confirmation
              eventName={event.name}
              firstName={confirmed.firstName}
              onRegisterAnother={() => {
                setConfirmed(undefined);
                setAgain(true);
              }}
            />
          ) : (
            <RegistrationForm
              event={event}
              focusOnMount={again}
              onRegistered={(firstName) => {
                setConfirmed({ firstName });
              }}
              onClosed={setClosedNow}
              onNotFound={markNotFound}
            />
          )}
        </>
      );
      break;
    }
  }

  return (
    <div className="registration stack">
      <h1>{t('registration.title')}</h1>
      {body}
    </div>
  );
}
