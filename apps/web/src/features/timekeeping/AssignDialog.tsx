import { useId, useRef, useState, type FormEvent } from 'react';
import { isApiError, useApi, type TimeRecordView } from '../../api';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { TextField } from '../../components/TextField';
import { describeError, useI18n } from '../../i18n';
import { formatTimeOfDay } from './clock';
import type { DisplayRecord } from './display-records';
import { parseStartNumber } from './input';
import { typeLabel } from './RecordList';

export interface AssignDialogProps {
  eventId: string;
  /** The Unassigned_Time_Record to assign (Req 5.3). It has a server id. */
  record: DisplayRecord & { id: string };
  /** Pre-filled start number, for example after a failed one-tap suggestion. */
  initialNumber?: string;
  /** A failure to show before the first submit, for example a failed one-tap suggestion. */
  initialFailure?: string;
  onClose(): void;
  onAssigned(record: TimeRecordView): void;
}

/** Assigns an Unassigned_Time_Record to a registration by start number (Req 5.3, 17.8). */
export function AssignDialog({
  eventId,
  record,
  initialNumber,
  initialFailure,
  onClose,
  onAssigned,
}: AssignDialogProps) {
  const { t, format } = useI18n();
  const api = useApi();
  const formId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(initialNumber ?? '');
  const [problem, setProblem] = useState<string>();
  const [failure, setFailure] = useState<string | undefined>(initialFailure);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const startNumber = parseStartNumber(text.trim());
    if (startNumber === undefined) {
      setProblem(t('timekeeping.assign.invalid'));
      setFailure(undefined);
      field.current?.focus();
      return;
    }
    setProblem(undefined);
    setFailure(undefined);
    setBusy(true);
    try {
      onAssigned(await api.timeRecords.assign(eventId, record.id, { startNumber }));
    } catch (error) {
      setBusy(false);
      if (isApiError(error) && error.status === 404)
        setProblem(t('timekeeping.assign.unknownNumber'));
      else setFailure(describeError(t, error));
      field.current?.focus();
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('timekeeping.assign.title')}
      initialFocusRef={field}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} disabled={busy}>
            {t('timekeeping.assign.submit')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          void submit(event);
        }}
        noValidate
      >
        <p>
          {t('timekeeping.assign.intro', {
            type: typeLabel(t, record.type),
            time: formatTimeOfDay(format, record.effectiveTimeMs, 3),
          })}
        </p>
        {failure === undefined ? null : <Alert variant="error">{failure}</Alert>}
        <TextField
          ref={field}
          label={t('timekeeping.assign.numberLabel')}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
          error={problem}
          inputMode="numeric"
          autoComplete="off"
          required
        />
      </form>
    </Dialog>
  );
}
