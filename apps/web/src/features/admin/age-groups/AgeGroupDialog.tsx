import { GENDER_FILTERS } from '@open-timing/shared';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  isApiError,
  useApi,
  type AgeGroup,
  type AgeGroupInput,
  type AgeGroupSaved,
} from '../../../api';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { Dialog } from '../../../components/Dialog';
import { ErrorSummary } from '../../../components/ErrorSummary';
import { Select } from '../../../components/Select';
import { TextField } from '../../../components/TextField';
import { useI18n } from '../../../i18n';
import { serverProblems, summaryItems, type FieldErrors } from '../lib/field-errors';
import { parseWholeNumber } from '../lib/numbers';

export interface AgeGroupDialogProps {
  eventId: string;
  /** The group to edit. Without it the dialog creates a group. */
  group?: AgeGroup;
  onClose: () => void;
  onSaved: (saved: AgeGroupSaved) => void;
}

const MAX_VALUE = 3000;

/**
 * Create or edit one age group (Req 3.1). A range with the minimum above the maximum is refused
 * (Req 3.2). An overlap with another group of the same gender filter is shown first and saved
 * only after the organizer confirms (Req 3.3).
 */
export function AgeGroupDialog({ eventId, group, onClose, onSaved }: AgeGroupDialogProps) {
  const { t } = useI18n();
  const api = useApi();
  const prefix = useId();
  const formId = `${prefix}-form`;
  const idOf = (field: string) => `${prefix}-${field}`;
  const [name, setName] = useState(group?.name ?? '');
  const [genderFilter, setGenderFilter] = useState<string>(group?.genderFilter ?? 'any');
  const [minValue, setMinValue] = useState(group === undefined ? '' : String(group.minValue));
  const [maxValue, setMaxValue] = useState(group === undefined ? '' : String(group.maxValue));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [general, setGeneral] = useState<string[]>([]);
  const [overlaps, setOverlaps] = useState<AgeGroup[] | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [busy, setBusy] = useState(false);
  const overlapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (overlaps !== null) overlapRef.current?.focus();
  }, [overlaps]);

  const labels = {
    name: t('admin.ageGroups.form.name'),
    genderFilter: t('admin.ageGroups.form.genderFilter'),
    minValue: t('admin.ageGroups.form.minValue'),
    maxValue: t('admin.ageGroups.form.maxValue'),
  };

  const validate = (): FieldErrors => {
    const found: Record<string, string> = {};
    const required = t('admin.common.fieldErrors.required');
    if (name.trim() === '') found['name'] = required;
    else if (name.trim().length > 100) {
      found['name'] = t('admin.common.fieldErrors.tooLong', { max: 100 });
    }
    const bounds = [
      ['minValue', minValue],
      ['maxValue', maxValue],
    ] as const;
    for (const [field, raw] of bounds) {
      const value = parseWholeNumber(raw);
      if (raw.trim() === '') found[field] = required;
      else if (value === undefined) found[field] = t('admin.common.fieldErrors.integer');
      else if (value > MAX_VALUE)
        found[field] = t('admin.common.fieldErrors.max', { max: MAX_VALUE });
    }
    const low = parseWholeNumber(minValue);
    const high = parseWholeNumber(maxValue);
    if (found['minValue'] === undefined && low !== undefined && high !== undefined && low > high) {
      found['minValue'] = t('admin.common.fieldErrors.minAboveMax');
    }
    return found;
  };

  const submit = async (submitted: FormEvent) => {
    submitted.preventDefault();
    setAttempts((n) => n + 1);
    const found = validate();
    if (Object.keys(found).length > 0) {
      setErrors(found);
      setGeneral([]);
      return;
    }
    setErrors({});
    setGeneral([]);
    const input: AgeGroupInput = {
      name: name.trim(),
      genderFilter: genderFilter as AgeGroupInput['genderFilter'],
      minValue: parseWholeNumber(minValue) ?? 0,
      maxValue: parseWholeNumber(maxValue) ?? 0,
      ...(overlaps !== null ? { confirmOverlap: true } : {}),
    };
    setBusy(true);
    try {
      const saved =
        group === undefined
          ? await api.ageGroups.create(eventId, input)
          : await api.ageGroups.update(eventId, group.id, input);
      onSaved(saved);
    } catch (error) {
      if (isApiError(error) && error.code === 'age_group_overlap') {
        setOverlaps(error.detail<AgeGroup[]>('overlaps') ?? []);
      } else {
        const problems = serverProblems(t, error);
        setErrors(problems.fields);
        setGeneral(problems.general);
      }
    } finally {
      setBusy(false);
    }
  };

  /** Any change of an entry makes an earlier overlap warning obsolete. */
  const edited =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setter(value);
      setOverlaps(null);
    };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t(
        group === undefined ? 'admin.ageGroups.form.createTitle' : 'admin.ageGroups.form.editTitle',
      )}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} disabled={busy}>
            {t(overlaps === null ? 'common.save' : 'admin.ageGroups.form.saveAnyway')}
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
        {overlaps === null ? null : (
          <div ref={overlapRef} tabIndex={-1} className="admin-notice">
            <Alert variant="warning" title={t('admin.ageGroups.form.overlapTitle')}>
              <p>{t('admin.ageGroups.form.overlapText')}</p>
              <ul>
                {overlaps.map((other) => (
                  <li key={other.id}>
                    {t('admin.ageGroups.form.overlapItem', {
                      name: other.name,
                      min: other.minValue,
                      max: other.maxValue,
                    })}
                  </li>
                ))}
              </ul>
            </Alert>
          </div>
        )}
        <TextField
          id={idOf('name')}
          label={labels.name}
          required
          autoComplete="off"
          value={name}
          error={errors['name']}
          onChange={(changed) => {
            edited(setName)(changed.target.value);
          }}
        />
        <Select
          id={idOf('genderFilter')}
          label={labels.genderFilter}
          value={genderFilter}
          error={errors['genderFilter']}
          options={GENDER_FILTERS.map((value) => ({
            value,
            label: t(`enums.genderFilters.${value}`),
          }))}
          onChange={(changed) => {
            edited(setGenderFilter)(changed.target.value);
          }}
        />
        <TextField
          id={idOf('minValue')}
          label={labels.minValue}
          type="number"
          min={0}
          max={MAX_VALUE}
          step={1}
          inputMode="numeric"
          required
          value={minValue}
          error={errors['minValue']}
          onChange={(changed) => {
            edited(setMinValue)(changed.target.value);
          }}
        />
        <TextField
          id={idOf('maxValue')}
          label={labels.maxValue}
          type="number"
          min={0}
          max={MAX_VALUE}
          step={1}
          inputMode="numeric"
          required
          value={maxValue}
          error={errors['maxValue']}
          onChange={(changed) => {
            edited(setMaxValue)(changed.target.value);
          }}
        />
      </form>
    </Dialog>
  );
}
