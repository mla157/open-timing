import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useApi, type EventView } from '../../api';
import { useAuth } from '../../auth/AuthProvider';
import { Alert } from '../../components/Alert';
import { EmptyState } from '../../components/EmptyState';
import { LinkButton } from '../../components/Button';
import { SkeletonRows } from '../../components/Skeleton';
import {
  CertificateIcon,
  ChartIcon,
  ServerIcon,
  ShieldIcon,
  SmartphoneIcon,
  UsersIcon,
} from '../../components/icons';
import { usePageTitle } from '../../hooks/usePageTitle';
import { describeError, useI18n } from '../../i18n';
import { TimingInfographic } from './TimingInfographic';
import './home.css';

const FEATURES = [
  {
    Icon: UsersIcon,
    title: 'home.features.registration.title',
    text: 'home.features.registration.text',
  },
  {
    Icon: SmartphoneIcon,
    title: 'home.features.timekeeping.title',
    text: 'home.features.timekeeping.text',
  },
  { Icon: ChartIcon, title: 'home.features.results.title', text: 'home.features.results.text' },
  {
    Icon: CertificateIcon,
    title: 'home.features.certificates.title',
    text: 'home.features.certificates.text',
  },
  { Icon: ShieldIcon, title: 'home.features.privacy.title', text: 'home.features.privacy.text' },
  {
    Icon: ServerIcon,
    title: 'home.features.selfHosted.title',
    text: 'home.features.selfHosted.text',
  },
] as const;

const FACTS = [
  'home.facts.selfHosted',
  'home.facts.database',
  'home.facts.languages',
  'home.facts.license',
] as const;

/**
 * `/`: the landing page. It explains what open-timing does (features, the flow of an event and
 * a race-day graphic) and, for signed-in visitors, lists the events they may work on:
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
      <section className="home-hero stack" aria-labelledby="home-hero-heading">
        <h1 id="home-hero-heading">{t('home.title')}</h1>
        <p className="home-hero__intro">{t('home.intro')}</p>
        <div className="home-hero__actions">
          <LinkButton to="/events" variant="secondary">
            {t('home.upcomingEvents')}
          </LinkButton>
          {auth.user === null ? <LinkButton to="/login">{t('home.login')}</LinkButton> : null}
          {canManage ? (
            <LinkButton to="/admin" variant="secondary">
              {t('home.admin')}
            </LinkButton>
          ) : null}
        </div>
        <ul className="home-facts" aria-label={t('home.factsHeading')}>
          {FACTS.map((key) => (
            <li key={key} className="home-facts__item">
              {t(key)}
            </li>
          ))}
        </ul>
      </section>

      {auth.user === null ? null : (
        <section className="home-events stack" aria-labelledby="home-events-heading">
          <h2 id="home-events-heading">{t('home.eventsHeading')}</h2>
          {error !== undefined ? <Alert variant="error">{error}</Alert> : null}
          {events === null && error === undefined ? <SkeletonRows rows={2} /> : null}
          {events !== null && events.length === 0 ? (
            <EmptyState title={t('home.eventsEmpty')} />
          ) : null}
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
      )}

      <section className="home-features-section stack" aria-labelledby="home-features-heading">
        <h2 id="home-features-heading">{t('home.featuresHeading')}</h2>
        <ul className="home-features">
          {FEATURES.map(({ Icon, title, text }) => (
            <li key={title} className="home-feature">
              <span className="home-feature__icon" aria-hidden="true">
                <Icon />
              </span>
              <h3>{t(title)}</h3>
              <p>{t(text)}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="home-steps-section stack" aria-labelledby="home-steps-heading">
        <h2 id="home-steps-heading">{t('home.stepsHeading')}</h2>
        <ol className="home-steps">
          {(['create', 'record', 'publish'] as const).map((key, index) => (
            <li key={key} className="home-step">
              <span className="home-step__number" aria-hidden="true">
                {index + 1}
              </span>
              <div className="home-step__body">
                <h3>{t(`home.steps.${key}.title`)}</h3>
                <p>{t(`home.steps.${key}.text`)}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section
        className="home-infographic-section stack"
        aria-labelledby="home-infographic-heading"
      >
        <h2 id="home-infographic-heading">{t('home.infographicHeading')}</h2>
        <TimingInfographic />
      </section>
    </div>
  );
}
