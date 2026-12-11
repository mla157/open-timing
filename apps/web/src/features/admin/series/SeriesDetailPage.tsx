import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  useApi,
  type EventView,
  type SeriesDetail,
  type SeriesRow,
  type SeriesScoring,
} from '../../../api';
import { Button, LinkButton } from '../../../components/Button';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { CopyButton } from '../../../components/CopyButton';
import { EmptyState } from '../../../components/EmptyState';
import { Select } from '../../../components/Select';
import { SkeletonRows } from '../../../components/Skeleton';
import { Table, type TableColumn } from '../../../components/Table';
import { TextField } from '../../../components/TextField';
import { usePageTitle } from '../../../hooks/usePageTitle';
import { describeError, useI18n } from '../../../i18n';
import { useNotice } from '../lib/notice';
import { LoadBoundary, useLoad } from '../lib/use-load';
import './series.css';

/**
 * `/admin/series/:seriesId`: settings, events and the aggregated ranking of one series
 * (roadmap 3.1, `docs/spec/series-ranking.md`).
 */
export default function SeriesDetailPage() {
  const { t, locale } = useI18n();
  const api = useApi();
  const navigate = useNavigate();
  const { seriesId = '' } = useParams();
  usePageTitle(t('admin.series.title'));
  const { notice, show } = useNotice();
  const [deleteAsk, setDeleteAsk] = useState(false);
  const { state, reload } = useLoad(`series:${seriesId}:${locale}`, () =>
    api.series.get(seriesId, locale),
  );
  const eventsState = useLoad('events', () => api.events.list());

  return (
    <div className="stack">
      <p>
        <Link to="/admin/series">{t('admin.series.detail.back')}</Link>
      </p>
      {notice}
      <LoadBoundary
        state={state}
        onRetry={() => void reload()}
        skeleton={<SkeletonRows rows={4} />}
      >
        {(detail) => (
          <>
            <h1>{detail.series.name}</h1>
            <SeriesSettings
              detail={detail}
              onSaved={async (message) => {
                show(message);
                await reload();
              }}
              onError={(error) => {
                show(describeError(t, error), { variant: 'error' });
              }}
            />
            <LoadBoundary
              state={eventsState.state}
              onRetry={() => void eventsState.reload()}
              skeleton={<SkeletonRows rows={2} />}
            >
              {(events) => (
                <SeriesEvents
                  detail={detail}
                  events={events}
                  onChanged={async (message) => {
                    show(message);
                    await reload();
                  }}
                  onError={(error) => {
                    show(describeError(t, error), { variant: 'error' });
                  }}
                />
              )}
            </LoadBoundary>
            <SeriesRanking detail={detail} />
            <section className="stack" aria-label={t('admin.series.detail.publicStandings')}>
              <h2>{t('admin.series.detail.publicStandings')}</h2>
              <p>{t('admin.series.detail.publicHint')}</p>
              <div className="admin-toolbar admin-toolbar--wrap">
                <LinkButton
                  variant="secondary"
                  to={`/series/${encodeURIComponent(detail.series.id)}`}
                >
                  {t('admin.series.detail.openPublic')}
                </LinkButton>
                <CopyButton
                  value={`${window.location.origin}/series/${encodeURIComponent(detail.series.id)}`}
                />
              </div>
            </section>
            <section className="stack">
              <Button variant="danger" onClick={() => setDeleteAsk(true)}>
                {t('admin.series.detail.delete')}
              </Button>
            </section>
            <ConfirmDialog
              open={deleteAsk}
              title={t('admin.series.detail.delete')}
              confirmLabel={t('admin.series.detail.delete')}
              danger
              onCancel={() => setDeleteAsk(false)}
              onConfirm={() => {
                setDeleteAsk(false);
                void api.series
                  .remove(seriesId)
                  .then(() => navigate('/admin/series'))
                  .catch((error: unknown) => {
                    show(describeError(t, error), { variant: 'error' });
                  });
              }}
            >
              <p>{t('admin.series.detail.deleteAsk', { name: detail.series.name })}</p>
            </ConfirmDialog>
          </>
        )}
      </LoadBoundary>
    </div>
  );
}

