import { useApi, type BackupInfo, type OpsStatus } from '../../../api';
import { Button } from '../../../components/Button';
import { EmptyState } from '../../../components/EmptyState';
import { Table, type TableColumn } from '../../../components/Table';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { useI18n } from '../../../i18n';
import { LoadBoundary, useLoad } from '../lib/use-load';

function formatSize(bytes: number, number: (value: number) => string): string {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${number(value)} ${units[unit]}`;
}

/**
 * `/admin/ops` (administrators only): the running instance at a glance - version, database size,
 * row counts, the last upload of every station and the open live streams.
 */
export default function OpsPage() {
  const { t, format } = useI18n();
  const api = useApi();
  usePageTitle(t('admin.ops.title'));
  const { state, reload } = useLoad('ops', () => api.ops.status());

  const duration = (seconds: number): string => {
    const days = Math.floor(seconds / 86_400);
    const hours = Math.floor((seconds % 86_400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return [
      days > 0 ? `${format.number(days)} ${t('admin.ops.units.day')}` : '',
      hours > 0 ? `${format.number(hours)} ${t('admin.ops.units.hour')}` : '',
      `${format.number(minutes)} ${t('admin.ops.units.minute')}`,
    ]
      .filter(Boolean)
      .join(' ');
  };

  const stationColumns: TableColumn<OpsStatus['stations'][number]>[] = [
    {
      key: 'name',
      header: t('admin.ops.columns.station'),
      rowHeader: true,
      sortValue: (station) => station.name,
      cell: (station) => station.name,
    },
    {
      key: 'event',
      header: t('admin.ops.columns.event'),
      sortValue: (station) => station.eventName,
      cell: (station) => station.eventName,
    },
    {
      key: 'lastUpload',
      header: t('admin.ops.columns.lastUpload'),
      sortValue: (station) => station.lastUploadAt ?? null,
      cell: (station) =>
        station.lastUploadAt === undefined
          ? t('admin.ops.never')
          : format.dateTime(station.lastUploadAt),
    },
  ];

  const backupColumns: TableColumn<BackupInfo>[] = [
    {
      key: 'filename',
      header: t('admin.ops.columns.backup'),
      rowHeader: true,
      cell: (backup) => <code>{backup.filename}</code>,
    },
    {
      key: 'createdAt',
      header: t('admin.ops.columns.createdAt'),
      sortValue: (backup) => backup.createdAt,
      cell: (backup) => format.dateTime(backup.createdAt),
    },
    {
      key: 'format',
      header: t('admin.ops.columns.format'),
      sortValue: (backup) => backup.format,
      cell: (backup) => backup.format,
    },
    {
      key: 'size',
      header: t('admin.ops.columns.size'),
      sortValue: (backup) => backup.sizeBytes,
      cell: (backup) =>
        formatSize(backup.sizeBytes, (value) => format.number(value, { maximumFractionDigits: 1 })),
    },
    {
      key: 'download',
      header: t('admin.common.actions'),
      cell: (backup) => (
        <a
          className="button button--secondary"
          href={api.client.url(`/api/backups/${encodeURIComponent(backup.filename)}`)}
          download={backup.filename}
          aria-label={t('admin.ops.downloadBackup', { filename: backup.filename })}
        >
          {t('common.download')}
        </a>
      ),
    },
  ];

  return (
    <div className="stack">
      <h1>{t('admin.ops.title')}</h1>
      <p>{t('admin.ops.intro')}</p>
      <div className="admin-toolbar">
        <Button variant="secondary" onClick={() => void reload()}>
          {t('admin.ops.reload')}
        </Button>
      </div>
      <LoadBoundary state={state} onRetry={() => void reload()}>
        {(ops) => (
          <>
            <section className="admin-ops-grid" aria-label={t('admin.ops.title')}>
              <article className="admin-ops-card">
                <h2>{t('admin.ops.version')}</h2>
                <p className="admin-ops-value">{ops.version}</p>
              </article>
              <article className="admin-ops-card">
                <h2>{t('admin.ops.uptime')}</h2>
                <p className="admin-ops-value">{duration(ops.uptimeSeconds)}</p>
              </article>
              <article className="admin-ops-card">
                <h2>{t('admin.ops.database')}</h2>
                <p className="admin-ops-value">
                  {t('admin.ops.databaseValue', {
                    dialect: t(`admin.ops.dialects.${ops.database.dialect}`),
                    size: formatSize(ops.database.sizeBytes, (value) =>
                      format.number(value, { maximumFractionDigits: 1 }),
                    ),
                  })}
                </p>
              </article>
              <article className="admin-ops-card">
                <h2>{t('admin.ops.sse')}</h2>
                <p className="admin-ops-value">
                  {ops.sse.subscribers === 0
                    ? t('admin.ops.sseNone')
                    : t('admin.ops.sseValue', { count: format.number(ops.sse.subscribers) })}
                </p>
                {Object.entries(ops.sse.byEvent).map(([eventId, count]) => (
                  <p key={eventId} className="admin-count">
                    {t('admin.ops.ssePerEvent', { eventId, count: format.number(count) })}
                  </p>
                ))}
              </article>
            </section>

            <section className="stack">
              <h2>{t('admin.ops.countsTitle')}</h2>
              <dl className="admin-ops-facts">
                {(Object.keys(ops.counts) as (keyof OpsStatus['counts'])[]).map((key) => (
                  <div key={key} className="admin-ops-fact">
                    <dt>{t(`admin.ops.counts.${key}`)}</dt>
                    <dd>{format.number(ops.counts[key])}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className="stack">
              <h2>{t('admin.ops.stationsTitle')}</h2>
              <p>{t('admin.ops.stationsIntro')}</p>
              <Table
                caption={t('admin.ops.stationsCaption')}
                captionHidden
                columns={stationColumns}
                rows={ops.stations}
                getRowKey={(station) => station.id}
                emptyMessage={<EmptyState title={t('admin.ops.stationsEmpty')} />}
              />
            </section>

            <section className="stack">
              <h2>{t('admin.ops.backupsTitle')}</h2>
              <p>{t('admin.ops.backupsIntro')}</p>
              <Table
                caption={t('admin.ops.backupsCaption')}
                captionHidden
                columns={backupColumns}
                rows={ops.backups}
                getRowKey={(backup) => backup.filename}
                emptyMessage={<EmptyState title={t('admin.ops.backupsEmpty')} />}
              />
            </section>
          </>
        )}
      </LoadBoundary>
    </div>
  );
}
