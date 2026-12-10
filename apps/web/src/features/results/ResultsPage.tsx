import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { isApiError, useApi, type PublicResultLine } from '../../api';
import { Alert, Button, EmptyState, Loading, Select } from '../../components';
import { usePageTitle } from '../../hooks/usePageTitle';
import { describeError, useI18n } from '../../i18n';
import { AccessPasswordForm } from './AccessPasswordForm';
import { saveDownloadedFile } from './download';
import { ResultsTable } from './ResultsTable';
import { useResults, type ResultsView } from './use-results';
import './results.css';

/** Name of the query parameter that holds the selected age group, e.g. `?ageGroup=ag-m40`. */
const AGE_GROUP_PARAM = 'ageGroup';

type CertificateFeedback =
  { kind: 'done'; name: string } | { kind: 'failed'; name: string; reason: string };

/**
 * The public results page of an event (Req 7.4-7.9, 8, 9, 19.8). It shows, depending on what the
 * server answers: the ranked list with an age group filter and certificate buttons, the
 * "not yet published" notice, or the password prompt.
 */
export default function ResultsPage() {
  const { eventId = '' } = useParams();
  const { t, locale } = useI18n();
  const api = useApi();
  const [searchParams, setSearchParams] = useSearchParams();
  const ageGroupParam = searchParams.get(AGE_GROUP_PARAM) || undefined;
  const { view, refreshing, reload, requirePassword } = useResults(eventId, ageGroupParam, locale);

  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const [feedback, setFeedback] = useState<CertificateFeedback>();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const title =
    view.kind === 'published'
      ? t('results.titleWithEvent', { name: view.data.event.name })
      : t('results.title');
  usePageTitle(title);

  // When the content of the page is swapped for another one (the prompt gives way to the list,
  // an error to the list) the element that had the focus is gone. The heading takes it, so the
  // keyboard and screen reader user continue at the top of the new content.
  const previousKind = useRef<ResultsView['kind']>(view.kind);
  useEffect(() => {
    const before = previousKind.current;
    previousKind.current = view.kind;
    if (before !== 'loading' && before !== view.kind && document.activeElement === document.body) {
      headingRef.current?.focus();
    }
  }, [view.kind]);

  // The button says "checking" and is `aria-disabled` (so that it keeps the focus) while it works.
  const tryAgain = () => {
    if (!refreshing) reload();
  };

  const selectAgeGroup = (id: string) => {
    setFeedback(undefined);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (id === '') next.delete(AGE_GROUP_PARAM);
        else next.set(AGE_GROUP_PARAM, id);
        return next;
      },
      // A filter is a refinement of the page, not a new page: Back leaves the results.
      { replace: true },
    );
  };

  const downloadCertificate = useCallback(
    async (line: PublicResultLine) => {
      setFeedback(undefined);
      setBusyIds((ids) => new Set(ids).add(line.registrationId));
      try {
        const file = await api.public.certificate(eventId, line.registrationId, locale);
        saveDownloadedFile(file, `certificate-${line.registrationId}.pdf`);
        setFeedback({ kind: 'done', name: line.name });
      } catch (error) {
        if (isApiError(error) && error.code === 'access_password_required') {
          // The access ended while the page was open (the organizer changed the password).
          requirePassword();
        } else {
          setFeedback({ kind: 'failed', name: line.name, reason: describeError(t, error) });
        }
      } finally {
        setBusyIds((ids) => {
          const next = new Set(ids);
          next.delete(line.registrationId);
          return next;
        });
      }
    },
    [api, eventId, locale, requirePassword, t],
  );

  return (
    <div className="results stack">
      <h1 ref={headingRef} tabIndex={-1}>
        {title}
      </h1>

      {view.kind === 'loading' ? <Loading label={t('results.loading')} /> : null}

      {view.kind === 'error' ? (
        <Alert variant="error" title={t('results.loadFailed')}>
          <p>
            {isApiError(view.error) && view.error.status === 404
              ? t('results.eventNotFound')
              : describeError(t, view.error)}
          </p>
          <Button variant="secondary" onClick={tryAgain} aria-disabled={refreshing || undefined}>
            {refreshing ? t('results.checking') : t('common.retry')}
          </Button>
        </Alert>
      ) : null}

      {view.kind === 'not_published' ? (
        <Alert title={t('results.notPublishedTitle')}>
          <p>{t('results.notPublished')}</p>
          <Button variant="secondary" onClick={tryAgain} aria-disabled={refreshing || undefined}>
            {refreshing ? t('results.checking') : t('results.checkAgain')}
          </Button>
        </Alert>
      ) : null}

      {view.kind === 'password' ? (
        <AccessPasswordForm eventId={eventId} onGranted={reload} />
      ) : null}

      {view.kind === 'published' ? (
        <PublishedResults
          view={view}
          selectedAgeGroupId={ageGroupParam}
          refreshing={refreshing}
          busyIds={busyIds}
          feedback={feedback}
          onSelectAgeGroup={selectAgeGroup}
          onCertificate={(line) => void downloadCertificate(line)}
        />
      ) : null}
    </div>
  );
}

