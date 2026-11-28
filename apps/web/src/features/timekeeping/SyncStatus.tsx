import { useI18n, type Translate } from '../../i18n';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { formatTimeOfDay } from './clock';
import type { QueueError, UseSyncResult } from './sync';

export interface SyncStatusProps {
  queue: UseSyncResult['queue'];
  clock: UseSyncResult['clock'];
  /** False when the device storage is not available and the queue only lives in memory. */
  persistent: boolean;
  /** The live record stream is broken (Req 5.9): other stations' times arrive late. */
  streamLost: boolean;
  onFlush(): void;
  onResume(): void;
}

function describeUploadError(t: Translate, error: QueueError): string {
  switch (error.kind) {
    case 'network':
      return t('timekeeping.status.uploadNetwork');
    case 'server':
      return t('timekeeping.status.uploadServer', { status: error.status });
    case 'storage':
      return t('timekeeping.status.uploadStorage');
    case 'unauthorized':
      return t('timekeeping.status.uploadUnauthorized');
    case 'forbidden':
      return t('timekeeping.status.uploadForbidden');
    case 'rejected':
      return t('timekeeping.status.uploadRejected', { id: error.recordIdentifier ?? '?' });
  }
}

/**
 * Offline indicator, queue, clock synchronization and upload errors of the timekeeping view
 * (Req 6.4, 18.7 to 18.9). The warnings do not block recording (design: "non-blocking").
 */
export function SyncStatus({
  queue,
  clock,
  persistent,
  streamLost,
  onFlush,
  onResume,
}: SyncStatusProps) {
  const { t, format } = useI18n();
  const { measurement } = clock;
  const offset = (value: number) => format.number(value, { signDisplay: 'exceptZero' });
  return (
    <section className="timekeeping-status" aria-labelledby="timekeeping-status-heading">
      <h2 id="timekeeping-status-heading">{t('timekeeping.status.heading')}</h2>
      <ul className="timekeeping-chips">
        <li className={`timekeeping-chip ${queue.online ? '' : 'timekeeping-chip--alert'}`.trim()}>
          {queue.online ? t('timekeeping.status.online') : t('timekeeping.status.offline')}
        </li>
        <li
          className={`timekeeping-chip ${queue.pending > 0 ? 'timekeeping-chip--alert' : ''}`.trim()}
        >
          {queue.pending > 0
            ? t('timekeeping.status.queued', { count: queue.pending })
            : t('timekeeping.status.allUploaded')}
        </li>
        <li className="timekeeping-chip">
          {measurement === null
            ? t('timekeeping.status.clockUnknown')
            : t('timekeeping.status.clockOffset', {
                offset: offset(measurement.offsetMs),
                uncertainty: format.number(measurement.uncertaintyMs),
              })}
        </li>
        {queue.lastUploadAtMs === null ? null : (
          <li className="timekeeping-chip">
            {t('timekeeping.status.lastUpload', {
              time: formatTimeOfDay(format, queue.lastUploadAtMs, 0),
            })}
          </li>
        )}
      </ul>
      {queue.online ? null : (
        <Alert variant="warning">{t('timekeeping.status.offlineWarning')}</Alert>
      )}
      {clock.warnings.includes('not-synchronized') ? (
        <Alert variant="warning">{t('timekeeping.status.clockNotSynchronized')}</Alert>
      ) : null}
      {measurement !== null && clock.warnings.includes('offset-exceeds-threshold') ? (
        <Alert variant="warning">
          {t('timekeeping.status.clockOffsetExceeds', {
            offset: format.number(measurement.offsetMs),
            threshold: format.number(clock.syncThresholdMs),
          })}
        </Alert>
      ) : null}
      {measurement !== null && clock.warnings.includes('uncertainty-exceeds-threshold') ? (
        <Alert variant="warning">
          {t('timekeeping.status.clockUncertaintyExceeds', {
            uncertainty: format.number(measurement.uncertaintyMs),
            threshold: format.number(clock.syncThresholdMs),
          })}
        </Alert>
      ) : null}
      {clock.failure !== null && measurement !== null ? (
        <Alert variant="info">{t('timekeeping.status.clockFailed')}</Alert>
      ) : null}
      {queue.error === null ? null : (
        <Alert variant="error" title={t('timekeeping.status.uploadErrorTitle')}>
          <p>{describeUploadError(t, queue.error)}</p>
          {queue.nextRetryAtMs === null ? null : (
            <p>
              {t('timekeeping.status.retryAt', {
                time: formatTimeOfDay(format, queue.nextRetryAtMs, 0),
              })}
            </p>
          )}
        </Alert>
      )}
      {queue.blocked || (queue.pending > 0 && !queue.uploading) ? (
        <div className="timekeeping-status__actions">
          {queue.blocked ? (
            <Button variant="secondary" onClick={onResume}>
              {t('timekeeping.status.resume')}
            </Button>
          ) : (
            <Button variant="secondary" onClick={onFlush}>
              {t('timekeeping.status.flush')}
            </Button>
          )}
        </div>
      ) : null}
      {persistent ? null : <Alert variant="warning">{t('timekeeping.status.notPersistent')}</Alert>}
      {streamLost ? <p className="timekeeping-muted">{t('timekeeping.records.liveLost')}</p> : null}
    </section>
  );
}
