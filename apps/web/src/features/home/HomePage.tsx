import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useApi, type EventView } from '../../api';
import { useAuth } from '../../auth/AuthProvider';
import { Alert } from '../../components/Alert';
import { LinkButton } from '../../components/Button';
import { usePageTitle } from '../../hooks/usePageTitle';
import { describeError, useI18n } from '../../i18n';
import './home.css';

/**
 * `/`: the public welcome page. A signed-in visitor sees the events they may work on:
 * administrators all, organizers their own, timekeepers the granted ones. Each event links
 * straight to timekeeping (and to the results, if published), so nobody has to remember URLs.
 */
export default function HomePage() {
  const { t, format } = useI18n();
  const api = useApi();
  const auth = useAuth();
  usePageTitle(t('home.title'));

  const [events, setEvents] = useState<EventView[] | null>(null);
  const [error, setError] = useState<string>();
  const userId = auth.user?.id;
  const signedIn = userId !== undefined;

  useEffect(() => {
    if (!signedIn) {
      setEvents(null);
      setError(undefined);
      return undefined;
    }
    let active = true;
    void api.events
      .list()
      .then((list) => {
        if (active) {
          setEvents(list);
          setError(undefined);
        }
      })
      .catch((failure: unknown) => {
        if (active) setError(describeError(t, failure));
      });
    return () => {
      active = false;
    };
  }, [api, signedIn, t]);

  const canManage = auth.hasAnyRole(['administrator', 'organizer']);

  return (
    <div className="home stack">
      <h1>{t('home.title')}</h1>
      <p>{t('home.intro')}</p>
      {auth.user === null ? (
        <LinkButton to="/login">{t('home.login')}</LinkButton>
      ) : (
        <>
          {canManage ? <LinkButton to="/admin">{t('home.admin')}</LinkButton> : null}
          <section className="home-events stack" aria-labelledby="home-events-heading">
            <h2 id="home-events-heading">{t('home.eventsHeading')}</h2>
            {error !== undefined ? <Alert variant="error">{error}</Alert> : null}
            {events === null && error === undefined ? <p>{t('home.eventsLoading')}</p> : null}
            {events !== null && events.length === 0 ? <p>{t('home.eventsEmpty')}</p> : null}
            {events !== null && events.length > 0 ? (
              <ul className="home-events__list">
                {events.map((event) => (
                  <li key={event.id} className="home-events__item">
                    <p className="home-events__name">{event.name}</p>
                    <p className="home-events__meta">
                      {format.isoDate(event.date)} · {event.location}
                    </p>
                    <div className="home-events__links">
                      <Link to={`/events/${encodeURIComponent(event.id)}/timekeeping`}>
                        {t('home.timekeeping')}
                      </Link>
                      {event.resultsPublished ? (
                        <Link to={`/events/${encodeURIComponent(event.id)}/results`}>
                          {t('home.results')}
                        </Link>
                      ) : null}
                      {canManage ? (
                        <Link to={`/admin/events/${encodeURIComponent(event.id)}`}>
                          {t('home.manage')}
                        </Link>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        </>
      )}
    </div>
  );
}
