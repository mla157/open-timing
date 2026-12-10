import { NavLink, Outlet, Route, Routes } from 'react-router';
import { useAuth } from '../../auth/AuthProvider';
import { RequireRole } from '../../auth/RequireRole';
import { useT } from '../../i18n';
import NotFoundPage from '../not-found';
import './admin.css';
import AuditLogPage from './audit/AuditLogPage';
import EventCreatePage from './events/EventCreatePage';
import EventLayout from './events/EventLayout';
import EventsPage from './events/EventsPage';
import OpsPage from './ops/OpsPage';
import SeriesDetailPage from './series/SeriesDetailPage';
import SeriesPage from './series/SeriesPage';
import UsersPage from './users/UsersPage';

/** The sections of the backend: the events, and for administrators the users. */
function AdminShell() {
  const t = useT();
  const auth = useAuth();
  return (
    <>
      <nav className="admin-nav no-print" aria-label={t('admin.nav.label')}>
        <NavLink to="/admin" end>
          {t('admin.nav.events')}
        </NavLink>
        <NavLink to="/admin/series">{t('admin.nav.series')}</NavLink>
        {auth.hasRole('administrator') ? (
          <NavLink to="/admin/users">{t('admin.nav.users')}</NavLink>
        ) : null}
        {auth.hasRole('administrator') ? (
          <NavLink to="/admin/audit">{t('admin.nav.audit')}</NavLink>
        ) : null}
        {auth.hasRole('administrator') ? (
          <NavLink to="/admin/ops">{t('admin.nav.ops')}</NavLink>
        ) : null}
      </nav>
      <Outlet />
    </>
  );
}

/**
 * The organizer backend (task 15.2), mounted at `/admin/*`; every page is a `<Route>` relative
 * to `/admin`. `src/routes.tsx` already lets only administrators and organizers in. The server
 * checks each call again (HTTP 403), including who owns which event.
 *
 *   /admin                              events and event import
 *   /admin/events/new                   new event
 *   /admin/events/:id/settings          event form, registration open/close, export, delete
 *   /admin/events/:id/age-groups        age groups and templates
 *   /admin/events/:id/registrations     registration table, CSV import and export
 *   /admin/events/:id/start-list        generate start list; …/print is the print view
 *   /admin/events/:id/results           publish, access password, exports
 *   /admin/events/:id/certificates      certificate settings
 *   /admin/events/:id/timekeepers       timekeeper access to the event
 *   /admin/series                       championship series over several events
 *   /admin/series/:id                   settings, events and overall ranking of a series
 *   /admin/users                        user management (administrators)
 *   /admin/audit                        audit log (administrators)
 *   /admin/ops                          operations dashboard (administrators)
 */
export default function AdminPage() {
  return (
    <Routes>
      <Route element={<AdminShell />}>
        <Route index element={<EventsPage />} />
        <Route path="events/new" element={<EventCreatePage />} />
        <Route path="events/:eventId/*" element={<EventLayout />} />
        <Route path="series" element={<SeriesPage />} />
        <Route path="series/:seriesId" element={<SeriesDetailPage />} />
        <Route
          path="users"
          element={
            <RequireRole roles={['administrator']}>
              <UsersPage />
            </RequireRole>
          }
        />
        <Route
          path="audit"
          element={
            <RequireRole roles={['administrator']}>
              <AuditLogPage />
            </RequireRole>
          }
        />
        <Route
          path="ops"
          element={
            <RequireRole roles={['administrator']}>
              <OpsPage />
            </RequireRole>
          }
        />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
