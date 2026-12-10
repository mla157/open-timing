import { useId, useRef, type PointerEvent, type Ref } from 'react';
import type { RecordType } from '../../api';
import { Button } from '../../components/Button';
import { PlayIcon, FlagIcon } from '../../components/icons';
import { TextField } from '../../components/TextField';
import { useI18n } from '../../i18n';
import { participantName, type Participant } from './display-records';
import type { InputInspection, InputMode } from './input';
import { Warning } from './Warning';

export interface RecordControlsProps {
  recordType: RecordType;
  onRecordTypeChange(type: RecordType): void;
  mode: InputMode;
  text: string;
  onTextChange(text: string): void;
  inspection: InputInspection<Participant>;
  recordingKey: string;
  /** A start or finish button was used. Records at once with the type of the button. */
  onRecordButton(type: RecordType): void;
  disabled: boolean;
  inputRef: Ref<HTMLInputElement>;
  /** Expected length of a transponder code: the input stops there (roadmap 5.3). */
  transponderCodeLength?: number | undefined;
}

/** What the typed start number or transponder code stands for (Req 16.1, 16.2, 16.4, 16.5). */
function InputCheck({
  inspection,
  recordType,
}: {
  inspection: InputInspection<Participant>;
  recordType: RecordType;
}) {
  const { t } = useI18n();
  switch (inspection.kind) {
    case 'empty':
      return null;
    case 'start-number': {
      const count = inspection.recordCount;
      const countText =
        count === undefined
          ? undefined
          : recordType === 'start'
            ? t('timekeeping.check.countStart', { count })
            : t('timekeeping.check.countFinish', { count });
      return (
        <>
          <p className="timekeeping-check__who">
            {t('timekeeping.check.found', {
              name: participantName(inspection.registration),
              number: inspection.startNumber,
            })}
          </p>
          {countText === undefined ? null : <p className="timekeeping-check__count">{countText}</p>}
          {inspection.maxReached && inspection.maxRecords !== undefined ? (
            <Warning>{t('timekeeping.check.maxReached', { max: inspection.maxRecords })}</Warning>
          ) : null}
        </>
      );
    }
    case 'unknown-start-number':
      return inspection.startNumber === undefined ? (
        <Warning>{t('timekeeping.check.invalidNumber', { text: inspection.text })}</Warning>
      ) : (
        <Warning>
          {t('timekeeping.check.unknownNumber', { number: inspection.startNumber })}
        </Warning>
      );
    case 'transponder-code':
      return inspection.registration === undefined ? (
        <Warning>
          {t('timekeeping.check.transponderUnknown', { code: inspection.transponderCode })}
        </Warning>
      ) : (
        <p className="timekeeping-check__who">
          {t('timekeeping.check.transponderKnown', {
            name: participantName(inspection.registration),
            number: inspection.registration.startNumber ?? 0,
            code: inspection.transponderCode,
          })}
        </p>
      );
  }
}

/**
 * The input of the timekeeping view: the record type switch, the start number (or transponder
 * code) with its live check, and the start and finish buttons (Req 6.2, 16, 17.2 to 17.8).
 */
export function RecordControls({
  recordType,
  onRecordTypeChange,
  mode,
  text,
  onTextChange,
  inspection,
  recordingKey,
  onRecordButton,
  disabled,
  inputRef,
  transponderCodeLength,
}: RecordControlsProps) {
  const { t } = useI18n();
  const groupName = useId();
  // A button records when the finger goes down, not when it is lifted: the time of the tap is
  // what counts (Req 5.1). The `click` that follows a pointer press must not record again. A
  // click without a preceding press (keyboard, assistive technology) records itself.
  const pointerRecorded = useRef(false);
  const buttonProps = (type: RecordType) => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0 || !event.isPrimary) return;
      pointerRecorded.current = true;
      onRecordButton(type);
    },
    onPointerCancel: () => {
      pointerRecorded.current = false;
    },
    onKeyDown: () => {
      pointerRecorded.current = false;
    },
    onClick: () => {
      if (pointerRecorded.current) {
        pointerRecorded.current = false;
        return;
      }
      onRecordButton(type);
    },
  });
  const transponder = mode === 'transponder';
  return (
    <section className="timekeeping-record" aria-labelledby="timekeeping-record-heading">
      <h2 id="timekeeping-record-heading">{t('timekeeping.record.heading')}</h2>
      <fieldset className="timekeeping-type">
        <legend>{t('timekeeping.record.typeLegend', { key: recordingKey })}</legend>
        <div className="timekeeping-type__options">
          {(['start', 'finish'] as const).map((type) => (
            <label key={type} className="timekeeping-type__option" data-type={type}>
              <input
                type="radio"
                name={groupName}
                value={type}
                checked={recordType === type}
                onChange={() => {
                  onRecordTypeChange(type);
                }}
              />
              <span>
                <span className="timekeeping-type__icon" aria-hidden="true">
                  {type === 'start' ? <PlayIcon /> : <FlagIcon />}
                </span>
                {type === 'start'
                  ? t('timekeeping.record.typeStart')
                  : t('timekeeping.record.typeFinish')}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="timekeeping-input">
        <TextField
          ref={inputRef}
          label={
            transponder
              ? t('timekeeping.record.inputTransponder')
              : t('timekeeping.record.inputStartNumber')
          }
          hint={
            transponder
              ? t('timekeeping.record.hintTransponder', { key: recordingKey })
              : t('timekeeping.record.hintStartNumber', { key: recordingKey })
          }
          value={text}
          onChange={(event) => {
            onTextChange(event.target.value);
          }}
          inputMode={transponder ? 'text' : 'numeric'}
          maxLength={transponder ? transponderCodeLength : undefined}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          disabled={disabled}
        />
      </div>
      <div className="timekeeping-check" role="status">
        <InputCheck inspection={inspection} recordType={recordType} />
      </div>
      <div className="timekeeping-actions">
        <Button
          variant={recordType === 'start' ? 'primary' : 'secondary'}
          className="timekeeping-action"
          disabled={disabled}
          {...buttonProps('start')}
        >
          {t('timekeeping.record.startButton')}
        </Button>
        <Button
          variant={recordType === 'finish' ? 'primary' : 'secondary'}
          className="timekeeping-action"
          disabled={disabled}
          {...buttonProps('finish')}
        >
          {t('timekeeping.record.finishButton')}
        </Button>
      </div>
      <p className="timekeeping-muted">{t('timekeeping.record.buttonsHint')}</p>
    </section>
  );
}
