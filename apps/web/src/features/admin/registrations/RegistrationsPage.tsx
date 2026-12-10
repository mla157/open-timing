import { useEffect, useId, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { isApiError, useApi, type ParticipationStatus, type RegistrationView } from '../../../api';
import { Button, LinkButton } from '../../../components/Button';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { EmptyState } from '../../../components/EmptyState';
import { Select } from '../../../components/Select';
import { SkeletonRows } from '../../../components/Skeleton';
import { Table, type SortState, type TableColumn } from '../../../components/Table';
import { TextField } from '../../../components/TextField';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { describeError, useI18n } from '../../../i18n';
import { useEvent } from '../events/event-context';
import { DownloadButton } from '../lib/download';
import { useNotice } from '../lib/notice';
import { LoadBoundary, useLoad } from '../lib/use-load';
import { ImportDialog } from './ImportDialog';
import { RegistrationDialog } from './RegistrationDialog';
import {
  filterRegistrations,
  sortRegistrations,
  sortValueOf,
  type AssignmentFilter,
} from './registration-table';

/** Registrations per page of the table. Larger events are paged, not scrolled. */
export const PAGE_SIZE = 50;

const FILTERS: readonly AssignmentFilter[] = ['all', 'unassigned', 'assigned'];

function parseFilter(value: string | null): AssignmentFilter {
  return FILTERS.find((filter) => filter === value) ?? 'all';
}

function fullName(registration: RegistrationView): string {
  return `${registration.firstName} ${registration.lastName}`;
}

/**
 * `/admin/events/:eventId/registrations`: all registrations in a searchable, sortable, paged
 * table (Req 4.1), with dialogs to add, edit and delete (Req 4.2, 4.3, 12.4), CSV import and
 * export (Req 4.5, 4.6).
 */
export default function RegistrationsPage() {
  const { t, format } = useI18n();
  const api = useApi();
  const { event, refresh } = useEvent();
  const [params] = useSearchParams();
  const { notice, show } = useNotice();
  const searchId = useId();
  const filterId = useId();
  const bulkId = useId();
  usePageTitle(`${t('admin.registrations.title')} – ${event.name}`);

  const { state, reload } = useLoad(`registrations:${event.id}`, async () => ({
    registrations: (await api.registrations.list(event.id)).registrations,
    groups: await api.ageGroups.list(event.id),
  }));

  const [query, setQuery] = useState('');
  const [assignment, setAssignment] = useState<AssignmentFilter>(() =>
    parseFilter(params.get('filter')),
  );
  const [sort, setSort] = useState<SortState | null>(null);
  const [page, setPage] = useState(0);
  const [dialog, setDialog] = useState<{
    registration?: RegistrationView;
    /** Late entry at the venue: the start number and start time fields are pre-filled. */
    late?: boolean;
  } | null>(null);
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState<{
    registration: RegistrationView;
    timeRecordCount: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  /** Registrations marked in the table, by id, for a bulk status change (roadmap 2.4). */
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [bulkStatus, setBulkStatus] = useState<ParticipationStatus>('DNS');

  // A link such as `?filter=unassigned` from another page applies when it is followed.
  const urlFilter = params.get('filter');
  useEffect(() => {
    setAssignment(parseFilter(urlFilter));
  }, [urlFilter]);

  const loaded = state.status === 'ready' ? state.data : undefined;
  const registrations = loaded?.registrations;
  const groups = loaded?.groups;

  const rows = useMemo(() => {
    if (registrations === undefined || groups === undefined) return [];
    return sortRegistrations(
      filterRegistrations(registrations, query, assignment),
      sort,
      format.collator,
      groups,
    );
  }, [registrations, groups, query, assignment, sort, format.collator]);

  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const visible = rows.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);

  const groupName = (id: string | undefined) => groups?.find((group) => group.id === id)?.name;

  /** Late entry (roadmap 2.5): the next free start number and the next start time. */
  const lateStart = useMemo((): { startNumber: number; startTime?: number } => {
    const numbers = (registrations ?? []).flatMap((r) =>
      r.startNumber === undefined ? [] : [r.startNumber],
    );
    const times = (registrations ?? []).flatMap((r) =>
      r.startTime === undefined ? [] : [r.startTime],
    );
    const interval = event.startInterval ?? 60_000;
    return {
      startNumber: numbers.length === 0 ? 1 : Math.max(...numbers) + 1,
      ...(times.length === 0 ? {} : { startTime: Math.max(...times) + interval }),
    };
  }, [registrations, event.startInterval]);

  /** Asks the server what deleting removes: it answers 409 with the count of time records. */
  const askDelete = async (registration: RegistrationView) => {
    setBusy(true);
    try {
      await api.registrations.delete(event.id, registration.id);
      await afterDelete(registration);
    } catch (error) {
      if (isApiError(error) && error.code === 'confirmation_required') {
        const count = error.detail<unknown>('timeRecordCount');
        setDeleting({ registration, timeRecordCount: typeof count === 'number' ? count : 0 });
      } else {
        show(describeError(t, error), { variant: 'error', focus: true });
      }
    } finally {
      setBusy(false);
    }
  };

  const afterDelete = async (registration: RegistrationView) => {
    setDeleting(null);
    // The deleted row held the focus: the message takes it over (WCAG 2.4.3).
    show(t('admin.registrations.deleted', { name: fullName(registration) }), { focus: true });
    await Promise.all([reload(), refresh()]);
  };

  const confirmDelete = async () => {
    if (deleting === null) return;
    setBusy(true);
    try {
      await api.registrations.delete(event.id, deleting.registration.id, { confirm: true });
      await afterDelete(deleting.registration);
    } catch (error) {
      setDeleting(null);
      show(describeError(t, error), { variant: 'error', focus: true });
    } finally {
      setBusy(false);
    }
  };

  const toggleSelected = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  /**
   * Sets the status of every marked registration with the existing per-registration call. What
   * failed stays marked, so a retry is one more tap (roadmap 2.4).
   */
  const applyBulkStatus = async () => {
    if (registrations === undefined || selected.size === 0) return;
    const targets = registrations.filter((registration) => selected.has(registration.id));
    setBusy(true);
    const outcomes = await Promise.allSettled(
      targets.map((registration) =>
        api.timeRecords.setParticipationStatus(event.id, registration.id, bulkStatus),
      ),
    );
    const failed = targets.filter((_, i) => outcomes[i]?.status === 'rejected');
    setBusy(false);
    setSelected(new Set(failed.map((registration) => registration.id)));
    if (failed.length === 0) {
      show(
        t('admin.registrations.bulk.changed', {
          count: targets.length,
          status: t(`enums.participationStatuses.${bulkStatus}`),
        }),
      );
    } else {
      const first = outcomes.find((outcome) => outcome.status === 'rejected');
      show(
        t('admin.registrations.bulk.failed', { count: failed.length }) +
          (first?.status === 'rejected' ? ` ${describeError(t, first.reason)}` : ''),
        { variant: 'error', focus: true },
      );
    }
    await Promise.all([reload(), refresh()]);
  };

  const columns: TableColumn<RegistrationView>[] = [
    {
      key: 'select',
      header: t('admin.registrations.columns.select'),
      cell: (r) => (
        <input
          type="checkbox"
          className="admin-select-checkbox"
          aria-label={t('admin.registrations.selectNamed', { name: fullName(r) })}
          checked={selected.has(r.id)}
          onChange={() => {
            toggleSelected(r.id);
          }}
        />
      ),
    },
    {
      key: 'startNumber',
      header: t('admin.registrations.columns.startNumber'),
      align: 'end',
      sortValue: (r) => sortValueOf(r, 'startNumber', groupName),
      cell: (r) =>
        r.startNumber === undefined ? '–' : format.number(r.startNumber, { useGrouping: false }),
    },
    {
      key: 'name',
      header: t('admin.registrations.columns.name'),
      rowHeader: true,
      sortValue: (r) => sortValueOf(r, 'name', groupName),
      cell: (r) => `${r.lastName}, ${r.firstName}`,
    },
    {
      key: 'birthDate',
      header: t('admin.registrations.columns.birthDate'),
      sortValue: (r) => r.birthDate,
      cell: (r) => format.isoDate(r.birthDate),
    },
    {
      key: 'gender',
      header: t('admin.registrations.columns.gender'),
      sortValue: (r) => r.gender,
      cell: (r) => t(`enums.genders.${r.gender}`),
    },
    {
      key: 'ageGroup',
      header: t('admin.registrations.columns.ageGroup'),
      sortValue: (r) => sortValueOf(r, 'ageGroup', groupName),
      cell: (r) =>
        r.assignmentStatus === 'unassigned' ? (
          <span className="admin-badge admin-badge--warning">
            {t('enums.assignmentStatuses.unassigned')}
          </span>
        ) : (
          (groupName(r.ageGroupId) ?? '–')
        ),
    },
    {
      key: 'transponderCode',
      header: t('admin.registrations.columns.transponderCode'),
      sortValue: (r) => r.transponderCode,
      cell: (r) => (r.transponderCode === undefined ? '–' : <code>{r.transponderCode}</code>),
    },
    {
      key: 'participationStatus',
      header: t('admin.registrations.columns.status'),
      sortValue: (r) => r.participationStatus,
      cell: (r) => (
        <span
          className={`admin-badge admin-badge--${r.participationStatus === 'ok' ? 'neutral' : 'danger'}`}
        >
          {t(`enums.participationStatuses.${r.participationStatus}`)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: t('admin.common.actions'),
      cell: (r) => (
        <span className="admin-row-actions">
          <Button
            variant="secondary"
            aria-label={t('admin.registrations.editNamed', { name: fullName(r) })}
            onClick={() => {
              setDialog({ registration: r });
            }}
          >
            {t('common.edit')}
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            aria-label={t('admin.registrations.deleteNamed', { name: fullName(r) })}
            onClick={() => {
              void askDelete(r);
            }}
          >
            {t('common.delete')}
          </Button>
        </span>
      ),
    },
  ];

  return (
    <div className="stack">
      <h1>{t('admin.registrations.title')}</h1>

      <div className="admin-toolbar admin-toolbar--wrap">
        <Button
          onClick={() => {
            setDialog({});
          }}
        >
          {t('admin.registrations.add')}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setDialog({ late: true });
          }}
        >
          {t('admin.registrations.lateEntry')}
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setImporting(true);
          }}
        >
          {t('admin.registrations.importCsv')}
        </Button>
        <DownloadButton
          fallbackName={`registrations-${event.id}.csv`}
          load={() => api.registrations.exportCsv(event.id)}
        >
          {t('admin.registrations.exportCsv')}
        </DownloadButton>
        <DownloadButton
          fallbackName={`registrations-${event.id}.xlsx`}
          load={() => api.registrations.exportExcel(event.id)}
        >
          {t('admin.registrations.exportExcel')}
        </DownloadButton>
        <LinkButton
          variant="secondary"
          to={`/admin/events/${encodeURIComponent(event.id)}/start-list`}
        >
          {t('admin.registrations.openStartList')}
        </LinkButton>
      </div>

      {notice}

      <LoadBoundary
        state={state}
        onRetry={() => void reload()}
        skeleton={<SkeletonRows rows={4} />}
      >
        {({ registrations: all }) => (
          <>
            <div className="admin-filter">
              <TextField
                id={searchId}
                type="search"
                label={t('admin.registrations.search')}
                hint={t('admin.registrations.searchHint')}
                autoComplete="off"
                value={query}
                onChange={(changed) => {
                  setQuery(changed.target.value);
                  setSelected(new Set());
                  setPage(0);
                }}
              />
              <Select
                id={filterId}
                label={t('admin.registrations.filter')}
                value={assignment}
                options={FILTERS.map((filter) => ({
                  value: filter,
                  label: t(`admin.registrations.filters.${filter}`),
                }))}
                onChange={(changed) => {
                  setAssignment(parseFilter(changed.target.value));
                  setSelected(new Set());
                  setPage(0);
                }}
              />
            </div>
            <div
              className="admin-toolbar admin-toolbar--wrap"
              role="group"
              aria-label={t('admin.registrations.bulk.label')}
            >
              <Button
                variant="secondary"
                onClick={() => {
                  setSelected(new Set(visible.map((registration) => registration.id)));
                }}
              >
                {t('admin.registrations.bulk.selectPage')}
              </Button>
              <span className="admin-count">
                {t('admin.registrations.bulk.selected', { count: selected.size })}
              </span>
              <Select
                id={bulkId}
                label={t('admin.registrations.bulk.status')}
                value={bulkStatus}
                options={(['ok', 'DNS', 'DNF', 'DSQ'] as const).map((status) => ({
                  value: status,
                  label: t(`enums.participationStatuses.${status}`),
                }))}
                onChange={(changed) => {
                  setBulkStatus(changed.target.value as ParticipationStatus);
                }}
              />
              <Button
                disabled={busy || selected.size === 0}
                onClick={() => {
                  void applyBulkStatus();
                }}
              >
                {t('admin.registrations.bulk.apply')}
              </Button>
              <Button
                variant="secondary"
                disabled={selected.size === 0}
                onClick={() => {
                  setSelected(new Set());
                }}
              >
                {t('admin.registrations.bulk.clear')}
              </Button>
            </div>
            <p role="status" className="admin-count">
              {t('admin.registrations.count', { count: all.length, shown: rows.length })}
            </p>
            <Table
              caption={t('admin.registrations.caption')}
              captionHidden
              columns={columns}
              rows={visible}
              getRowKey={(r) => r.id}
              sort={sort}
              manualSort
              onSortChange={(next) => {
                setSort(next);
                setPage(0);
              }}
              emptyMessage={
                all.length === 0 ? (
                  <EmptyState title={t('admin.registrations.empty')} />
                ) : (
                  t('admin.registrations.noMatch')
                )
              }
            />
            {pageCount > 1 ? (
              <nav className="admin-pager" aria-label={t('admin.registrations.pagerLabel')}>
                <Button
                  variant="secondary"
                  disabled={currentPage === 0}
                  onClick={() => {
                    setPage(currentPage - 1);
                  }}
                >
                  {t('admin.registrations.previousPage')}
                </Button>
                <span aria-current="page">
                  {t('admin.registrations.pageOf', {
                    page: format.number(currentPage + 1),
                    pages: format.number(pageCount),
                  })}
                </span>
                <Button
                  variant="secondary"
                  disabled={currentPage >= pageCount - 1}
                  onClick={() => {
                    setPage(currentPage + 1);
                  }}
                >
                  {t('admin.registrations.nextPage')}
                </Button>
              </nav>
            ) : null}
          </>
        )}
      </LoadBoundary>

      {dialog === null ? null : (
        <RegistrationDialog
          eventId={event.id}
          {...(dialog.registration === undefined ? {} : { registration: dialog.registration })}
          {...(dialog.late === true ? { late: lateStart } : {})}
          registrations={registrations ?? []}
          onClose={() => {
            setDialog(null);
          }}
          onSaved={(saved) => {
            setDialog(null);
            show(t('admin.registrations.saved', { name: fullName(saved) }));
            void Promise.all([reload(), refresh()]);
          }}
        />
      )}

      {importing ? (
        <ImportDialog
          eventId={event.id}
          onClose={() => {
            setImporting(false);
          }}
          onImported={() => {
            void Promise.all([reload(), refresh()]);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        title={t('admin.registrations.deleteTitle', {
          name: deleting === null ? '' : fullName(deleting.registration),
        })}
        confirmLabel={t('common.delete')}
        danger
        onConfirm={() => {
          void confirmDelete();
        }}
        onCancel={() => {
          setDeleting(null);
        }}
      >
        <p>{t('admin.registrations.deleteBody', { count: deleting?.timeRecordCount ?? 0 })}</p>
        <p>{t('admin.registrations.deletePrivacy')}</p>
      </ConfirmDialog>
    </div>
  );
}
