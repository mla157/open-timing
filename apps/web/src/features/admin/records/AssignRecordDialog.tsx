import { useId, useRef, useState, type FormEvent } from 'react';
import { isApiError, useApi, type TimeRecordView } from '../../../api';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { Dialog } from '../../../components/Dialog';
import { TextField } from '../../../components/TextField';
import { describeError, useI18n } from '../../../i18n';

/** A positive whole number, or undefined (same rule as the server's `startNumber`). */
function parseStartNumber(text: string): number | undefined {
  if (!/^\d+$/.test(text)) return undefined;
  const number = Number(text);
  return Number.isSafeInteger(number) && number >= 1 ? number : undefined;
}

export interface AssignRecordDialogProps {
  eventId: string;
  record: TimeRecordView;
  onClose(): void;
  onAssigned(record: TimeRecordView): void;
}

/** Links a record without a registration to one, by start number (Req 5.3). */
export function AssignRecordDialog({
  eventId,
  record,
  onClose,
  onAssigned,
}: AssignRecordDialogProps) {
  const { t, format } = useI18n();
  const api = useApi();
  const formId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const startNumber = parseStartNumber(text.trim());
    if (startNumber === undefined) {
      setProblem(t('admin.records.assignDialog.invalid'));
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
      if (isApiError(error) && error.status === 404) {
        setProblem(t('admin.records.assignDialog.unknownNumber'));
      } else {
        setFailure(describeError(t, error));
      }
      field.current?.focus();
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t('admin.records.assignDialog.title')}
      initialFocusRef={field}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} disabled={busy}>
            {t('admin.records.assignDialog.submit')}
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
          {t('admin.records.assignDialog.intro', {
            type: t(
              record.type === 'start' ? 'admin.records.types.start' : 'admin.records.types.finish',
            ),
            time: format.time(record.effectiveTimeMs, {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              fractionalSecondDigits: 3,
              hourCycle: 'h23',
            }),
          })}
        </p>
        {failure === undefined ? null : <Alert variant="error">{failure}</Alert>}
        <TextField
          ref={field}
          label={t('admin.records.assignDialog.numberLabel')}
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
