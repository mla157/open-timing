import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '../../components/Button';
import { TextField } from '../../components/TextField';
import { useI18n } from '../../i18n';
import { STATION_NAME_MAX_LENGTH, validateStationName } from './sync';

export interface StationFormProps {
  initialName: string;
  /** Saves the name. A rejection shows the "could not be saved" text. */
  onSave(name: string): Promise<unknown>;
  /** Present when the form is a rename (not the first use): offers to leave it. */
  onCancel?: (() => void) | undefined;
}

/**
 * Asks for the name of this station (Req 18.3). Shown on first use, and when the timekeeper
 * renames the station. Focus moves to the field, because the prompt is what the page needs next.
 */
export function StationForm({ initialName, onSave, onCancel }: StationFormProps) {
  const { t } = useI18n();
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const checked = validateStationName(name);
    if (!checked.ok) {
      setError(
        checked.problem === 'empty'
          ? t('timekeeping.sync.stationNameEmpty')
          : t('timekeeping.sync.stationNameTooLong', { max: STATION_NAME_MAX_LENGTH }),
      );
      field.current?.focus();
      return;
    }
    setError(undefined);
    setBusy(true);
    try {
      await onSave(checked.name);
    } catch {
      setError(t('timekeeping.sync.stationNameSaveFailed'));
      setBusy(false);
    }
  };

  return (
    <section className="timekeeping-station" aria-labelledby="timekeeping-station-heading">
      <h2 id="timekeeping-station-heading">{t('timekeeping.sync.stationPromptTitle')}</h2>
      <form
        onSubmit={(event) => {
          void submit(event);
        }}
        noValidate
      >
        <TextField
          ref={field}
          label={t('timekeeping.sync.stationNameLabel')}
          hint={t('timekeeping.sync.stationNameHint')}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
          error={error}
          autoComplete="off"
          required
        />
        <div className="timekeeping-station__actions">
          <Button type="submit" disabled={busy}>
            {t('timekeeping.sync.stationNameSubmit')}
          </Button>
          {onCancel === undefined ? null : (
            <Button variant="secondary" onClick={onCancel}>
              {t('timekeeping.sync.stationRenameCancel')}
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}
