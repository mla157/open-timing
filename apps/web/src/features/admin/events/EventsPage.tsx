import { useId, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { isApiError, useApi, type EventView } from '../../../api';
import { Alert } from '../../../components/Alert';
import { EmptyState } from '../../../components/EmptyState';
import { SkeletonRows } from '../../../components/Skeleton';
import { Button, LinkButton } from '../../../components/Button';
import { Table, type TableColumn } from '../../../components/Table';
import { TextField } from '../../../components/TextField';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { describeError, useI18n } from '../../../i18n';
import { readFileText } from '../lib/read-file';
import { LoadBoundary, useLoad } from '../lib/use-load';
import { readEventsPageState, type EventPageState } from './router-state';

function statusBadge(label: string, tone: 'ok' | 'warning' | 'neutral') {
  return <span className={`admin-badge admin-badge--${tone}`}>{label}</span>;
}

/**
 * The home of the backend (`/admin`): the events the user may manage, a link to create one, and
 * the import of an event file (Req 2.1, 15.5).
 */
export default function EventsPage() {
  const { t, format } = useI18n();
  const api = useApi();
  const location = useLocation();
  const headingId = useId();
  usePageTitle(t('admin.title'));
  const { state, reload } = useLoad('events', () => api.events.list());

  const passed = readEventsPageState(location.state);
  const initialNotice =
    passed === undefined ? undefined : t('admin.events.list.deleted', { name: passed.name });

  const columns: TableColumn<EventView>[] = [
    {
      key: 'name',
      header: t('admin.events.list.name'),
      rowHeader: true,
      sortValue: (event) => event.name,
      cell: (event) => (
        <Link to={`/admin/events/${encodeURIComponent(event.id)}`}>{event.name}</Link>
      ),
    },
    {
      key: 'date',
      header: t('admin.events.list.date'),
      sortValue: (event) => event.date,
      cell: (event) => format.isoDate(event.date),
    },
    {
      key: 'location',
      header: t('admin.events.list.location'),
      sortValue: (event) => event.location,
      cell: (event) => event.location,
    },
    {
      key: 'registrationOpen',
      header: t('admin.events.list.registration'),
      sortValue: (event) => (event.registrationOpen ? 1 : 0),
      cell: (event) =>
        event.registrationOpen
          ? statusBadge(t('admin.events.list.registrationOpen'), 'ok')
          : statusBadge(t('admin.events.list.registrationClosed'), 'neutral'),
    },
    {
      key: 'registrationCount',
      header: t('admin.events.list.registrations'),
      align: 'end',
      sortValue: (event) => event.registrationCount,
      cell: (event) => format.number(event.registrationCount),
    },
    {
      key: 'unassignedCount',
      header: t('admin.events.list.unassigned'),
      align: 'end',
      sortValue: (event) => event.unassignedCount,
      cell: (event) =>
        event.unassignedCount > 0
          ? statusBadge(format.number(event.unassignedCount), 'warning')
          : format.number(0),
    },
    {
      key: 'resultsPublished',
      header: t('admin.events.list.results'),
      sortValue: (event) => (event.resultsPublished ? 1 : 0),
      cell: (event) =>
        event.resultsPublished
          ? statusBadge(t('admin.events.list.published'), 'ok')
          : statusBadge(t('admin.events.list.unpublished'), 'neutral'),
    },
  ];

  return (
    <div className="stack">
      <h1>{t('admin.title')}</h1>
      {initialNotice === undefined ? null : <Alert variant="success">{initialNotice}</Alert>}

      <section className="stack" aria-labelledby={headingId}>
        <div className="admin-toolbar">
          <h2 id={headingId}>{t('admin.events.list.heading')}</h2>
          <LinkButton to="/admin/events/new">{t('admin.events.list.create')}</LinkButton>
        </div>
        <LoadBoundary
          state={state}
          onRetry={() => void reload()}
          skeleton={<SkeletonRows rows={4} />}
        >
          {(events) => (
            <Table
              caption={t('admin.events.list.caption')}
              captionHidden
              columns={columns}
              rows={events}
              getRowKey={(event) => event.id}
              defaultSort={{ key: 'date', direction: 'descending' }}
              emptyMessage={
                <EmptyState
                  title={t('admin.events.list.empty')}
                  action={{ to: '/admin/events/new', label: t('admin.events.list.create') }}
                />
              }
            />
          )}
        </LoadBoundary>
      </section>

      <ImportEvent />
    </div>
  );
}

/** Creates a new event from a file exported earlier (Req 15.5, 15.6). */
function ImportEvent() {
  const { t } = useI18n();
  const api = useApi();
  const navigate = useNavigate();
  const fileId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ message: string; details: string[] }>();

  const submit = async (submitted: FormEvent) => {
    submitted.preventDefault();
    if (file === null) {
      setProblem({ message: t('admin.events.import.noFile'), details: [] });
      document.getElementById(fileId)?.focus();
      return;
    }
    setProblem(undefined);
    setBusy(true);
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(await readFileText(file));
      } catch {
        setProblem({ message: t('admin.events.import.notJson'), details: [] });
        return;
      }
      const result = await api.events.importJson(parsed);
      navigate(`/admin/events/${encodeURIComponent(result.event.id)}/settings`, {
        state: {
          notice: 'imported',
          counts: result.imported,
          unpublished: result.warnings.length > 0,
        } satisfies EventPageState,
      });
    } catch (error) {
      const details =
        isApiError(error) && error.code === 'invalid_event_json'
          ? error.fields.map((field) => field.message)
          : [];
      setProblem({ message: describeError(t, error), details });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="stack" aria-labelledby={`${fileId}-heading`}>
      <h2 id={`${fileId}-heading`}>{t('admin.events.import.heading')}</h2>
      <form
        className={`admin-import stack${dragOver ? ' admin-import--over' : ''}`}
        noValidate
        onSubmit={(submitted) => {
          void submit(submitted);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => {
          setDragOver(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragOver(false);
          const dropped = event.dataTransfer.files?.[0];
          if (dropped !== undefined) {
            setFile(dropped);
            setProblem(undefined);
          }
        }}
      >
        <TextField
          id={fileId}
          type="file"
          accept="application/json,.json"
          label={t('admin.events.import.file')}
          hint={t('admin.events.import.hint')}
          error={problem?.message}
          onChange={(changed) => {
            setFile(changed.target.files?.[0] ?? null);
            setProblem(undefined);
          }}
        />
        {problem === undefined || problem.details.length === 0 ? null : (
          <ul className="admin-report-list">
            {problem.details.slice(0, 20).map((detail) => (
              <li key={detail}>{detail}</li>
            ))}
          </ul>
        )}
        <div>
          <Button type="submit" variant="secondary" disabled={busy}>
            {t('admin.events.import.submit')}
          </Button>
        </div>
      </form>
    </section>
  );
}
