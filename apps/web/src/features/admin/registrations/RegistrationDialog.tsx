import { GENDERS, PARTICIPATION_STATUSES } from '@open-timing/shared';
import { useId, useState, type FormEvent } from 'react';
import {
  isApiError,
  useApi,
  type Gender,
  type ParticipationStatus,
  type RegistrationView,
  type UpdateRegistrationInput,
} from '../../../api';
import { Button } from '../../../components/Button';
import { Checkbox } from '../../../components/Checkbox';
import { Dialog } from '../../../components/Dialog';
import { ErrorSummary } from '../../../components/ErrorSummary';
import { Select } from '../../../components/Select';
import { TextField } from '../../../components/TextField';
import { describeError, useI18n, type Translate } from '../../../i18n';
import { fromLocalInputValue, toLocalInputValue } from '../lib/datetime';
import {
  serverProblems,
  summaryItems,
  type FieldErrors,
  type ServerProblems,
} from '../lib/field-errors';
import { parseWholeNumber } from '../lib/numbers';

export interface RegistrationDialogProps {
  eventId: string;
  /** The registration to edit. Without it the dialog adds one (Req 4.2). */
  registration?: RegistrationView;
  /**
   * Late entry at the venue (roadmap 2.5): when adding, the start number and start time fields
   * are shown, pre-filled with these values.
   */
  late?: { startNumber: number; startTime?: number };
  /** All registrations of the event, to name the holder of a transponder code in conflict. */
  registrations: readonly RegistrationView[];
  onClose: () => void;
  onSaved: (registration: RegistrationView) => void;
}

