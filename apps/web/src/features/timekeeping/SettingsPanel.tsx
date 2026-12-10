import { useEffect, useState } from 'react';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { useI18n } from '../../i18n';
import { hapticsSupported, vibrate } from './haptics';
import { DEFAULT_RECORDING_KEY, isValidRecordingKey } from './input';
import type { TimekeepingSettings } from './settings';
import type { SoundPlayer } from './sound';

/** Pressing one of these alone does not choose a key; they are held with another key. */
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'OS']);

export interface SettingsPanelProps {
  settings: TimekeepingSettings;
  onChange(change: Partial<TimekeepingSettings>): void;
  /** False when the device refused to store the settings. */
  stored: boolean;
  /** Transponder mode exists for events with transponder codes (Req 17.11). */
  transponderAvailable: boolean;
  transponderMode: boolean;
  onTransponderModeChange(enabled: boolean): void;
  /** Loads the start list again and returns the number of start numbers in it. */
  onReloadStartList(): Promise<number>;
  sound: SoundPlayer;
}

type Message = { kind: 'success' | 'error' | 'info'; text: string };

/**
 * Device settings of the timekeeping view (the outdoor toggle is next to the heading): the
 * acoustic options (Req 16.3, 17.15), countdown (Req 6.7), transponder mode (Req 17.11) and
 * the Recording_Key (Req 17.7). Everything is keyboard-operable (Req 17.8).
 */
