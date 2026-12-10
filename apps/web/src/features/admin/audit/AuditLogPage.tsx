import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useApi, type AuditLogEntry, type AuditLogQuery } from '../../../api';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { Dialog } from '../../../components/Dialog';
import { EmptyState } from '../../../components/EmptyState';
import { Select } from '../../../components/Select';
import { SkeletonRows } from '../../../components/Skeleton';
import { Table, type TableColumn } from '../../../components/Table';
import { TextField } from '../../../components/TextField';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { describeError, useI18n } from '../../../i18n';
import './audit.css';

/** Entries per request; the API caps `limit` at 500. */
export const AUDIT_PAGE_SIZE = 100;

/** The filter form. Dates are `YYYY-MM-DD` as `<input type="date">` gives them. */
interface Filters {
  entity: string;
  action: string;
  userId: string;
  from: string;
  to: string;
  q: string;
}

const EMPTY_FILTERS: Filters = {
  entity: '',
  action: '',
  userId: '',
  from: '',
  to: '',
  q: '',
};

function sameFilters(a: Filters, b: Filters): boolean {
  return (Object.keys(EMPTY_FILTERS) as (keyof Filters)[]).every((key) => a[key] === b[key]);
}

/** Start (or end) of the chosen local day as epoch ms; undefined for an empty or invalid date. */
function dayBoundary(value: string, endOfDay: boolean): number | undefined {
  if (value === '') return undefined;
  const time = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00'}`).getTime();
  return Number.isNaN(time) ? undefined : time;
}

/** The API query for a filter form and a page offset; blank fields are left out. */
export function auditQuery(filters: Filters, offset: number): AuditLogQuery {
  const trimmed = (value: string): string => value.trim();
  const from = dayBoundary(filters.from, false);
  const to = dayBoundary(filters.to, true);
  return {
    limit: AUDIT_PAGE_SIZE,
    offset,
    ...(trimmed(filters.entity) !== '' ? { entity: trimmed(filters.entity) } : {}),
    ...(trimmed(filters.action) !== '' ? { action: trimmed(filters.action) } : {}),
    ...(filters.userId !== '' ? { userId: filters.userId } : {}),
    ...(from !== undefined ? { from } : {}),
    ...(to !== undefined ? { to } : {}),
    ...(trimmed(filters.q) !== '' ? { q: trimmed(filters.q) } : {}),
  };
}

function detailsText(entry: AuditLogEntry): string {
  const value = entry.details ?? entry.previousValue;
  if (value === undefined) return '—';
  try {
    const text = JSON.stringify(value);
    return text.length > 160 ? `${text.slice(0, 157)}…` : text;
  } catch {
    return '—';
  }
}

/**
 * `/admin/audit`: the read-only audit trail of authentication events and administrative changes
 * (Req 12.7). Entries can be filtered by entity, action, user, day and free text; opening one
 * shows the full details and the previous value. Administrators only; the server enforces the
 * same rule.
 */