interface Values {
  firstName: string;
  lastName: string;
  birthDate: string;
  gender: string;
  contact: string;
  transponderCode: string;
  participationStatus: string;
  startNumber: string;
  startTime: string;
  consent: boolean;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function initialValues(
  registration: RegistrationView | undefined,
  late: { startNumber: number; startTime?: number } | undefined,
): Values {
  const startNumber = registration?.startNumber ?? late?.startNumber;
  const startTime = registration?.startTime ?? late?.startTime;
  return {
    firstName: registration?.firstName ?? '',
    lastName: registration?.lastName ?? '',
    birthDate: registration?.birthDate ?? '',
    gender: registration?.gender ?? '',
    contact: registration?.contact ?? '',
    transponderCode: registration?.transponderCode ?? '',
    participationStatus: registration?.participationStatus ?? 'ok',
    startNumber: startNumber === undefined ? '' : String(startNumber),
    startTime: startTime === undefined ? '' : toLocalInputValue(startTime, true),
    consent: false,
  };
}

function isRealDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/** The same rules as the public form (Req 4.2), worded in the active language. */
function validate(t: Translate, values: Values, creating: boolean, late: boolean): FieldErrors {
  const errors: Record<string, string> = {};
  const required = t('admin.common.fieldErrors.required');
  const text = (field: 'firstName' | 'lastName' | 'contact', max: number) => {
    const value = values[field].trim();
    if (value === '') errors[field] = required;
    else if (value.length > max) errors[field] = t('admin.common.fieldErrors.tooLong', { max });
  };
  // The order of the checks is the order of the inputs, which is the order of the error summary.
  text('firstName', 100);
  text('lastName', 100);
  if (!isRealDate(values.birthDate)) {
    errors['birthDate'] = values.birthDate === '' ? required : t('admin.common.fieldErrors.date');
  }
  if (!GENDERS.some((gender) => gender === values.gender)) errors['gender'] = required;
  text('contact', 254);
  if (values.transponderCode.trim().length > 100) {
    errors['transponderCode'] = t('admin.common.fieldErrors.tooLong', { max: 100 });
  }
  if (!creating || late) {
    if (values.startNumber.trim() !== '') {
      const number = parseWholeNumber(values.startNumber);
      if (number === undefined) errors['startNumber'] = t('admin.common.fieldErrors.integer');
      else if (number < 1) errors['startNumber'] = t('admin.common.fieldErrors.min', { min: 1 });
    }
    if (values.startTime !== '' && fromLocalInputValue(values.startTime) === undefined) {
      errors['startTime'] = t('admin.common.fieldErrors.dateTime');
    }
  }
  if (creating && !values.consent) {
    errors['consent'] = t('admin.registrations.form.consentRequired');
  }
  return errors;
}

/** What the changed entries mean for `PATCH`: a cleared optional entry is sent as `null`. */
function toUpdate(values: Values, saved: RegistrationView): UpdateRegistrationInput {
  const patch: UpdateRegistrationInput = {};
  if (values.firstName.trim() !== saved.firstName) patch.firstName = values.firstName.trim();
  if (values.lastName.trim() !== saved.lastName) patch.lastName = values.lastName.trim();
  if (values.birthDate !== saved.birthDate) patch.birthDate = values.birthDate;
  if (values.gender !== saved.gender) patch.gender = values.gender as Gender;
  if (values.contact.trim() !== saved.contact) patch.contact = values.contact.trim();
  const code = values.transponderCode.trim();
  if (code !== (saved.transponderCode ?? '')) patch.transponderCode = code === '' ? null : code;
  if (values.participationStatus !== saved.participationStatus) {
    patch.participationStatus = values.participationStatus as ParticipationStatus;
  }
  const number =
    values.startNumber.trim() === '' ? null : (parseWholeNumber(values.startNumber) ?? null);
  if (number !== (saved.startNumber ?? null)) patch.startNumber = number;
  const time = values.startTime === '' ? null : (fromLocalInputValue(values.startTime) ?? null);
  if (time !== (saved.startTime ?? null)) patch.startTime = time;
  return patch;
}

/**
 * Words the answer of the server to a rejected registration. Conflicts get the text of their
 * error code at the input in conflict; a transponder code names the registration that holds it
 * (Req 17.10).
 */
function registrationProblems(
  t: Translate,
  error: unknown,
  registrations: readonly RegistrationView[],
): ServerProblems {
  if (isApiError(error)) {
    if (error.code === 'transponder_in_use') {
      const holderId = error.detail<string>('registrationId');
      const holder = registrations.find((other) => other.id === holderId);
      return {
        fields: {
          transponderCode:
            holder === undefined
              ? describeError(t, error)
              : t('admin.registrations.form.transponderTaken', {
                  name: `${holder.firstName} ${holder.lastName}`,
                  number:
                    holder.startNumber === undefined
                      ? t('admin.registrations.form.noStartNumber')
                      : holder.startNumber,
                }),
        },
        general: [],
      };
    }
    if (error.code === 'duplicate_registration') {
      return { fields: { firstName: describeError(t, error) }, general: [] };
    }
    if (error.code === 'start_number_in_use') {
      return { fields: { startNumber: describeError(t, error) }, general: [] };
    }
  }
  return serverProblems(t, error);
}

/**
 * Add or edit one registration (Req 4.2). Entries are checked first; the server then names each
 * input it rejects. Closing the dialog returns focus to the button that opened it.
 */
export function RegistrationDialog({
  eventId,
  registration,
  late,
  registrations,
  onClose,
  onSaved,
}: RegistrationDialogProps) {
  const { t } = useI18n();
  const api = useApi();
  const prefix = useId();
  const formId = `${prefix}-form`;
  const idOf = (field: string) => `${prefix}-${field}`;
  const creating = registration === undefined;
  /** Adding at the venue: the start number and start time are part of the form (roadmap 2.5). */
  const lateEntry = creating && late !== undefined;
  const [values, setValues] = useState<Values>(() => initialValues(registration, late));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [general, setGeneral] = useState<string[]>([]);
  const [attempts, setAttempts] = useState(0);
  const [busy, setBusy] = useState(false);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
  };
  const field = (key: Exclude<keyof Values, 'consent'>) => ({
    id: idOf(key),
    value: values[key],
    error: errors[key],
    onChange: (changed: { target: { value: string } }) => {
      set(key, changed.target.value);
    },
  });

  const labels: Record<string, string> = {
    firstName: t('admin.registrations.form.firstName'),
    lastName: t('admin.registrations.form.lastName'),
    birthDate: t('admin.registrations.form.birthDate'),
    gender: t('admin.registrations.form.gender'),
    contact: t('admin.registrations.form.contact'),
    transponderCode: t('admin.registrations.form.transponderCode'),
    participationStatus: t('admin.registrations.form.participationStatus'),
    startNumber: t('admin.registrations.form.startNumber'),
    startTime: t('admin.registrations.form.startTime'),
    consent: t('admin.registrations.form.consent'),
  };