function SeriesSettings({
  detail,
  onSaved,
  onError,
}: {
  detail: SeriesDetail;
  onSaved: (message: string) => Promise<void>;
  onError: (error: unknown) => void;
}) {
  const { t } = useI18n();
  const api = useApi();
  const headingId = useId();
  const [name, setName] = useState(detail.series.name);
  const [scoring, setScoring] = useState<SeriesScoring>(detail.series.scoring);
  const [bestOf, setBestOf] = useState(String(detail.series.bestOf ?? 1));
  const [minEvents, setMinEvents] = useState(String(detail.series.minEvents));
  const [busy, setBusy] = useState(false);

  const submit = async (submitted: FormEvent) => {
    submitted.preventDefault();
    setBusy(true);
    try {
      await api.series.update(detail.series.id, {
        name: name.trim(),
        scoring,
        ...(scoring === 'best_of' ? { bestOf: Number(bestOf) } : {}),
        minEvents: Number(minEvents),
      });
      await onSaved(t('admin.series.detail.saved'));
    } catch (error) {
      onError(error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="stack" aria-labelledby={headingId}>
      <h2 id={headingId}>{t('admin.series.detail.settings')}</h2>
      <p>{t('admin.series.detail.settingsHint')}</p>
      <form
        className="stack"
        noValidate
        onSubmit={(submitted) => {
          void submit(submitted);
        }}
      >
        <TextField
          label={t('admin.series.detail.name')}
          value={name}
          required
          maxLength={200}
          onChange={(changed) => {
            setName(changed.target.value);
          }}
        />
        <Select
          label={t('admin.series.detail.scoring')}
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
            label={t('admin.series.detail.bestOfCount')}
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
          label={t('admin.series.detail.minEvents')}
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
            {t('admin.series.detail.save')}
          </Button>
        </div>
      </form>
    </section>
  );
}

function SeriesEvents({
  detail,
  events,
  onChanged,
  onError,
}: {
  detail: SeriesDetail;
  events: readonly EventView[];
  onChanged: (message: string) => Promise<void>;
  onError: (error: unknown) => void;
}) {
  const { t } = useI18n();
  const api = useApi();
  const headingId = useId();
  const [selected, setSelected] = useState('');
  const [busy, setBusy] = useState(false);
  const inSeries = new Set(detail.events.map((event) => event.id));
  const available = events.filter((event) => !inSeries.has(event.id));

  const run = async (action: () => Promise<void>, message: string): Promise<boolean> => {
    setBusy(true);
    try {
      await action();
      await onChanged(message);
      return true;
    } catch (error) {
      onError(error);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="stack" aria-labelledby={headingId}>
      <h2 id={headingId}>{t('admin.series.detail.events')}</h2>
      <p>{t('admin.series.detail.eventsHint')}</p>
      {detail.events.length === 0 ? (
        <EmptyState title={t('admin.series.detail.noEvents')} />
      ) : (
        <ul className="admin-series-list">
          {detail.events.map((event) => (
            <li key={event.id}>
              <span>
                {event.name} ({event.date})
              </span>{' '}
              <Button
                variant="secondary"
                aria-label={t('admin.series.detail.removeLabel', { name: event.name })}
                disabled={busy}
                onClick={() => {
                  void run(
                    () => api.series.removeEvent(detail.series.id, event.id),
                    t('admin.series.detail.removed'),
                  );
                }}
              >
                {t('admin.series.detail.remove')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {available.length > 0 ? (
        <div className="admin-toolbar admin-toolbar--wrap">
          <Select
            label={t('admin.series.detail.chooseEvent')}
            placeholder={t('admin.series.detail.addPlaceholder')}
            value={selected}
            options={available.map((event) => ({ value: event.id, label: event.name }))}
            onChange={(changed) => {
              setSelected(changed.target.value);
            }}
          />
          <Button
            variant="secondary"
            disabled={busy || selected === ''}
            onClick={() => {
              void run(
                () => api.series.addEvent(detail.series.id, selected),
                t('admin.series.detail.added'),
              ).then((added) => {
                if (added) setSelected('');
              });
            }}
          >
            {t('admin.series.detail.add')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function SeriesRanking({ detail }: { detail: SeriesDetail }) {
  const { t } = useI18n();
  const headingId = useId();
  const { ranking } = detail;
  return (
    <section className="stack" aria-labelledby={headingId}>
      <h2 id={headingId}>{t('admin.series.detail.ranking')}</h2>
      <p>{t('admin.series.detail.rankingHint')}</p>
      <p>{t('admin.series.detail.participants', { count: ranking.participantCount })}</p>
      {ranking.groups.length === 0 ? (
        <EmptyState title={t('admin.series.detail.noParticipants')} />
      ) : (
        ranking.groups.map((group) => {
          const caption = group.ageGroupName ?? t('admin.series.detail.noGroup');
          const columns: TableColumn<SeriesRow>[] = [
            {
              key: 'rank',
              header: t('admin.series.detail.rank'),
              align: 'end',
              cell: (row) => row.rank ?? t('admin.series.detail.noRank'),
            },
            {
              key: 'participant',
              header: t('admin.series.detail.participant'),
              rowHeader: true,
              cell: (row) => `${row.lastName}, ${row.firstName}`,
            },
            ...ranking.events.map((event) => ({
              key: `event:${event.eventId}`,
              header: event.eventName,
              cell: (row: SeriesRow) => {
                const cell = row.cells.find((c) => c.eventId === event.eventId);
                if (cell === undefined) return '–';
                if (cell.status !== 'ok') return cell.status;
                if (cell.elapsed === undefined) return '–';
                return cell.rank === undefined ? cell.elapsed : `${cell.elapsed} (${cell.rank})`;
              },
            })),
            {
              key: 'points',
              header: t('admin.series.detail.points'),
              align: 'end',
              cell: (row) => row.points,
            },
            {
              key: 'scored',
              header: t('admin.series.detail.scored'),
              align: 'end',
              cell: (row) => row.scored,
            },
          ];
          return (
            <div key={caption} className="stack">
              <h3>{caption}</h3>
              <Table
                caption={caption}
                captionHidden
                columns={columns}
                rows={group.rows}
                getRowKey={(row) => row.key}
              />
            </div>
          );
        })
      )}
    </section>
  );
}