interface PublishedResultsProps {
  view: Extract<ResultsView, { kind: 'published' }>;
  /** The age group in the address. It may be one that does not exist (an old link). */
  selectedAgeGroupId: string | undefined;
  refreshing: boolean;
  busyIds: ReadonlySet<string>;
  feedback: CertificateFeedback | undefined;
  onSelectAgeGroup: (id: string) => void;
  onCertificate: (line: PublicResultLine) => void;
}

function PublishedResults({
  view,
  selectedAgeGroupId,
  refreshing,
  busyIds,
  feedback,
  onSelectAgeGroup,
  onCertificate,
}: PublishedResultsProps) {
  const { t, format } = useI18n();
  const { event, ageGroups, results } = view.data;

  // The select shows what the visitor chose at once; the list below follows when it arrives.
  const selected = ageGroups.some((group) => group.id === selectedAgeGroupId)
    ? (selectedAgeGroupId ?? '')
    : '';
  const shownGroup = ageGroups.find((group) => group.id === view.ageGroupId);

  const count = shownGroup
    ? t('results.countInGroup', { count: results.length, ageGroup: shownGroup.name })
    : t('results.count', { count: results.length });
  const caption = shownGroup
    ? t('results.captionInGroup', { name: event.name, ageGroup: shownGroup.name })
    : t('results.caption', { name: event.name });

  return (
    <>
      <p className="results__meta">
        <time dateTime={event.date}>{format.isoDate(event.date)}</time>
        {event.location === '' ? null : <span>{` · ${event.location}`}</span>}
      </p>

      {feedback?.kind === 'failed' ? (
        <Alert variant="error">
          {t('results.certificateFailed', { name: feedback.name, reason: feedback.reason })}
        </Alert>
      ) : null}
      <div role="status" className="results__feedback">
        {feedback?.kind === 'done' ? (
          <p>{t('results.certificateDone', { name: feedback.name })}</p>
        ) : null}
      </div>

      {ageGroups.length > 0 ? (
        <div className="results__filter no-print">
          <Select
            label={t('results.filterLabel')}
            placeholder={t('results.filterAll')}
            options={ageGroups.map((group) => ({ value: group.id, label: group.name }))}
            value={selected}
            onChange={(changeEvent) => {
              onSelectAgeGroup(changeEvent.target.value);
            }}
          />
        </div>
      ) : null}

      {/* The count is read out when the list changes (WCAG 4.1.3) and printed with the list. */}
      <p role="status" className="results__count">
        {count}
      </p>

      {results.length === 0 ? (
        <EmptyState
          title={shownGroup ? t('results.emptyInGroup') : t('results.empty')}
          hint={t('results.emptyHint')}
        />
      ) : (
        <ResultsTable
          caption={caption}
          lines={results}
          inAgeGroup={shownGroup !== undefined}
          certificates={event.certificatesEnabled}
          busyIds={busyIds}
          onCertificate={onCertificate}
          refreshing={refreshing}
        />
      )}
    </>
  );
}
