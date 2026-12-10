import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import {
  useApi,
  type RecordSource,
  type RegistrationView,
  type TimeRecordView,
} from '../../../api';
import { Button } from '../../../components/Button';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { EmptyState } from '../../../components/EmptyState';
import { Select } from '../../../components/Select';
import { SkeletonRows } from '../../../components/Skeleton';
import { Table, type TableColumn } from '../../../components/Table';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { describeError, useI18n, type Translate } from '../../../i18n';
import { useEvent } from '../events/event-context';
import { useNotice } from '../lib/notice';
import { LoadBoundary, useLoad } from '../lib/use-load';
import { AssignRecordDialog } from './AssignRecordDialog';

const FILTERS = ['all', 'unassigned', 'flagged'] as const;
type Filter = (typeof FILTERS)[number];

function parseFilter(value: string | null): Filter {
  return FILTERS.find((filter) => filter === value) ?? 'all';
}

const EMPTY_MESSAGE = {
  all: 'admin.records.empty',
  unassigned: 'admin.records.emptyUnassigned',
  flagged: 'admin.records.emptyFlagged',
} as const;

function sourceLabel(t: Translate, source: RecordSource): string {
  if (source === 'offline') return t('admin.records.sources.offline');
  return source === 'transponder'
    ? t('admin.records.sources.transponder')
    : t('admin.records.sources.online');
}

function nameByStartNumber(registrations: readonly RegistrationView[]): Map<number, string> {
  return new Map(
    registrations.flatMap((registration) =>
      registration.startNumber === undefined
        ? []
        : [
            [
              registration.startNumber,
              `${registration.firstName} ${registration.lastName}`.trim(),
            ] as const,
          ],
    ),
  );
}

/**
 * `/admin/events/:eventId/records`: all time records of the event with a filter and the
 * actions an organizer needs (Req 5.3, 5.5): assign an unassigned record to a start number
 * and delete a wrong record. Correcting a time stays in the timekeeping view.
 */
