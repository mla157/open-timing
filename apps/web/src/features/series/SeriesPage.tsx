/**
 * The public standings of a championship series: the same aggregated ranking the organizer
 * sees, reduced by the server to the published events. Unpublished or password-protected
 * events the visitor cannot access simply do not appear.
 */
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { isApiError, useApi, type PublicSeriesDetail, type PublicSeriesRow } from '../../api';
import { Alert, Button, EmptyState, Loading, Table, type TableColumn } from '../../components';
import { usePageTitle } from '../../hooks/usePageTitle';
import { describeError, useI18n, type MessageKey } from '../../i18n';
import './series.css';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'not-found' }
  | { kind: 'error'; error: unknown }
  | { kind: 'ready'; data: PublicSeriesDetail };

type DisplayRow = PublicSeriesRow & { id: string };

export default function SeriesPage() {
  const { seriesId = '' } = useParams();
  const { t, locale } = useI18n();
  const api = useApi();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [attempts, setAttempts] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: 'loading' });
    api.public.series(seriesId, locale, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setState({ kind: 'ready', data });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        setState(
          isApiError(error) && error.status === 404
            ? { kind: 'not-found' }
            : { kind: 'error', error },
        );
      },
    );
    return () => {
      controller.abort();
    };
  }, [api, seriesId, locale, attempts]);

  const title = state.kind === 'ready' ? state.data.series.name : t('series.title');
  usePageTitle(state.kind === 'ready' ? `${t('series.title')} – ${title}` : title);

  return (
    <div className="public-series stack">
      <h1>{title}</h1>

      {state.kind === 'loading' ? <Loading label={t('series.loading')} /> : null}

      {state.kind === 'not-found' ? (
        <Alert variant="warning" title={t('series.notFoundTitle')}>
          <p>{t('series.notFound')}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setAttempts((count) => count + 1);
            }}
          >
            {t('results.checkAgain')}
          </Button>
        </Alert>
      ) : null}

      {state.kind === 'error' ? (
        <Alert variant="error" title={t('series.loadFailed')}>
          <p>{describeError(t, state.error)}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setAttempts((count) => count + 1);
            }}
          >
            {t('common.retry')}
          </Button>
        </Alert>
      ) : null}

      {state.kind === 'ready' ? <Standings data={state.data} /> : null}
    </div>
  );
}

function Standings({ data }: { data: PublicSeriesDetail }) {
  const { t, format } = useI18n();
  const { series, events, ranking } = data;

  return (
    <>
      <p>
        {series.scoring === 'sum'
          ? t('series.scoringSum')
          : t('series.scoringBestOf', { count: series.bestOf ?? 0 })}{' '}
        {series.minEvents > 1 ? t('series.minimum', { count: series.minEvents }) : null}
      </p>
      <p role="status">{t('series.participants', { count: ranking.participantCount })}</p>

      <section className="stack" aria-labelledby="public-series-events-heading">
        <h2 id="public-series-events-heading">{t('series.events')}</h2>
        <p>{t('series.eventsHint')}</p>
        <ul className="public-series__events">
          {events.map((event) => (
            <li key={event.id}>
              <Link to={`/events/${encodeURIComponent(event.id)}/results`}>{event.name}</Link> (
              {format.isoDate(event.date)}
              {event.location === '' ? '' : `, ${event.location}`})
            </li>
          ))}
        </ul>
      </section>

      <section className="stack" aria-labelledby="public-series-ranking-heading">
        <h2 id="public-series-ranking-heading">{t('series.ranking')}</h2>
        {ranking.groups.length === 0 ? (
          <EmptyState title={t('series.noParticipants')} />
        ) : (
          ranking.groups.map((group) => {
            const caption = group.ageGroupName ?? t('series.noGroup');
            const rows: DisplayRow[] = group.rows.map((row, index) => ({
              ...row,
              id: `${row.firstName}|${row.lastName}|${row.points}|${row.scored}|${index}`,
            }));
            const columns: TableColumn<DisplayRow>[] = [
              {
                key: 'rank',
                header: t('series.rank'),
                align: 'end',
                cell: (row) => row.rank ?? t('series.noRank'),
              },
              {
                key: 'participant',
                header: t('series.participant'),
                rowHeader: true,
                cell: (row) => `${row.lastName}, ${row.firstName}`,
              },
              ...ranking.events.map((event) => ({
                key: `event:${event.eventId}`,
                header: event.eventName,
                cell: (row: DisplayRow) => {
                  const cell = row.cells.find((c) => c.eventId === event.eventId);
                  if (cell === undefined) return '–';
                  if (cell.status !== 'ok') {
                    return t(`enums.resultStatuses.${cell.status}` as MessageKey);
                  }
                  if (cell.elapsed === undefined) return '–';
                  return cell.rank === undefined ? cell.elapsed : `${cell.elapsed} (${cell.rank})`;
                },
              })),
              {
                key: 'points',
                header: t('series.points'),
                align: 'end',
                cell: (row) => row.points,
              },
              {
                key: 'scored',
                header: t('series.scored'),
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
                  rows={rows}
                  getRowKey={(row) => row.id}
                />
              </div>
            );
          })
        )}
      </section>
    </>
  );
}
