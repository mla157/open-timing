import type { ReactNode } from 'react';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Loading } from '../../components/Loading';
import { describeError, useI18n, type Translate } from '../../i18n';
import type { StartSuggestion } from './auto-assign';
import { formatTimeOfDay } from './clock';
import { participantName, recordOrdinal, type DisplayRecord } from './display-records';
import type { FeedStatus } from './use-record-feed';

/** The list shows the newest records only; the page would grow without end at a big event. */
export const MAX_SHOWN_RECORDS = 50;

export function typeLabel(t: Translate, type: DisplayRecord['type']): string {
  return type === 'start' ? t('timekeeping.record.typeStart') : t('timekeeping.record.typeFinish');
}

/** Who a record belongs to, as text: "Startnummer 12, Anna Muster" or "Nicht zugeordnet". */
export function recordOwner(t: Translate, record: DisplayRecord): string {
  if (record.participant === undefined) {
    // Linked by the server to a registration that this device's start list does not have yet.
    return !record.unassigned && record.startNumber !== undefined
      ? t('timekeeping.records.startNumber', { number: record.startNumber })
      : t('timekeeping.records.unassigned');
  }
  const name = participantName(record.participant);
  return record.startNumber === undefined
    ? name
    : `${t('timekeeping.records.startNumber', { number: record.startNumber })}, ${name}`;
}

export interface RecordListProps {
  records: readonly DisplayRecord[];
  status: FeedStatus;
  error: unknown;
  /** Maximum records per start number and type; explains the review flag. */
  maxRecordsPerNumber: number;
  onRetry(): void;
  onAssign(record: DisplayRecord): void;
  onCorrect(record: DisplayRecord): void;
  /** The probable owner of an unassigned start record, by `recordIdentifier` (roadmap 2.1). */
  suggestions?: ReadonlyMap<string, StartSuggestion> | undefined;
  /** Confirms a suggestion with one tap; the assignment then goes straight to the server. */
  onConfirmSuggestion?: ((record: DisplayRecord, suggestion: StartSuggestion) => void) | undefined;
  /** The record whose assignment is running; its buttons are disabled meanwhile. */
  busyRecordIdentifier?: string | undefined;
}

function Badge({ children }: { children: ReactNode }) {
  return <span className="timekeeping-badge">{children}</span>;
}

/**
 * The records of the event, newest first, with the records of this device that wait for the
 * upload (Req 5.9, 6.4). A card per record instead of a table keeps the list inside 360 px
 * (Req 6.1). Every record that has no registration offers "assign" (Req 5.3, 17.8).
 */
export function RecordList({
  records,
  status,
  error,
  maxRecordsPerNumber,
  onRetry,
  onAssign,
  onCorrect,
  suggestions,
  onConfirmSuggestion,
  busyRecordIdentifier,
}: RecordListProps) {
  const { t, format } = useI18n();
  const shown = records.slice(0, MAX_SHOWN_RECORDS);
  let body: ReactNode;
  if (status === 'loading' && records.length === 0) {
    body = <Loading />;
  } else if (status === 'error' && records.length === 0) {
    body = (
      <div className="stack">
        <Alert variant="error" title={t('timekeeping.records.loadFailed')}>
          {describeError(t, error)}
        </Alert>
        <Button variant="secondary" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      </div>
    );
  } else if (records.length === 0) {
    body = <p>{t('timekeeping.records.empty')}</p>;
  } else {
    body = (
      <>
        {records.length > shown.length ? (
          <p className="timekeeping-muted">
            {t('timekeeping.records.shown', { shown: shown.length, total: records.length })}
          </p>
        ) : null}
        <ol className="timekeeping-records">
          {shown.map((record) => {
            const time = formatTimeOfDay(format, record.effectiveTimeMs, 3);
            // Why a record is flagged: the n-th time for a number beyond the maximum, or a
            // generic hint when the device cannot tell (unassigned, corrected by an organizer).
            const ordinal = record.flaggedForReview ? recordOrdinal(record, records) : undefined;
            const suggestion = suggestions?.get(record.recordIdentifier);
            const reason =
              ordinal !== undefined && ordinal > maxRecordsPerNumber
                ? t('timekeeping.records.flaggedReasonCount', {
                    ordinal,
                    max: maxRecordsPerNumber,
                  })
                : t('timekeeping.records.flaggedReason');
            return (
              <li key={record.recordIdentifier} className="timekeeping-records__item">
                <p className="timekeeping-records__head">
                  <span className="timekeeping-records__time">{time}</span>
                  <span className="timekeeping-records__type">{typeLabel(t, record.type)}</span>
                </p>
                <p className="timekeeping-records__owner">{recordOwner(t, record)}</p>
                {record.pending ||
                record.uncorrected ||
                record.flaggedForReview ||
                record.transponderCode !== undefined ? (
                  <p className="timekeeping-records__badges">
                    {record.pending ? <Badge>{t('timekeeping.records.badgePending')}</Badge> : null}
                    {record.uncorrected ? (
                      <Badge>{t('timekeeping.records.badgeUncorrected')}</Badge>
                    ) : null}
                    {record.flaggedForReview ? (
                      <Badge>{t('timekeeping.records.badgeFlagged')}</Badge>
                    ) : null}
                    {record.transponderCode !== undefined ? (
                      <Badge>{t('timekeeping.records.badgeTransponder')}</Badge>
                    ) : null}
                  </p>
                ) : null}
                {record.flaggedForReview ? (
                  <p className="timekeeping-records__reason">{reason}</p>
                ) : null}
                {record.unassigned && record.id !== undefined ? (
                  <>
                    {suggestion === undefined ? null : (
                      <div className="timekeeping-records__suggestion">
                        <p>
                          {t('timekeeping.records.suggestion', {
                            number: suggestion.participant.startNumber ?? 0,
                            name: participantName(suggestion.participant),
                            time: formatTimeOfDay(format, suggestion.startTime, 0),
                          })}
                        </p>
                        <Button
                          variant="secondary"
                          disabled={busyRecordIdentifier === record.recordIdentifier}
                          aria-label={t('timekeeping.records.suggestionNamed', { time })}
                          onClick={() => {
                            onConfirmSuggestion?.(record, suggestion);
                          }}
                        >
                          {t('timekeeping.records.suggestionConfirm')}
                        </Button>
                      </div>
                    )}
                    <Button
                      variant="secondary"
                      aria-label={t('timekeeping.records.assignNamed', { time })}
                      onClick={() => {
                        onAssign(record);
                      }}
                    >
                      {t('timekeeping.records.assign')}
                    </Button>
                  </>
                ) : null}
                {record.id === undefined ? null : (
                  <Button
                    variant="secondary"
                    aria-label={t('timekeeping.records.correctNamed', { time })}
                    onClick={() => {
                      onCorrect(record);
                    }}
                  >
                    {t('timekeeping.records.correct')}
                  </Button>
                )}
              </li>
            );
          })}
        </ol>
      </>
    );
  }
  return (
    <section className="timekeeping-list" aria-labelledby="timekeeping-list-heading">
      <h2 id="timekeeping-list-heading">{t('timekeeping.records.heading')}</h2>
      {body}
    </section>
  );
}