export default function RecordsPage() {
  const { t, format } = useI18n();
  const api = useApi();
  const { event, refresh } = useEvent();
  const { notice, show } = useNotice();
  const [params, setParams] = useSearchParams();
  const filter = parseFilter(params.get('filter'));
  usePageTitle(`${t('admin.records.title')} – ${event.name}`);

  const [assigning, setAssigning] = useState<TimeRecordView | undefined>();
  const [removing, setRemoving] = useState<TimeRecordView | undefined>();

  const { state, reload } = useLoad(`records:${event.id}:${filter}`, async () => ({
    records: await api.timeRecords.list(
      event.id,
      filter === 'unassigned'
        ? { unassigned: true }
        : filter === 'flagged'
          ? { flagged: true }
          : {},
    ),
    registrations: (await api.registrations.list(event.id)).registrations,
  }));

  const showTime = (epochMs: number): string =>
    format.time(epochMs, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      fractionalSecondDigits: 3,
      hourCycle: 'h23',
    });

  const remove = async () => {
    const record = removing;
    setRemoving(undefined);
    if (record === undefined) return;
    try {
      await api.timeRecords.delete(event.id, record.id);
      show(t('admin.records.removed'));
      await reload();
    } catch (error) {
      show(describeError(t, error), { variant: 'error' });
    }
  };

  const columns = (names: ReadonlyMap<number, string>): TableColumn<TimeRecordView>[] => {
    const column = (
      key: string,
      header: string,
      cell: (record: TimeRecordView) => ReactNode,
      extra: Partial<TableColumn<TimeRecordView>> = {},
    ): TableColumn<TimeRecordView> => ({ key, header, cell, ...extra });
    return [
      column(
        'time',
        t('admin.records.columns.time'),
        (record) => showTime(record.effectiveTimeMs),
        {
          rowHeader: true,
          sortValue: (record) => record.effectiveTimeMs,
        },
      ),
      column(
        'type',
        t('admin.records.columns.type'),
        (record) =>
          t(record.type === 'start' ? 'admin.records.types.start' : 'admin.records.types.finish'),
        { sortValue: (record) => record.type },
      ),
      column(
        'participant',
        t('admin.records.columns.participant'),
        (record) => {
          const name = names.get(record.startNumber ?? -1);
          const label =
            record.startNumber === undefined
              ? t('admin.records.unassigned')
              : `#${format.number(record.startNumber)}${name === undefined ? '' : ` ${name}`}`;
          return record.registrationId === undefined ? (
            <span className="admin-badge admin-badge--warning">{label}</span>
          ) : (
            label
          );
        },
        { sortValue: (record) => record.startNumber ?? Infinity },
      ),
      column(
        'source',
        t('admin.records.columns.source'),
        (record) => sourceLabel(t, record.source),
        { sortValue: (record) => record.source },
      ),
      column('state', t('admin.records.columns.state'), (record) => (
        <span className="admin-toolbar admin-toolbar--wrap">
          {record.flaggedForReview ? (
            <span className="admin-badge admin-badge--warning">{t('admin.records.flagged')}</span>
          ) : null}
          {record.uncorrected ? (
            <span className="admin-badge">{t('admin.records.uncorrected')}</span>
          ) : null}
        </span>
      )),
      column('actions', t('admin.records.columns.actions'), (record) => (
        <span className="admin-toolbar admin-toolbar--wrap">
          {record.registrationId === undefined ? (
            <Button
              variant="secondary"
              aria-label={t('admin.records.assignNamed', {
                time: showTime(record.effectiveTimeMs),
              })}
              onClick={() => {
                setAssigning(record);
              }}
            >
              {t('admin.records.assign')}
            </Button>
          ) : null}
          <Button
            variant="secondary"
            aria-label={t('admin.records.removeNamed', { time: showTime(record.effectiveTimeMs) })}
            onClick={() => {
              setRemoving(record);
            }}
          >
            {t('admin.records.remove')}
          </Button>
        </span>
      )),
    ];
  };

  return (
    <div className="stack">
      <h1>{t('admin.records.title')}</h1>
      <p>{t('admin.records.intro')}</p>
      {notice}
      <div className="admin-filter">
        <Select
          label={t('admin.records.filter')}
          value={filter}
          options={[
            { value: 'all', label: t('admin.records.filterAll') },
            { value: 'unassigned', label: t('admin.records.filterUnassigned') },
            { value: 'flagged', label: t('admin.records.filterFlagged') },
          ]}
          onChange={(changed) => {
            const next = new URLSearchParams(params);
            if (changed.target.value === 'all') next.delete('filter');
            else next.set('filter', changed.target.value);
            setParams(next, { replace: true });
          }}
        />
      </div>
      <LoadBoundary
        state={state}
        onRetry={() => void reload()}
        skeleton={<SkeletonRows rows={4} />}
      >
        {({ records, registrations }) => (
          <>
            <p role="status">{t('admin.records.count', { count: records.length })}</p>
            <Table
              caption={t('admin.records.title')}
              captionHidden
              columns={columns(nameByStartNumber(registrations))}
              rows={records}
              getRowKey={(record) => record.id}
              defaultSort={{ key: 'time', direction: 'descending' }}
              emptyMessage={<EmptyState title={t(EMPTY_MESSAGE[filter])} />}
            />
          </>
        )}
      </LoadBoundary>

      {assigning === undefined ? null : (
        <AssignRecordDialog
          eventId={event.id}
          record={assigning}
          onClose={() => {
            setAssigning(undefined);
          }}
          onAssigned={(updated) => {
            setAssigning(undefined);
            show(t('admin.records.assigned', { number: updated.startNumber ?? '?' }));
            void reload();
            void refresh();
          }}
        />
      )}

      <ConfirmDialog
        open={removing !== undefined}
        title={t('admin.records.removeTitle')}
        confirmLabel={t('admin.records.remove')}
        danger
        onConfirm={() => {
          void remove();
        }}
        onCancel={() => {
          setRemoving(undefined);
        }}
      >
        <p>
          {t('admin.records.removeBody', {
            time: removing === undefined ? '' : showTime(removing.effectiveTimeMs),
          })}
        </p>
      </ConfirmDialog>
    </div>
  );
}
