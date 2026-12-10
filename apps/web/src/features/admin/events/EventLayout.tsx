import { useMemo } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useParams } from 'react-router';
import { useApi } from '../../../api';
import { Alert } from '../../../components/Alert';
import { LinkButton } from '../../../components/Button';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { useI18n, type MessageKey } from '../../../i18n';
import NotFoundPage from '../../not-found';
import AgeGroupsPage from '../age-groups/AgeGroupsPage';
import { LoadBoundary, useLoad } from '../lib/use-load';
import RecordsPage from '../records/RecordsPage';
import RegistrationsPage from '../registrations/RegistrationsPage';
import CertificatesPage from '../results/CertificatesPage';
import ResultsPage from '../results/ResultsPage';
import StartListPage from '../start-list/StartListPage';
import StartListPrintPage from '../start-list/StartListPrintPage';
import TimekeepersPage from '../timekeepers/TimekeepersPage';
import { EventContext, type EventContextValue } from './event-context';
import EventSettingsPage from './EventSettingsPage';

const TABS: readonly { path: string; label: MessageKey }[] = [
  { path: 'settings', label: 'admin.events.tabs.settings' },
  { path: 'age-groups', label: 'admin.events.tabs.ageGroups' },
  { path: 'registrations', label: 'admin.events.tabs.registrations' },
  { path: 'records', label: 'admin.events.tabs.records' },
  { path: 'start-list', label: 'admin.events.tabs.startList' },
  { path: 'results', label: 'admin.events.tabs.results' },
  { path: 'certificates', label: 'admin.events.tabs.certificates' },
  { path: 'timekeepers', label: 'admin.events.tabs.timekeepers' },
];

/**
 * `/admin/events/:eventId/*`: loads the event, shows its name and the tabs of its pages, and
 * hands the event to the page below through `useEvent()`.
 */
export default function EventLayout() {
  const { t } = useI18n();
  const api = useApi();
  const { eventId = '' } = useParams();
  const { state, reload, setData } = useLoad(`event:${eventId}`, () => api.events.get(eventId));
  usePageTitle(t('admin.events.layout.title'));

  const context = useMemo<EventContextValue | undefined>(
    () =>
      state.status === 'ready'
        ? {
            event: state.data,
            refresh: reload,
            update: setData,
          }
        : undefined,
    [state, reload, setData],
  );

  if (context === undefined) {
    return (
      <div className="stack">
        <h1>{t('admin.events.layout.title')}</h1>
        <LoadBoundary state={state} onRetry={() => void reload()}>
          {() => null}
        </LoadBoundary>
        <p>
          <Link to="/admin">{t('admin.events.backToList')}</Link>
        </p>
      </div>
    );
  }

  return <EventFrame context={context} />;
}

function EventFrame({ context }: { context: EventContextValue }) {
  const { t, format } = useI18n();
  const { event } = context;
  const base = `/admin/events/${encodeURIComponent(event.id)}`;

  return (
    <EventContext.Provider value={context}>
      <div className="stack">
        <div className="admin-event-header no-print">
          <p className="admin-crumb">
            <Link to="/admin">{t('admin.events.backToList')}</Link>
          </p>
          <p className="admin-event-name">
            <strong>{event.name}</strong>
            <span>
              {format.isoDate(event.date)} · {event.location}
            </span>
          </p>
          <div className="admin-toolbar admin-toolbar--wrap no-print">
            <LinkButton to={`/events/${encodeURIComponent(event.id)}/timekeeping`}>
              {t('admin.events.layout.timekeeping')}
            </LinkButton>
          </div>
          <nav className="admin-tabs" aria-label={t('admin.events.layout.navLabel')}>
            {TABS.map((tab) => (
              <NavLink key={tab.path} to={`${base}/${tab.path}`}>
                {t(tab.label)}
              </NavLink>
            ))}
          </nav>
        </div>
        {event.unassignedCount > 0 ? (
          <div className="no-print">
            <Alert variant="warning">
              {t('admin.events.layout.unassigned', { count: event.unassignedCount })}{' '}
              <Link to={`${base}/registrations?filter=unassigned`}>
                {t('admin.events.layout.showUnassigned')}
              </Link>
            </Alert>
          </div>
        ) : null}
        <Routes>
          <Route index element={<Navigate to="settings" replace />} />
          <Route path="settings" element={<EventSettingsPage />} />
          <Route path="age-groups" element={<AgeGroupsPage />} />
          <Route path="registrations" element={<RegistrationsPage />} />
          <Route path="records" element={<RecordsPage />} />
          <Route path="start-list" element={<StartListPage />} />
          <Route path="start-list/print" element={<StartListPrintPage />} />
          <Route path="results" element={<ResultsPage />} />
          <Route path="certificates" element={<CertificatesPage />} />
          <Route path="timekeepers" element={<TimekeepersPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </div>
    </EventContext.Provider>
  );
}
