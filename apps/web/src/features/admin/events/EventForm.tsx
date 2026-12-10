import {
  findTransponderPreset,
  matchTransponderPreset,
  TRANSPONDER_PRESETS,
} from '@open-timing/domain';
import { AGE_BASES, TIME_RESOLUTIONS } from '@open-timing/shared';
import { useId, useState, type FormEvent } from 'react';
import { useApi, type EventView } from '../../../api';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { Checkbox } from '../../../components/Checkbox';
import { ErrorSummary } from '../../../components/ErrorSummary';
import { Fieldset } from '../../../components/Fieldset';
import { Select } from '../../../components/Select';
import { TextArea } from '../../../components/TextArea';
import { TextField } from '../../../components/TextField';
import { useI18n } from '../../../i18n';
import { summaryItems, serverProblems, type FieldErrors } from '../lib/field-errors';
import { parseWholeNumber } from '../lib/numbers';
import {
  emptyEventValues,
  toCreateInput,
  toUpdateInput,
  validateEventValues,
  valuesFromEvent,
  type EventValues,
} from './event-values';

export interface EventFormProps {
  mode: 'create' | 'edit';
  /** The saved event, in edit mode. */
  event?: EventView;
  /** Pre-fills a create form, e.g. from an event template. Ignored in edit mode. */
  initialValues?: EventValues;
  /** Sent with the create request, so the server also creates the template's age groups. */
  templateId?: string;
  /** Called with the answer of the server after the event was saved. */
  onSaved: (event: EventView) => void;
}

/**
 * The event form (Req 2.1, 2.6, 3.6, 19.1): creates an event or edits one. Entries are checked
 * before they are sent, and the answer of the server names each invalid input.
 */