export function SettingsPanel({
  settings,
  onChange,
  stored,
  transponderAvailable,
  transponderMode,
  onTransponderModeChange,
  onReloadStartList,
  sound,
}: SettingsPanelProps) {
  const { t } = useI18n();
  const [listening, setListening] = useState(false);
  const [keyMessage, setKeyMessage] = useState<Message>();
  const [listMessage, setListMessage] = useState<Message>();
  const [reloading, setReloading] = useState(false);

  // While the timekeeper picks the key, the next key press is taken here and goes no further:
  // it must neither record a time nor reload the page (F5).
  useEffect(() => {
    if (!listening) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab' || MODIFIER_KEYS.has(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        setListening(false);
        setKeyMessage(undefined);
        return;
      }
      if (!isValidRecordingKey(event.key)) {
        setKeyMessage({ kind: 'error', text: t('timekeeping.settings.recordingKeyInvalid') });
        return;
      }
      onChange({ recordingKey: event.key });
      setListening(false);
      setKeyMessage({
        kind: 'success',
        text: t('timekeeping.settings.recordingKeySaved', { key: event.key }),
      });
    };
    // Capture phase on the window: runs before the handler of the recording view.
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [listening, onChange, t]);

  const reload = async () => {
    setReloading(true);
    setListMessage(undefined);
    try {
      const count = await onReloadStartList();
      setListMessage({
        kind: 'success',
        text: t('timekeeping.settings.startListReloaded', { count }),
      });
    } catch {
      setListMessage({ kind: 'error', text: t('timekeeping.settings.startListFailed') });
    } finally {
      setReloading(false);
    }
  };

  return (
    <section className="timekeeping-settings" aria-labelledby="timekeeping-settings-heading">
      <h2 id="timekeeping-settings-heading">{t('timekeeping.settings.heading')}</h2>
      {stored ? null : (
        <Alert variant="warning">{t('timekeeping.settings.storageUnavailable')}</Alert>
      )}
      <div className="timekeeping-settings__option">
        <Checkbox
          label={t('timekeeping.settings.beep')}
          checked={settings.beepOnRecord}
          onChange={(event) => {
            onChange({ beepOnRecord: event.target.checked });
            if (event.target.checked) {
              // Browsers allow sound after a click; this also lets the timekeeper hear the beep.
              sound.prepare();
              sound.play('confirm');
            }
          }}
        />
        <Button
          variant="secondary"
          aria-label={t('timekeeping.settings.testNamed', {
            what: t('timekeeping.settings.beep'),
          })}
          onClick={() => {
            sound.prepare();
            sound.play('confirm');
          }}
        >
          {t('timekeeping.settings.test')}
        </Button>
      </div>
      <div className="timekeeping-settings__option">
        <Checkbox
          label={t('timekeeping.settings.warningSound')}
          checked={settings.warningSound}
          onChange={(event) => {
            onChange({ warningSound: event.target.checked });
            if (event.target.checked) {
              sound.prepare();
              sound.play('warning');
            }
          }}
        />
        <Button
          variant="secondary"
          aria-label={t('timekeeping.settings.testNamed', {
            what: t('timekeeping.settings.warningSound'),
          })}
          onClick={() => {
            sound.prepare();
            sound.play('warning');
          }}
        >
          {t('timekeeping.settings.test')}
        </Button>
      </div>
      <div className="timekeeping-settings__option">
        <Checkbox
          label={t('timekeeping.settings.haptic')}
          hint={hapticsSupported() ? undefined : t('timekeeping.settings.hapticUnsupported')}
          checked={settings.hapticOnRecord}
          disabled={!hapticsSupported()}
          onChange={(event) => {
            onChange({ hapticOnRecord: event.target.checked });
            if (event.target.checked) vibrate('confirm');
          }}
        />
        <Button
          variant="secondary"
          disabled={!hapticsSupported()}
          aria-label={t('timekeeping.settings.testNamed', {
            what: t('timekeeping.settings.haptic'),
          })}
          onClick={() => {
            vibrate('confirm');
          }}
        >
          {t('timekeeping.settings.test')}
        </Button>
      </div>
      <Checkbox
        label={t('timekeeping.settings.countdown')}
        checked={settings.countdown}
        onChange={(event) => {
          onChange({ countdown: event.target.checked });
        }}
      />
      <Checkbox
        label={t('timekeeping.settings.keepStartNumber')}
        hint={t('timekeeping.settings.keepStartNumberHint')}
        checked={settings.keepStartNumber}
        onChange={(event) => {
          onChange({ keepStartNumber: event.target.checked });
        }}
      />
      {transponderAvailable ? (
        <Checkbox
          label={t('timekeeping.settings.transponder')}
          hint={t('timekeeping.settings.transponderHint')}
          checked={transponderMode}
          onChange={(event) => {
            onTransponderModeChange(event.target.checked);
          }}
        />
      ) : null}
      <div className="timekeeping-settings__key">
        <p>{t('timekeeping.settings.recordingKey', { key: settings.recordingKey })}</p>
        <div className="timekeeping-settings__buttons">
          <Button
            variant="secondary"
            aria-pressed={listening}
            onClick={() => {
              setListening((current) => !current);
              setKeyMessage(undefined);
            }}
            onBlur={() => {
              setListening(false);
            }}
          >
            {t('timekeeping.settings.recordingKeyChange')}
          </Button>
          {settings.recordingKey === DEFAULT_RECORDING_KEY ? null : (
            <Button
              variant="secondary"
              onClick={() => {
                onChange({ recordingKey: DEFAULT_RECORDING_KEY });
                setKeyMessage({
                  kind: 'success',
                  text: t('timekeeping.settings.recordingKeySaved', { key: DEFAULT_RECORDING_KEY }),
                });
              }}
            >
              {t('timekeeping.settings.recordingKeyReset', { key: DEFAULT_RECORDING_KEY })}
            </Button>
          )}
        </div>
        {listening ? <p role="status">{t('timekeeping.settings.recordingKeyListening')}</p> : null}
        {keyMessage === undefined ? null : (
          <Alert variant={keyMessage.kind}>{keyMessage.text}</Alert>
        )}
      </div>
      <div className="timekeeping-settings__list">
        <Button
          variant="secondary"
          disabled={reloading}
          onClick={() => {
            void reload();
          }}
        >
          {t('timekeeping.settings.reloadStartList')}
        </Button>
        {listMessage === undefined ? null : (
          <Alert variant={listMessage.kind}>{listMessage.text}</Alert>
        )}
      </div>
    </section>
  );
}
