import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useApi, type PublicEventListItem } from '../../api';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Loading } from '../../components/Loading';
import { usePageTitle } from '../../hooks/usePageTitle';
import { describeError, useI18n } from '../../i18n';
import './events.css';

type Load =
  | { status: 'loading' }
  | { status: 'failed'; error: unknown }
  | { status: 'ready'; events: PublicEventListItem[] };

/**
 * The public directory of upcoming events with open registration (roadmap 3.3). No login; each
 * entry leads to the event page with registration, start list and results.
 */
export default function EventsPage() {
  const { t, format } = useI18n();
  const api = useApi();
  usePageTitle(t('events.title'));
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoad({ status: 'loading' });
    api.public
      .events(controller.signal)
      .then((events) => {
        setLoad({ status: 'ready', events });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setLoad({ status: 'failed', error });
      });
    return () => {
      controller.abort();
    };
  }, [api, attempt]);

  const retry = useCallback(() => {
    setAttempt((n) => n + 1);
  }, []);

  return (
    <div className="events stack">
      <h1>{t('events.title')}</h1>
      <p>{t('events.intro')}</p>
      {load.status === 'loading' ? <Loading label={t('events.loading')} /> : null}
      {load.status === 'failed' ? (
        <Alert variant="error" title={t('events.loadFailed')}>
          <p>{describeError(t, load.error)}</p>
          <Button variant="secondary" onClick={retry}>
            {t('common.retry')}
          </Button>
        </Alert>
      ) : null}
      {load.status === 'ready' ? (
        load.events.length === 0 ? (
          <EmptyState title={t('events.empty')} />
        ) : (
          <ul className="events-list">
            {load.events.map((event) => (
              <li key={event.id}>
                <Link className="events-card" to={`/events/${encodeURIComponent(event.id)}`}>
                  <span className="events-card__date">{format.isoDate(event.date)}</span>
                  <span className="events-card__title">{event.name}</span>
                  {event.location === '' ? null : (
                    <span className="events-card__text">{event.location}</span>
                  )}
                  <span className="events-card__text">
                    {t('events.registrationDeadline', {
                      date: format.dateTime(event.registrationDeadline),
                    })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  );
}