export function EventForm({ mode, event, initialValues, templateId, onSaved }: EventFormProps) {
  const { t } = useI18n();
  const api = useApi();
  const prefix = useId();
  const [values, setValues] = useState<EventValues>(() =>
    event === undefined ? (initialValues ?? emptyEventValues()) : valuesFromEvent(event),
  );
  const [errors, setErrors] = useState<FieldErrors>({});
  const [general, setGeneral] = useState<string[]>([]);
  const [attempts, setAttempts] = useState(0);
  const [busy, setBusy] = useState(false);
  const [unchanged, setUnchanged] = useState(false);

  const idOf = (field: string) => `${prefix}-${field}`;
  const set = <K extends keyof EventValues>(key: K, value: EventValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
  };
  const text = (key: keyof EventValues) => ({
    id: idOf(key),
    value: String(values[key]),
    error: errors[key],
    onChange: (changed: { target: { value: string } }) => {
      set(key, changed.target.value as EventValues[keyof EventValues]);
    },
  });

  const labels: Record<string, string> = {
    name: t('admin.events.form.name'),
    date: t('admin.events.form.date'),
    location: t('admin.events.form.location'),
    registrationDeadline: t('admin.events.form.registrationDeadline'),
    participantLimit: t('admin.events.form.participantLimit'),
    startInterval: t('admin.events.form.startInterval'),
    ageBasis: t('admin.events.form.ageBasis'),
    timeResolution: t('admin.events.form.timeResolution'),
    maxRecordsPerNumber: t('admin.events.form.maxRecordsPerNumber'),
    transponderPreset: t('admin.events.form.transponderPreset'),
    transponderIntervalMs: t('admin.events.form.transponderIntervalMs'),
    transponderCodeLength: t('admin.events.form.transponderCodeLength'),
    syncThresholdMs: t('admin.events.form.syncThresholdMs'),
    emailConfirmationEnabled: t('admin.events.form.emailConfirmation'),
    privacyNotice: t('admin.events.form.privacyNotice'),
  };

  const submit = async (submitted: FormEvent) => {
    submitted.preventDefault();
    setAttempts((n) => n + 1);
    setUnchanged(false);
    const found = validateEventValues(t, values, mode);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      setGeneral([]);
      return;
    }
    setErrors({});
    setGeneral([]);
    setBusy(true);
    try {
      if (mode === 'edit' && event !== undefined) {
        const patch = toUpdateInput(values, event);
        if (Object.keys(patch).length === 0) {
          setUnchanged(true);
          return;
        }
        onSaved(await api.events.update(event.id, patch));
      } else {
        onSaved(
          await api.events.create({
            ...toCreateInput(values),
            ...(templateId !== undefined ? { templateId } : {}),
          }),
        );
      }
    } catch (error) {
      const problems = serverProblems(t, error);
      setErrors(problems.fields);
      setGeneral(problems.general);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="admin-form stack"
      noValidate
      onSubmit={(submitted) => {
        void submit(submitted);
      }}
    >
      <ErrorSummary errors={summaryItems(errors, labels, idOf, general)} focusKey={attempts} />
      {unchanged ? <Alert variant="info">{t('admin.events.form.unchanged')}</Alert> : null}
      <p>{t('common.requiredLegend')}</p>

      <Fieldset legend={t('admin.events.form.groupBasics')}>
        <div className="admin-form__group">
          <TextField label={labels['name']} required autoComplete="off" {...text('name')} />
          <TextField label={labels['date']} type="date" required {...text('date')} />
          <TextField label={labels['location']} required autoComplete="off" {...text('location')} />
        </div>
      </Fieldset>

      <Fieldset legend={t('admin.events.form.groupRegistration')}>
        <div className="admin-form__group">
          <TextField
            label={labels['registrationDeadline']}
            type="datetime-local"
            required
            hint={t('admin.events.form.registrationDeadlineHint')}
            {...text('registrationDeadline')}
          />
          <TextField
            label={labels['participantLimit']}
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            hint={t('admin.events.form.participantLimitHint')}
            {...text('participantLimit')}
          />
          {mode === 'create' ? (
            <Checkbox
              id={idOf('registrationOpen')}
              label={t('admin.events.form.registrationOpen')}
              hint={t('admin.events.form.registrationOpenHint')}
              checked={values.registrationOpen}
              onChange={(changed) => {
                set('registrationOpen', changed.target.checked);
              }}
            />
          ) : null}
          <Checkbox
            id={idOf('emailConfirmationEnabled')}
            label={labels['emailConfirmationEnabled']}
            hint={t('admin.events.form.emailConfirmationHint')}
            checked={values.emailConfirmationEnabled}
            onChange={(changed) => {
              set('emailConfirmationEnabled', changed.target.checked);
            }}
          />
          <TextArea
            label={labels['privacyNotice']}
            rows={6}
            hint={t(
              mode === 'create'
                ? 'admin.events.form.privacyNoticeHintCreate'
                : 'admin.events.form.privacyNoticeHintEdit',
            )}
            {...text('privacyNotice')}
          />
        </div>
      </Fieldset>

      <Fieldset legend={t('admin.events.form.groupTiming')}>
        <div className="admin-form__group">
          <TextField
            label={labels['startInterval']}
            inputMode="decimal"
            autoComplete="off"
            hint={t('admin.events.form.startIntervalHint')}
            {...text('startInterval')}
          />
          <Select
            label={labels['timeResolution']}
            hint={t('admin.events.form.timeResolutionHint')}
            options={TIME_RESOLUTIONS.map((value) => ({
              value,
              label: t(`enums.timeResolutions.${value}`),
            }))}
            {...text('timeResolution')}
          />
          <Select
            label={labels['ageBasis']}
            hint={t('admin.events.form.ageBasisHint')}
            options={AGE_BASES.map((value) => ({
              value,
              label: t(`enums.ageBases.${value}`),
            }))}
            {...text('ageBasis')}
          />
          <TextField
            label={labels['maxRecordsPerNumber']}
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            hint={t('admin.events.form.maxRecordsPerNumberHint')}
            {...text('maxRecordsPerNumber')}
          />
          <Select
            label={labels['transponderPreset']}
            hint={t('admin.events.form.transponderPresetHint')}
            placeholder={t('admin.events.form.transponderPresetCustom')}
            options={TRANSPONDER_PRESETS.map((preset) => ({
              value: preset.id,
              label: preset.label,
            }))}
            value={
              matchTransponderPreset(
                parseWholeNumber(values.transponderIntervalMs),
                parseWholeNumber(values.transponderCodeLength),
              )?.id ?? ''
            }
            onChange={(changed) => {
              const preset = findTransponderPreset(changed.target.value);
              if (preset === undefined) return;
              setValues((current) => ({
                ...current,
                transponderIntervalMs: String(preset.intervalMs),
                transponderCodeLength: String(preset.codeLength),
              }));
            }}
          />
          <TextField
            label={labels['transponderIntervalMs']}
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            hint={t('admin.events.form.transponderIntervalMsHint')}
            {...text('transponderIntervalMs')}
          />
          <TextField
            label={labels['transponderCodeLength']}
            type="number"
            min={1}
            max={100}
            step={1}
            inputMode="numeric"
            hint={t('admin.events.form.transponderCodeLengthHint')}
            {...text('transponderCodeLength')}
          />
          <TextField
            label={labels['syncThresholdMs']}
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            required
            hint={t('admin.events.form.syncThresholdMsHint')}
            {...text('syncThresholdMs')}
          />
        </div>
      </Fieldset>

      <div>
        <Button type="submit" disabled={busy}>
          {t(mode === 'create' ? 'admin.events.form.create' : 'admin.events.form.save')}
        </Button>
      </div>
    </form>
  );
}
