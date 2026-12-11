/**
 * The big-display scoreboard (roadmap 2.6): the published rankings, first finishers first, in
 * type that fills a venue screen. It is read-only — the stream only asks for a fresh copy of
 * the results, and the 20-second poll of `useResults` covers a stream that cannot open (no
 * session or no grant for the event on this browser).
 */
import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { isApiError } from '../../api';
import { Alert, Button, Checkbox, EmptyState, Loading, Select } from '../../components';
import { usePageTitle } from '../../hooks/usePageTitle';
import { describeError, useI18n } from '../../i18n';
import { setOutdoorMode } from '../../theme/display-mode';
import { AccessPasswordForm } from '../results/AccessPasswordForm';
import { ResultsTable } from '../results/ResultsTable';
import '../results/results.css';
import { RESULTS_REFRESH_MS, useResults, type ResultsView } from '../results/use-results';
import { useDeviceSettings } from '../timekeeping/settings';
import './scoreboard.css';
import { topRanked } from './top-results';
import { useScoreboardStream } from './use-scoreboard-stream';

const AGE_GROUP_PARAM = 'ageGroup';

type Published = Extract<ResultsView, { kind: 'published' }>;

export default function ScoreboardPage() {
  const { eventId = '' } = useParams();
  const { t, locale, format } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const ageGroupParam = searchParams.get(AGE_GROUP_PARAM) || undefined;
  const { view, refreshing, reload } = useResults(eventId, ageGroupParam, locale);
  const stream = useScoreboardStream(eventId, reload);
  const rootRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const device = useDeviceSettings();

  // The device setting of the timekeeping view governs the display here too; leaving the
  // scoreboard ends outdoor mode for the document, as leaving timekeeping does.
  useEffect(() => {
    setOutdoorMode(device.settings.outdoor);
    return () => {
      setOutdoorMode(false);
    };
  }, [device.settings.outdoor]);

  useEffect(() => {
    const changed = () => {
      setFullscreen(document.fullscreenElement === rootRef.current);
    };
    document.addEventListener('fullscreenchange', changed);
    return () => {
      document.removeEventListener('fullscreenchange', changed);
    };
  }, []);

  // While nothing is published there is no poll in `useResults`; the board checks again by
  // itself, so publishing on another screen opens it without a manual reload. A stream with
  // a grant hears the publish at once.
  useEffect(() => {
    if (view.kind === 'published' || view.kind === 'password' || view.kind === 'loading') {
      return undefined;
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') reload();
    }, RESULTS_REFRESH_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [view.kind, reload]);

  const title =
    view.kind === 'published'
      ? t('scoreboard.titleWithEvent', { name: view.data.event.name })
      : t('scoreboard.title');
  usePageTitle(title);

  const selectAgeGroup = (id: string) => {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (id === '') next.delete(AGE_GROUP_PARAM);
        else next.set(AGE_GROUP_PARAM, id);
        return next;
      },
      { replace: true },
    );
  };

  const toggleFullscreen = () => {
    const root = rootRef.current;
    if (root === null) return;
    if (document.fullscreenElement === root) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void root.requestFullscreen?.().catch(() => undefined);
    }
  };

  const liveText =
    stream === 'open'
      ? t('scoreboard.live')
      : stream === 'connecting'
        ? t('scoreboard.connecting')
        : t('scoreboard.reconnecting');

  return (
    <div className="scoreboard" ref={rootRef}>
      <header className="scoreboard__head">
        <div>
          <h1 className="scoreboard__title">{title}</h1>
          {view.kind === 'published' ? (
            <p className="scoreboard__meta">
              <time dateTime={view.data.event.date}>{format.isoDate(view.data.event.date)}</time>
              {view.data.event.location === '' ? null : <span>{view.data.event.location}</span>}
              <span role="status">
                <span
                  className={`scoreboard__live${stream === 'lost' ? ' scoreboard__live--lost' : ''}`}
                >
                  {liveText}
                </span>
              </span>
            </p>
          ) : null}
        </div>
      </header>

      <div className="scoreboard__controls no-print">
        {view.kind === 'published' && view.data.ageGroups.length > 0 ? (
          <Select
            label={t('scoreboard.filterLabel')}
            placeholder={t('scoreboard.filterAll')}
            options={view.data.ageGroups.map((group) => ({
              value: group.id,
              label: group.name,
            }))}
            value={
              view.ageGroupId === undefined
                ? ''
                : view.data.ageGroups.some((group) => group.id === view.ageGroupId)
                  ? view.ageGroupId
                  : ''
            }
            onChange={(changed) => {
              selectAgeGroup(changed.target.value);
            }}
          />
        ) : (
          <span />
        )}
        <div className="scoreboard__tools">
          <Checkbox
            label={t('scoreboard.outdoor')}
            checked={device.settings.outdoor}
            onChange={(changed) => {
              device.update({ outdoor: changed.target.checked });
            }}
          />
          <Button variant="secondary" onClick={reload} aria-disabled={refreshing || undefined}>
            {t('results.checkAgain')}
          </Button>
          <Button variant="secondary" onClick={toggleFullscreen} aria-pressed={fullscreen}>
            {fullscreen ? t('scoreboard.exitFullscreen') : t('scoreboard.fullscreen')}
          </Button>
        </div>
      </div>

      {view.kind === 'loading' ? <Loading label={t('scoreboard.loading')} /> : null}

      {view.kind === 'error' ? (
        <Alert variant="error" title={t('scoreboard.loadFailed')}>
          <p>
            {isApiError(view.error) && view.error.status === 404
              ? t('scoreboard.eventNotFound')
              : describeError(t, view.error)}
          </p>
          <Button variant="secondary" onClick={reload}>
            {t('common.retry')}
          </Button>
        </Alert>
      ) : null}

      {view.kind === 'not_published' ? (
        <Alert title={t('scoreboard.notPublishedTitle')}>
          <p>{t('scoreboard.notPublished')}</p>
        </Alert>
      ) : null}

      {view.kind === 'password' ? (
        <AccessPasswordForm eventId={eventId} onGranted={reload} />
      ) : null}

      {view.kind === 'published' ? <Board view={view} refreshing={refreshing} /> : null}
    </div>
  );
}

