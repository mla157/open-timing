import { useParams } from 'react-router';
import { isApiError, type PublicStartList, type PublicStartListEntry } from '../../api';
import { Alert, Button, EmptyState, Loading, Table, type TableColumn } from '../../components';
import { usePageTitle } from '../../hooks/usePageTitle';
import { describeError, useI18n } from '../../i18n';
import { AccessPasswordForm } from '../results/AccessPasswordForm';
import { useStartList } from './use-start-list';
import './start-list.css';

/**
 * The public start list of an event: start number, name, age group and start time per entry.
 * Password-protected events ask for the same access password as the results.
 */
export default function StartListPage() {
  const { eventId = '' } = useParams();
  const { t } = useI18n();
  const { view, refreshing, reload } = useStartList(eventId);
  const title =
    view.kind === 'ready'
      ? t('startList.titleWithEvent', { name: view.data.event.name })
      : t('startList.title');
  usePageTitle(title);

  return (
    <div className="start-list stack">
      <h1>{title}</h1>

      {view.kind === 'loading' ? <Loading label={t('startList.loading')} /> : null}

      {view.kind === 'error' ? (
        <Alert variant="error" title={t('startList.loadFailed')}>
          <p>
            {isApiError(view.error) && view.error.status === 404
              ? t('startList.eventNotFound')
              : describeError(t, view.error)}
          </p>
          <Button variant="secondary" onClick={reload} aria-disabled={refreshing || undefined}>
            {t('common.retry')}
          </Button>
        </Alert>
      ) : null}

      {view.kind === 'password' ? (
        <AccessPasswordForm
          eventId={eventId}
          onGranted={reload}
          intro={t('startList.passwordIntro')}
        />
      ) : null}

      {view.kind === 'ready' ? <StartList data={view.data} /> : null}
    </div>
  );
}

function StartList({ data }: { data: PublicStartList }) {
  const { t, format } = useI18n();
  const { event, entries } = data;

  const columns: TableColumn<PublicStartListEntry>[] = [
    {
      key: 'startNumber',
      header: t('startList.columns.startNumber'),
      rowHeader: true,
      align: 'end',
      cell: (entry) => entry.startNumber,
    },
    { key: 'name', header: t('startList.columns.name'), cell: (entry) => entry.name },
    {
      key: 'ageGroup',
      header: t('startList.columns.ageGroup'),
      cell: (entry) => entry.ageGroup ?? t('startList.missing.ageGroup'),
    },
    {
      key: 'startTime',
      header: t('startList.columns.startTime'),
      align: 'end',
      cell: (entry) =>
        entry.startTime === undefined ? (
          t('startList.missing.startTime')
        ) : (
          <time dateTime={new Date(entry.startTime).toISOString()}>
            {format.time(entry.startTime)}
          </time>
        ),
    },
  ];

  return (
    <>
      <p className="start-list__meta">
        <time dateTime={event.date}>{format.isoDate(event.date)}</time>
        {event.location === '' ? null : <span>{` · ${event.location}`}</span>}
      </p>
      <p role="status" className="start-list__count">
        {t('startList.count', { count: entries.length })}
      </p>
      {entries.length === 0 ? (
        <EmptyState title={t('startList.empty')} hint={t('startList.emptyHint')} />
      ) : (
        <Table
          caption={t('startList.caption', { name: event.name })}
          columns={columns}
          rows={entries}
          getRowKey={(entry) => String(entry.startNumber)}
        />
      )}
    </>
  );
}