export default function AuditLogPage() {
  const { t, format } = useI18n();
  const api = useApi();
  const headingId = useId();
  usePageTitle(t('admin.audit.title'));

  const [entries, setEntries] = useState<AuditLogEntry[] | null>(null);
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [draft, setDraft] = useState<Filters>(EMPTY_FILTERS);
  const [applied, setApplied] = useState<Filters>(EMPTY_FILTERS);
  const [selected, setSelected] = useState<AuditLogEntry | null>(null);

  useEffect(() => {
    let active = true;
    void api.users
      .list()
      .then((users) => {
        if (active) setNames(new Map(users.map((user) => [user.id, user.displayName])));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [api]);

  const load = useCallback(
    async (offset: number, filters: Filters) => {
      setBusy(true);
      setError(undefined);
      try {
        const page = await api.users.auditLog(auditQuery(filters, offset));
        setEntries((current) => (offset === 0 ? page : [...(current ?? []), ...page]));
        setHasMore(page.length === AUDIT_PAGE_SIZE);
      } catch (failure) {
        setError(describeError(t, failure));
      } finally {
        setBusy(false);
      }
    },
    [api, t],
  );

  useEffect(() => {
    void load(0, applied);
  }, [load, applied]);

  const show = (filters: Filters) => {
    setEntries(null);
    if (sameFilters(filters, applied)) void load(0, filters);
    else setApplied(filters);
  };

  const userOptions = useMemo(
    () =>
      [...names.entries()]
        .map(([value, label]) => ({ value, label }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [names],
  );

  const columns: TableColumn<AuditLogEntry>[] = useMemo(
    () => [
      {
        key: 'changedAt',
        header: t('admin.audit.time'),
        sortValue: (entry) => entry.changedAt,
        cell: (entry) => format.dateTime(entry.changedAt),
      },
      {
        key: 'user',
        header: t('admin.audit.user'),
        sortValue: (entry) => names.get(entry.userId ?? '') ?? '',
        cell: (entry) =>
          entry.userId === undefined
            ? '—'
            : (names.get(entry.userId) ?? t('admin.audit.unknownUser')),
      },
      {
        key: 'action',
        header: t('admin.audit.action'),
        sortValue: (entry) => entry.action,
        cell: (entry) => <code>{entry.action}</code>,
      },
      {
        key: 'entity',
        header: t('admin.audit.entity'),
        sortValue: (entry) => `${entry.entity} ${entry.entityId}`,
        cell: (entry) => (
          <code title={entry.entityId}>
            {entry.entity}: {entry.entityId}
          </code>
        ),
      },
      {
        key: 'details',
        header: t('admin.audit.details'),
        cell: (entry) => <code className="admin-audit__details">{detailsText(entry)}</code>,
      },
      {
        key: 'open',
        header: t('admin.audit.open'),
        cell: (entry) => (
          <Button
            variant="secondary"
            aria-label={t('admin.audit.openEntry', { action: entry.action })}
            onClick={() => {
              setSelected(entry);
            }}
          >
            {t('admin.audit.open')}
          </Button>
        ),
      },
    ],
    [format, names, t],
  );

  const json = (value: unknown): string => {
    if (value === undefined) return t('admin.audit.noValue');
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return t('admin.audit.noValue');
    }
  };

  return (
    <div className="stack">
      <h1>{t('admin.audit.title')}</h1>
      <p>{t('admin.audit.intro')}</p>
      {error !== undefined ? <Alert variant="error">{error}</Alert> : null}

      <form
        className="admin-inline-form"
        aria-label={t('admin.audit.filter.label')}
        onSubmit={(event) => {
          event.preventDefault();
          show(draft);
        }}
      >
        <TextField
          label={t('admin.audit.filter.entity')}
          value={draft.entity}
          onChange={(event) => {
            setDraft({ ...draft, entity: event.target.value });
          }}
        />
        <TextField
          label={t('admin.audit.filter.action')}
          value={draft.action}
          onChange={(event) => {
            setDraft({ ...draft, action: event.target.value });
          }}
        />
        <Select
          label={t('admin.audit.filter.user')}
          placeholder={t('admin.audit.filter.allUsers')}
          options={userOptions}
          value={draft.userId}
          onChange={(event) => {
            setDraft({ ...draft, userId: event.target.value });
          }}
        />
        <TextField
          type="date"
          label={t('admin.audit.filter.from')}
          value={draft.from}
          onChange={(event) => {
            setDraft({ ...draft, from: event.target.value });
          }}
        />
        <TextField
          type="date"
          label={t('admin.audit.filter.to')}
          value={draft.to}
          onChange={(event) => {
            setDraft({ ...draft, to: event.target.value });
          }}
        />
        <TextField
          label={t('admin.audit.filter.search')}
          hint={t('admin.audit.filter.searchHint')}
          value={draft.q}
          onChange={(event) => {
            setDraft({ ...draft, q: event.target.value });
          }}
        />
        <Button type="submit" disabled={busy}>
          {t('admin.audit.filter.apply')}
        </Button>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            setDraft(EMPTY_FILTERS);
            show(EMPTY_FILTERS);
          }}
        >
          {t('admin.audit.filter.reset')}
        </Button>
      </form>

      <section className="stack" aria-labelledby={headingId}>
        <h2 id={headingId} className="visually-hidden">
          {t('admin.audit.title')}
        </h2>
        {entries === null && error === undefined ? (
          <SkeletonRows rows={5} />
        ) : (
          <Table
            caption={t('admin.audit.title')}
            captionHidden
            columns={columns}
            rows={entries ?? []}
            getRowKey={(entry) => entry.id}
            defaultSort={{ key: 'changedAt', direction: 'descending' }}
            emptyMessage={<EmptyState title={t('admin.audit.empty')} />}
          />
        )}
        {hasMore ? (
          <div>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => {
                void load(entries?.length ?? 0, applied);
              }}
            >
              {t('admin.audit.loadMore')}
            </Button>
          </div>
        ) : null}
      </section>

      <Dialog
        open={selected !== null}
        title={t('admin.audit.entryTitle')}
        drawer
        onClose={() => {
          setSelected(null);
        }}
      >
        {selected === null ? null : (
          <div className="stack">
            <dl className="admin-audit__facts">
              <dt>{t('admin.audit.time')}</dt>
              <dd>{format.dateTime(selected.changedAt)}</dd>
              <dt>{t('admin.audit.user')}</dt>
              <dd>
                {selected.userId === undefined
                  ? '—'
                  : (names.get(selected.userId) ?? t('admin.audit.unknownUser'))}
              </dd>
              <dt>{t('admin.audit.action')}</dt>
              <dd>
                <code>{selected.action}</code>
              </dd>
              <dt>{t('admin.audit.entity')}</dt>
              <dd>
                <code>
                  {selected.entity}: {selected.entityId}
                </code>
              </dd>
            </dl>
            <h3>{t('admin.audit.details')}</h3>
            <pre className="admin-audit__json">{json(selected.details)}</pre>
            <h3>{t('admin.audit.previousValue')}</h3>
            <pre className="admin-audit__json">{json(selected.previousValue)}</pre>
          </div>
        )}
      </Dialog>
    </div>
  );
}
