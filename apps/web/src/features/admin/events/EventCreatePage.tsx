import { Link, useNavigate } from 'react-router';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { useT } from '../../../i18n';
import { EventForm } from './EventForm';
import type { EventPageState } from './router-state';

/** `/admin/events/new`: the form for a new event (Req 2.1). */
export default function EventCreatePage() {
  const t = useT();
  const navigate = useNavigate();
  usePageTitle(t('admin.events.create.title'));
  return (
    <div className="stack">
      <p className="admin-crumb">
        <Link to="/admin">{t('admin.events.backToList')}</Link>
      </p>
      <h1>{t('admin.events.create.title')}</h1>
      <EventForm
        mode="create"
        onSaved={(event) => {
          navigate(`/admin/events/${encodeURIComponent(event.id)}/settings`, {
            state: { notice: 'created' } satisfies EventPageState,
          });
        }}
      />
    </div>
  );
}