  const submit = async (submitted: FormEvent) => {
    submitted.preventDefault();
    setAttempts((n) => n + 1);
    const found = validate(t, values, creating, lateEntry);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      setGeneral([]);
      return;
    }
    setErrors({});
    setGeneral([]);
    setBusy(true);
    try {
      if (registration === undefined) {
        const code = values.transponderCode.trim();
        const startNumber = lateEntry ? parseWholeNumber(values.startNumber) : undefined;
        const startTime = lateEntry ? fromLocalInputValue(values.startTime) : undefined;
        onSaved(
          await api.registrations.create(eventId, {
            firstName: values.firstName.trim(),
            lastName: values.lastName.trim(),
            birthDate: values.birthDate,
            gender: values.gender as Gender,
            contact: values.contact.trim(),
            consent: true,
            ...(code !== '' ? { transponderCode: code } : {}),
            ...(startNumber !== undefined ? { startNumber } : {}),
            ...(startTime !== undefined ? { startTime } : {}),
          }),
        );
      } else {
        const patch = toUpdate(values, registration);
        if (Object.keys(patch).length === 0) {
          onClose();
          return;
        }
        onSaved(await api.registrations.update(eventId, registration.id, patch));
      }
    } catch (error) {
      const problems = registrationProblems(t, error, registrations);
      setErrors(problems.fields);
      setGeneral(problems.general);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t(
        lateEntry
          ? 'admin.registrations.form.lateTitle'
          : creating
            ? 'admin.registrations.form.createTitle'
            : 'admin.registrations.form.editTitle',
      )}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} disabled={busy}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="stack"
        noValidate
        onSubmit={(submitted) => {
          void submit(submitted);
        }}
      >
        <ErrorSummary errors={summaryItems(errors, labels, idOf, general)} focusKey={attempts} />
        <p>{t('common.requiredLegend')}</p>
        <TextField
          label={labels['firstName']}
          required
          autoComplete="off"
          {...field('firstName')}
        />
        <TextField label={labels['lastName']} required autoComplete="off" {...field('lastName')} />
        <TextField label={labels['birthDate']} type="date" required {...field('birthDate')} />
        <Select
          label={labels['gender']}
          required
          placeholder={t('admin.registrations.form.genderPlaceholder')}
          options={GENDERS.map((value) => ({ value, label: t(`enums.genders.${value}`) }))}
          {...field('gender')}
        />
        <TextField
          label={labels['contact']}
          required
          autoComplete="off"
          hint={t('admin.registrations.form.contactHint')}
          {...field('contact')}
        />
        <TextField
          label={labels['transponderCode']}
          autoComplete="off"
          hint={t('admin.registrations.form.transponderCodeHint')}
          {...field('transponderCode')}
        />
        {creating ? (
          <Checkbox
            id={idOf('consent')}
            label={labels['consent']}
            required
            hint={t('admin.registrations.form.consentHint')}
            checked={values.consent}
            error={errors['consent']}
            onChange={(changed) => {
              set('consent', changed.target.checked);
            }}
          />
        ) : null}
        {creating && !lateEntry ? null : (
          <>
            {lateEntry ? <p>{t('admin.registrations.form.lateHint')}</p> : null}
            {creating ? null : (
              <Select
                label={labels['participationStatus']}
                options={PARTICIPATION_STATUSES.map((value) => ({
                  value,
                  label: t(`enums.participationStatuses.${value}`),
                }))}
                {...field('participationStatus')}
              />
            )}
            <TextField
              label={labels['startNumber']}
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              hint={t('admin.registrations.form.startNumberHint')}
              {...field('startNumber')}
            />
            <TextField
              label={labels['startTime']}
              type="datetime-local"
              step={1}
              hint={t('admin.registrations.form.startTimeHint')}
              {...field('startTime')}
            />
          </>
        )}
      </form>
    </Dialog>
  );
}
