import { useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import type { RegistrationClosedReason } from '../../api';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { usePageTitle } from '../../hooks/usePageTitle';
import { usePublicEvent } from '../../hooks/use-public-event';
import { describeError, useI18n } from '../../i18n';
import { ClosedNotice } from './ClosedNotice';
import { Confirmation } from './Confirmation';
import { EventSummary } from './EventSummary';
import { RegistrationForm } from './RegistrationForm';
import { useRegistrationQueue, type RegistrationQueue } from './use-registration-queue';
import './registration.css';

/**
 * Public self-registration (Req 1, 12.3, 13.4): no login. Shows the event, then one of: the form,
 * the message that registration is closed (the form is not rendered then), or the confirmation.
 *
 * Without a connection the last loaded event page stays usable and registrations are saved on
 * the device until they can be sent (roadmap 6.4).
 */
export default function RegistrationPage() {
  const { eventId = '' } = useParams();
  // A new event id starts over with fresh state.
  return <RegistrationView key={eventId} eventId={eventId} />;
}

/** The state of the offline queue: waiting entries, delivered ones and refused ones. */
function QueueNotice({ queue }: { queue: RegistrationQueue }) {
  const { t } = useI18n();
  if (queue.queued === 0 && queue.sent === 0 && queue.failed === 0) return null;
  return (
    <Alert variant={queue.failed > 0 ? 'warning' : 'info'}>
      {queue.queued > 0 ? <p>{t('registration.offline.queued', { count: queue.queued })}</p> : null}
      {queue.sent > 0 ? <p>{t('registration.offline.sent', { count: queue.sent })}</p> : null}
      {queue.failed > 0 ? <p>{t('registration.offline.failed', { count: queue.failed })}</p> : null}
      {queue.queued > 0 ? (
        <Button
          variant="secondary"
          disabled={queue.sending || !queue.online}
          onClick={() => {
            void queue.flush();
          }}
        >
          {queue.sending ? t('registration.offline.sending') : t('registration.offline.sendNow')}
        </Button>
      ) : null}
    </Alert>
  );
}

function RegistrationView({ eventId }: { eventId: string }) {
  const { t } = useI18n();
  usePageTitle(t('registration.title'));
  const { load, reload, markNotFound } = usePublicEvent(eventId);
  const queue = useRegistrationQueue();
  /** Set when the server refuses a submission because registration closed in the meantime. */
  const [closedNow, setClosedNow] = useState<RegistrationClosedReason>();
  const [result, setResult] = useState<{ kind: 'registered' | 'queued'; firstName: string }>();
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
          ) : result !== undefined ? (
            <Confirmation
              eventName={event.name}
              firstName={result.firstName}
              queued={result.kind === 'queued'}
              onRegisterAnother={() => {
                setResult(undefined);
                setAgain(true);
              }}
            />
          ) : (
            <RegistrationForm
              event={event}
              focusOnMount={again}
              onRegistered={(firstName) => {
                setResult({ kind: 'registered', firstName });
              }}
              onQueued={(firstName) => {
                queue.refresh();
                setResult({ kind: 'queued', firstName });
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
      {queue.online ? null : <Alert variant="warning">{t('registration.offline.banner')}</Alert>}
      {load.status === 'ready' && load.fromCache === true ? (
        <Alert variant="info">{t('registration.offline.cached')}</Alert>
      ) : null}
      <QueueNotice queue={queue} />
      {body}
    </div>
  );
}
