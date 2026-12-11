import { Link, useParams } from 'react-router';
import { useApi } from '../../api';
import { Alert, Button, Loading } from '../../components';
import { usePageTitle } from '../../hooks/usePageTitle';
import { usePublicEvent } from '../../hooks/use-public-event';
import { describeError, useI18n } from '../../i18n';
import './event.css';

/**
 * The public page of one event: its facts and the way to everything else - registration,
 * start list and results. The linked pages explain by themselves whether there is something
 * to see yet (registration closed, no start list, results not published).
 */
export default function EventPage() {
  const { eventId = '' } = useParams();
  const { t, format } = useI18n();
  const api = useApi();
  const { load, reload } = usePublicEvent(eventId);
  usePageTitle(load.status === 'ready' ? load.event.name : t('event.title'));

  return (
    <div className="event stack">
      <h1>{load.status === 'ready' ? load.event.name : t('event.title')}</h1>

      {load.status === 'loading' ? <Loading label={t('event.loading')} /> : null}

      {load.status === 'not-found' ? (
        <Alert variant="warning" title={t('event.notFoundTitle')}>
          <p>{t('event.notFound')}</p>
        </Alert>
      ) : null}

      {load.status === 'failed' ? (
        <Alert variant="error" title={t('event.loadFailedTitle')}>
          <p>{describeError(t, load.error)}</p>
          <Button variant="secondary" onClick={reload}>
            {t('common.retry')}
          </Button>
        </Alert>
      ) : null}

      {load.status === 'ready' ? (
        <>
          <p className="event__meta">
            <time dateTime={load.event.date}>
              {format.isoDate(load.event.date, { dateStyle: 'full' })}
            </time>
            {load.event.location === '' ? null : <span>{` · ${load.event.location}`}</span>}
          </p>
          <nav aria-label={t('event.links')}>
            <ul className="event-links">
              <li>
                <Link className="event-card" to={`/events/${eventId}/register`}>
                  <span className="event-card__title">{t('event.registration')}</span>
                  <span className="event-card__text">
                    {load.event.registration.open
                      ? t('event.registrationOpen')
                      : t('event.registrationClosed')}
                  </span>
                </Link>
              </li>
              <li>
                <Link className="event-card" to={`/events/${eventId}/start-list`}>
                  <span className="event-card__title">{t('event.startList')}</span>
                  <span className="event-card__text">{t('event.startListText')}</span>
                </Link>
              </li>
              <li>
                <Link className="event-card" to={`/events/${eventId}/results`}>
                  <span className="event-card__title">{t('event.results')}</span>
                  <span className="event-card__text">{t('event.resultsText')}</span>
                </Link>
              </li>
              <li>
                <Link className="event-card" to={`/events/${eventId}/lookup`}>
                  <span className="event-card__title">{t('event.lookup')}</span>
                  <span className="event-card__text">{t('event.lookupText')}</span>
                </Link>
              </li>
            </ul>
          </nav>
          <p>
            <a href={api.public.calendarUrl(eventId)} download>
              {t('event.addToCalendar')}
            </a>
          </p>
        </>
      ) : null}
    </div>
  );
}
