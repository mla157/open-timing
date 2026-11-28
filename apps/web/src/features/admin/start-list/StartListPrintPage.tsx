import { useApi } from '../../../api';
import { Button, LinkButton } from '../../../components/Button';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { useI18n } from '../../../i18n';
import { useEvent } from '../events/event-context';
import { LoadBoundary, useLoad } from '../lib/use-load';
import './start-list.css';
import { StartListTable } from './StartListTable';

/**
 * `/admin/events/:eventId/start-list/print`: the start list laid out for paper (Req 4.7). The
 * screen shows it as it will print; `window.print()` and the print style sheet in
 * `start-list.css` hide everything around it.
 */
export default function StartListPrintPage() {
  const { t, format } = useI18n();
  const api = useApi();
  const { event } = useEvent();
  const title = t('admin.startList.print.title', { name: event.name });
  usePageTitle(title);
  const { state, reload } = useLoad(`start-list-print:${event.id}`, async () => ({
    registrations: (await api.registrations.list(event.id)).registrations,
    groups: await api.ageGroups.list(event.id),
  }));

  return (
    <div className="start-list-print">
      <div className="admin-toolbar admin-toolbar--wrap no-print">
        <LinkButton
          variant="secondary"
          to={`/admin/events/${encodeURIComponent(event.id)}/start-list`}
        >
          {t('admin.startList.print.back')}
        </LinkButton>
        <Button
          onClick={() => {
            window.print();
          }}
        >
          {t('common.print')}
        </Button>
      </div>
      <h1>{title}</h1>
      <p className="start-list-print__meta">
        {format.isoDate(event.date, { dateStyle: 'long' })} · {event.location}
      </p>
      <LoadBoundary state={state} onRetry={() => void reload()}>
        {({ registrations, groups }) => (
          <StartListTable
            registrations={registrations}
            groups={groups}
            caption={title}
            captionHidden
          />
        )}
      </LoadBoundary>
    </div>
  );
}
