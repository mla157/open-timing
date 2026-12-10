import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useApi, type SeriesScoring, type SeriesSummary } from '../../../api';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { EmptyState } from '../../../components/EmptyState';
import { Select } from '../../../components/Select';
import { SkeletonRows } from '../../../components/Skeleton';
import { Table, type TableColumn } from '../../../components/Table';
import { TextField } from '../../../components/TextField';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { describeError, useI18n } from '../../../i18n';
import { LoadBoundary, useLoad } from '../lib/use-load';

/**
 * `/admin/series`: the championship series of the organizer (roadmap 3.1). Series aggregate the
 * results of several events; see `docs/spec/series-ranking.md`.
 */
export default function SeriesPage() {
  const { t } = useI18n();
  const api = useApi();
  const navigate = useNavigate();
  usePageTitle(t('admin.series.title'));
  const { state, reload } = useLoad('series', () => api.series.list());

  const columns: TableColumn<SeriesSummary>[] = [
    {
      key: 'name',
      header: t('admin.series.list.name'),
      rowHeader: true,
      sortValue: (series) => series.name,
      cell: (series) => (
        <Link to={`/admin/series/${encodeURIComponent(series.id)}`}>{series.name}</Link>
      ),
    },
    {
      key: 'scoring',
      header: t('admin.series.list.scoring'),
      sortValue: (series) => series.scoring,
      cell: (series) =>
        series.scoring === 'best_of'
          ? t('admin.series.scoring.bestOfCount', { count: series.bestOf ?? 0 })
          : t('admin.series.scoring.sum'),
    },
    {
      key: 'eventCount',
      header: t('admin.series.list.events'),
      align: 'end',
      sortValue: (series) => series.eventCount,
      cell: (series) => series.eventCount,
    },
  ];

  return (
    <div className="stack">
      <h1>{t('admin.series.title')}</h1>
      <p>{t('admin.series.intro')}</p>

      <CreateSeries
        onCreated={(id) => {
          navigate(`/admin/series/${encodeURIComponent(id)}`);
        }}
      />

      <section className="stack">
        <h2>{t('admin.series.list.heading')}</h2>
        <LoadBoundary
          state={state}
          onRetry={() => void reload()}
          skeleton={<SkeletonRows rows={3} />}
        >
          {(series) => (
            <Table
              caption={t('admin.series.list.caption')}
              captionHidden
              columns={columns}
              rows={series}
              getRowKey={(s) => s.id}
              defaultSort={{ key: 'name', direction: 'ascending' }}
              emptyMessage={<EmptyState title={t('admin.series.list.empty')} />}
            />
          )}
        </LoadBoundary>
      </section>
    </div>
  );
}

/** The most compact way to start a series; everything else is edited on its page. */
function CreateSeries({ onCreated }: { onCreated: (id: string) => void }) {
  const { t } = useI18n();
  const api = useApi();
  const headingId = useId();
  const [name, setName] = useState('');
  const [scoring, setScoring] = useState<SeriesScoring>('sum');
  const [bestOf, setBestOf] = useState('1');
  const [minEvents, setMinEvents] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const submit = async (submitted: FormEvent) => {
    submitted.preventDefault();
    setError(undefined);
    setBusy(true);
    try {
      const series = await api.series.create({
        name: name.trim(),
        scoring,
        ...(scoring === 'best_of' ? { bestOf: Number(bestOf) } : {}),
        minEvents: Number(minEvents),
      });
      onCreated(series.id);
    } catch (failure) {
      setError(describeError(t, failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="stack" aria-labelledby={headingId}>
      <h2 id={headingId}>{t('admin.series.create.heading')}</h2>
      {error !== undefined ? <Alert variant="error">{error}</Alert> : null}
      <form
        className="stack"
        noValidate
        onSubmit={(submitted) => {
          void submit(submitted);
        }}
      >
        <TextField
          label={t('admin.series.create.name')}
          value={name}
          required
          maxLength={200}
          onChange={(changed) => {
            setName(changed.target.value);
          }}
        />
        <Select
          label={t('admin.series.create.scoring')}
          value={scoring}
          options={[
            { value: 'sum', label: t('admin.series.scoring.sum') },
            { value: 'best_of', label: t('admin.series.scoring.bestOf') },
          ]}
          onChange={(changed) => {
            setScoring(changed.target.value as SeriesScoring);
          }}
        />
        {scoring === 'best_of' ? (
          <TextField
            label={t('admin.series.create.bestOfCount')}
            type="number"
            min={1}
            max={100}
            value={bestOf}
            onChange={(changed) => {
              setBestOf(changed.target.value);
            }}
          />
        ) : null}
        <TextField
          label={t('admin.series.create.minEvents')}
          type="number"
          min={1}
          max={100}
          value={minEvents}
          onChange={(changed) => {
            setMinEvents(changed.target.value);
          }}
        />
        <div>
          <Button type="submit" disabled={busy || name.trim() === ''}>
            {t('admin.series.create.submit')}
          </Button>
        </div>
      </form>
    </section>
  );
}
