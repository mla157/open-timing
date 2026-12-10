import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { useI18n, type Translate } from '../../i18n';
import { formatTimeOfDay } from './clock';
import type { DisplayRecord } from './display-records';
import type { RecordingWarning } from './input';
import { recordOwner, typeLabel } from './RecordList';
import { Warning } from './Warning';

export type LastRecord =
  /** Stored on the device (Req 6.3). `warnings` come from the input check at the moment of recording. */
  | { status: 'saved'; record: DisplayRecord; warnings: readonly RecordingWarning[] }
  /** The device storage refused the record: it was not recorded. */
  | { status: 'failed' };

function describeWarning(t: Translate, warning: RecordingWarning): string {
  switch (warning.kind) {
    case 'unknown-start-number':
      return warning.startNumber === undefined
        ? t('timekeeping.last.warnInvalidNumber', { text: warning.text })
        : t('timekeeping.last.warnUnknownNumber', { number: warning.startNumber });
    case 'max-records-reached':
      return t('timekeeping.last.warnMax', {
        number: warning.startNumber,
        count: warning.count,
        max: warning.max,
      });
    case 'unknown-transponder-code':
      return t('timekeeping.last.warnUnknownTransponder', { code: warning.transponderCode });
  }
}

/**
 * The record that was made last on this device, with the time it got (Req 6.3) and the warnings
 * of the recording (Req 16.2, 16.5, 17.13). The record is shown the moment it is on the device,
 * not when the server has answered. It is a live region: a screen reader announces each record.
 */
export function LastRecorded({
  last,
  onUndo,
  undoing = false,
  undoError,
}: {
  last: LastRecord | undefined;
  /** Undoes the last record: deletes it on the server or discards it on the device. */
  onUndo?: (() => void) | undefined;
  undoing?: boolean;
  undoError?: string | undefined;
}) {
  const { t, format } = useI18n();
  return (
    <section className="timekeeping-last" aria-labelledby="timekeeping-last-heading">
      <h2 id="timekeeping-last-heading">{t('timekeeping.last.heading')}</h2>
      <div role="status" className="timekeeping-last__body">
        {last === undefined ? (
          <p className="timekeeping-muted">{t('timekeeping.last.none')}</p>
        ) : last.status === 'saved' ? (
          <>
            <p className="timekeeping-last__time" key={last.record.recordIdentifier}>
              {typeLabel(t, last.record.type)}{' '}
              <span className="timekeeping-last__value">
                {formatTimeOfDay(format, last.record.effectiveTimeMs, 3)}
              </span>
            </p>
            <p>{recordOwner(t, last.record)}</p>
            {last.warnings.map((warning) => (
              <Warning key={warning.kind}>{describeWarning(t, warning)}</Warning>
            ))}
            <p className="timekeeping-muted">{t('timekeeping.last.saved')}</p>
            {onUndo === undefined ? null : (
              <Button variant="secondary" disabled={undoing} onClick={onUndo}>
                {t('timekeeping.last.undo')}
              </Button>
            )}
            {undoError === undefined ? null : <Alert variant="error">{undoError}</Alert>}
          </>
        ) : null}
      </div>
      {last?.status === 'failed' ? (
        <Alert variant="error">{t('timekeeping.last.saveFailed')}</Alert>
      ) : null}
    </section>
  );
}