function Board({ view, refreshing }: { view: Published; refreshing: boolean }) {
  const { t } = useI18n();
  const { event, ageGroups, results } = view.data;
  const shownGroup = ageGroups.find((group) => group.id === view.ageGroupId);
  const ranked = topRanked(results, shownGroup !== undefined);

  return (
    <>
      <h2 className="scoreboard__heading">
        {shownGroup === undefined
          ? t('scoreboard.topHeading', { count: ranked.shown.length })
          : shownGroup.name}
      </h2>
      <p className="scoreboard__count" role="status">
        {t('scoreboard.count', {
          count: ranked.total,
          shown: ranked.shown.length,
          total: ranked.total,
        })}
      </p>
      {ranked.shown.length === 0 ? (
        <EmptyState title={t('scoreboard.empty')} hint={t('scoreboard.emptyHint')} />
      ) : (
        <div className="scoreboard__table">
          <ResultsTable
            caption={
              shownGroup === undefined
                ? t('scoreboard.caption', { name: event.name })
                : t('scoreboard.captionInGroup', { name: event.name, ageGroup: shownGroup.name })
            }
            lines={ranked.shown}
            inAgeGroup={shownGroup !== undefined}
            certificates={false}
            busyIds={new Set()}
            onCertificate={() => undefined}
            refreshing={refreshing}
          />
        </div>
      )}
      {ranked.hidden > 0 ? (
        <p className="scoreboard__more">{t('scoreboard.more', { count: ranked.hidden })}</p>
      ) : null}
    </>
  );
}
