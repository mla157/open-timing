import { useId, useRef, useState, type FormEvent } from 'react';
import { useApi, type RecordType, type TimeRecordView } from '../../api';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { Dialog } from '../../components/Dialog';
import { Select } from '../../components/Select';
import { TextField } from '../../components/TextField';
import { describeError, useI18n } from '../../i18n';
import {
  formatTimeOfDay,
  formatTimeOfDayInput,
  msOfDay,
  parseTimeOfDay,
  withMsOfDay,
} from './clock';
import type { DisplayRecord } from './display-records';
import { typeLabel } from './RecordList';

export interface CorrectDialogProps {
  eventId: string;
  /** A stored record to correct. It has a server id. */
  record: DisplayRecord & { id: string };
  onClose(): void;
  onCorrected(record: TimeRecordView): void;
}

/**
 * Corrects a stored record (Req 5.5): its time of day, its type, or its review flag. Only the
 * changed fields are sent; the server keeps an audit entry with the previous value.
 */
export function CorrectDialog({ eventId, record, onClose, onCorrected }: CorrectDialogProps) {
  const { t, format } = useI18n();
  const api = useApi();
  const formId = useId();
  const selectId = useId();
  const flaggedId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [type, setType] = useState<RecordType>(record.type);
  const [timeText, setTimeText] = useState(formatTimeOfDayInput(msOfDay(record.effectiveTimeMs)));
  const [flagged, setFlagged] = useState(record.flaggedForReview);
  const [problem, setProblem] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseTimeOfDay(timeText);
    if (parsed === undefined) {
      setProblem(t('timekeeping.correct.invalidTime'));
      setFailure(undefined);
      field.current?.focus();
      return;
    }
    setProblem(undefined);
    setFailure(undefined);
    const patch = {
      ...(type === record.type ? {} : { type }),
      ...(parsed === msOfDay(record.effectiveTimeMs)
        ? {}
        : { effectiveTimeMs: withMsOfDay(record.effectiveTimeMs, parsed) }),
      ...(flagged === record.flaggedForReview ? {} : { flaggedForReview: flagged }),
    };
    if (Object.keys(patch).length === 0) {
      onClose();
      return;
    }
    setBusy(true);
    try {
      onCorrected(await api.timeRecords.correct(eventId, record.id, patch));
    } catch (error) {
      setBusy(false);
      setFailure(describeError(t, error));
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('timekeeping.correct.title')}
      initialFocusRef={field}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} disabled={busy}>
            {t('timekeeping.correct.submit')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="stack"
        onSubmit={(event) => {
          void submit(event);
        }}
        noValidate
      >
        <p>
          {t('timekeeping.correct.intro', {
            type: typeLabel(t, record.type),
            time: formatTimeOfDay(format, record.effectiveTimeMs, 3),
          })}
        </p>
        {failure === undefined ? null : <Alert variant="error">{failure}</Alert>}
        <Select
          id={selectId}
          label={t('timekeeping.correct.type')}
          value={type}
          options={[
            { value: 'start', label: t('timekeeping.record.typeStart') },
            { value: 'finish', label: t('timekeeping.record.typeFinish') },
          ]}
          onChange={(changed) => {
            setType(changed.target.value as RecordType);
          }}
        />
        <TextField
          ref={field}
          label={t('timekeeping.correct.time')}
          hint={t('timekeeping.correct.timeHint')}
          value={timeText}
          onChange={(changed) => {
            setTimeText(changed.target.value);
          }}
          error={problem}
          inputMode="decimal"
          autoComplete="off"
          required
        />
        <Checkbox
          id={flaggedId}
          label={t('timekeeping.correct.flagged')}
          hint={t('timekeeping.correct.flaggedHint')}
          checked={flagged}
          onChange={(changed) => {
            setFlagged(changed.target.checked);
          }}
        />
      </form>
    </Dialog>
  );
}
