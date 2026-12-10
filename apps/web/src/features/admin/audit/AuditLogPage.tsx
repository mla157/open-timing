import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { useApi, type AuditLogEntry } from '../../../api';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { EmptyState } from '../../../components/EmptyState';
import { SkeletonRows } from '../../../components/Skeleton';
import { Table, type TableColumn } from '../../../components/Table';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { describeError, useI18n } from '../../../i18n';
import './audit.css';

/** Entries per request; the API caps `limit` at 500. */
export const AUDIT_PAGE_SIZE = 100;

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
 * (Req 12.7). Administrators only; the server enforces the same rule.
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
    async (offset: number) => {
      setBusy(true);
      setError(undefined);
      try {
        const page = await api.users.auditLog({ limit: AUDIT_PAGE_SIZE, offset });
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
    void load(0);
  }, [load]);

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
    ],
    [format, names, t],
  );

  return (
    <div className="stack">
      <h1>{t('admin.audit.title')}</h1>
      <p>{t('admin.audit.intro')}</p>
      {error !== undefined ? <Alert variant="error">{error}</Alert> : null}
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
                void load(entries?.length ?? 0);
              }}
            >
              {t('admin.audit.loadMore')}
            </Button>
          </div>
        ) : null}
      </section>
    </div>
  );
}
