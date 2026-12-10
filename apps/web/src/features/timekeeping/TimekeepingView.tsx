import { DEFAULT_MAX_RECORDS_PER_NUMBER } from '@open-timing/domain';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { EventView, RecordType, StartListEntry, TimeRecordView } from '../../api';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { Loading } from '../../components/Loading';
import { VisuallyHidden } from '../../components/VisuallyHidden';
import { useI18n, type Translate } from '../../i18n';
import { AssignDialog } from './AssignDialog';
import { ClockDisplay } from './ClockDisplay';
import { formatTimeOfDay, startSchedule } from './clock';
import {
  countFor,
  countRecordsByNumber,
  mergeRecords,
  toParticipant,
  type DisplayRecord,
  type Participant,
} from './display-records';
import {
  buildRegistrationIndex,
  classifyKeyTarget,
  createInputState,
  handleKey,
  inspectInput,
  setInputMode,
  setInputText,
  toKeyInput,
  type KeyInput,
  type KeyTarget,
  type KeyResult,
  type RecordRequest,
  type RegistrationIndex,
  type RecordingInputState,
  type RecordingSettings,
  type RecordingWarning,
} from './input';
import { LastRecorded, type LastRecord } from './LastRecorded';
import { RecordControls } from './RecordControls';
import { RecordList, recordOwner, typeLabel } from './RecordList';
import { SettingsPanel } from './SettingsPanel';
import type { TimekeepingSettings } from './settings';
import type { SoundPlayer } from './sound';
import { StationForm } from './StationForm';
import {
  useSync,
  type RecordInput,
  type SyncEnvironment,
  type SyncStorage,
  type UseSyncResult,
} from './sync';
import { SyncStatus } from './SyncStatus';
import { useRecordFeed, type RecordFeed } from './use-record-feed';

export interface TimekeepingViewProps {
  event: EventView;
  startList: readonly StartListEntry[];
  /** Loads the start list again (the registrations of an event can change while it runs). */
  reloadStartList(): Promise<readonly StartListEntry[]>;
  settings: TimekeepingSettings;
  settingsStored: boolean;
  onSettingsChange(change: Partial<TimekeepingSettings>): void;
  environment: SyncEnvironment;
  /** Replaces the device storage of the queue (tests). */
  storage?: SyncStorage | undefined;
  sound: SoundPlayer;
}

/** What the event handlers read. They are set up once and must see the latest values. */
interface Latest {
  sync: UseSyncResult;
  feed: RecordFeed;
  index: RegistrationIndex<Participant>;
  settings: TimekeepingSettings;
  sound: SoundPlayer;
  recordingSettings: RecordingSettings<Participant>;
  t: Translate;
}

const NO_MODIFIERS = { ctrlKey: false, altKey: false, metaKey: false } as const;

/**
 * Where a key was pressed. A radio button or checkbox, for example the record type switch, does
 * nothing with Enter (unlike a button), so Enter there still records: the timekeeper clicks the
 * type, types the number and presses Enter without moving the focus.
 */
function classifyTarget(target: unknown, startNumberInput: HTMLInputElement | null): KeyTarget {
  if (target instanceof HTMLInputElement && target !== startNumberInput) {
    if (target.type === 'radio' || target.type === 'checkbox') return 'other';
  }
  return classifyKeyTarget(target, (candidate) => candidate === startNumberInput);
}

/**
 * The timekeeping view of one event (Req 5, 6, 16, 17, 18, 20), once the event and its start
 * list are loaded: clock and countdown, synchronization state, the input with its checks, the
 * start and finish buttons, the live list of records and the device settings.
 *
 * Recording goes through `handleKey` (input/), for the keyboard and for the buttons alike, so
 * that Enter, the Recording_Key and a tap on a button behave the same way.
 */
export function TimekeepingView({
  event,
  startList,
  reloadStartList,
  settings,
  settingsStored,
  onSettingsChange,
  environment,
  storage,
  sound,
}: TimekeepingViewProps) {
  const { t, format } = useI18n();
  const sync = useSync({
    eventId: event.id,
    syncThresholdMs: event.syncThresholdMs,
    environment,
    storage,
  });

  const participants = useMemo(() => startList.map(toParticipant), [startList]);
  const index = useMemo(() => buildRegistrationIndex(participants), [participants]);
  const schedule = useMemo(() => startSchedule(participants), [participants]);
  const transponderAvailable =
    index.byTransponderCode.size > 0 || event.transponderIntervalMs !== undefined;

  // --- input state: a ref for fast keystrokes, mirrored into state for rendering ---------------
  const stateRef = useRef<RecordingInputState>(createInputState());
  const [input, setInput] = useState<RecordingInputState>(stateRef.current);
  const commit = useCallback((next: RecordingInputState) => {
    stateRef.current = next;
    setInput(next);
  }, []);
  const recordType = settings.recordType;
  const inputRef = useRef<HTMLInputElement>(null);

  // --- what the handlers read -------------------------------------------------------------------
  const latest = useRef<Latest | undefined>(undefined);
  const [announcement, setAnnouncement] = useState('');
  const [last, setLast] = useState<LastRecord>();
  const [renaming, setRenaming] = useState(false);
  const [assigning, setAssigning] = useState<(DisplayRecord & { id: string }) | undefined>();
  /** Identifiers of the records made on this device: the stream must not announce them again. */
  const ownIdentifiers = useRef(new Set<string>());

  const onRemoteRecord = useCallback(
    (record: TimeRecordView) => {
      const current = latest.current;
      if (current === undefined || ownIdentifiers.current.has(record.recordIdentifier)) return;
      const [display] = mergeRecords([record], [], current.index);
      if (display !== undefined) {
        setAnnouncement(
          current.t('timekeeping.records.announceNew', {
            type: typeLabel(current.t, display.type),
            who: recordOwner(current.t, display),
            time: formatTimeOfDay(format, display.effectiveTimeMs, 3),
          }),
        );
      }
    },
    [format],
  );

  const feed = useRecordFeed({
    eventId: event.id,
    listPending: sync.listPending,
    uploadStamp: sync.queue.lastUploadAtMs,
    onRemoteRecord,
  });

  const records = useMemo(
    () => mergeRecords(feed.server, feed.pending, index),
    [feed.server, feed.pending, index],
  );
  const counts = useMemo(() => countRecordsByNumber(records), [records]);

  const recordingSettings = useMemo<RecordingSettings<Participant>>(
    () => ({
      recordingKey: settings.recordingKey,
      recordType,
      index,
      maxRecordsPerNumber: event.maxRecordsPerNumber ?? DEFAULT_MAX_RECORDS_PER_NUMBER,
      countRecords: (startNumber, type) => countFor(counts, startNumber, type),
    }),
    [settings.recordingKey, recordType, index, event.maxRecordsPerNumber, counts],
  );
  const inspection = useMemo(
    () => inspectInput(input, recordingSettings),
    [input, recordingSettings],
  );

  useEffect(() => {
    latest.current = { sync, feed, index, settings, sound, recordingSettings, t };
  });

  // --- recording ---------------------------------------------------------------------------------
  const startRecord = useCallback(
    (request: RecordRequest, warnings: readonly RecordingWarning[]) => {
      const current = latest.current;
      if (current === undefined) return;
      const recordInput: RecordInput = {
        type: request.type,
        ...(request.startNumber !== undefined ? { startNumber: request.startNumber } : {}),
        ...(request.transponderCode !== undefined
          ? { transponderCode: request.transponderCode }
          : {}),
      };
      // The queue reads the device clock inside this call: the tap time is the time of the
      // key press or button press, before anything is awaited (Req 5.1, 18.5).
      current.sync.record(recordInput).then(
        (stored) => {
          const now = latest.current;
          if (now === undefined) return;
          ownIdentifiers.current.add(stored.recordIdentifier);
          now.feed.addLocal(stored);
          const [display] = mergeRecords([], [stored], now.index);
          if (display !== undefined) setLast({ status: 'saved', record: display, warnings });
          if (now.settings.beepOnRecord) now.sound.play('confirm');
          if (
            now.settings.warningSound &&
            warnings.some((warning) => warning.kind === 'unknown-transponder-code')
          ) {
            now.sound.play('warning');
          }
        },
        () => {
          setLast({ status: 'failed' });
        },
      );
    },
    [],
  );

  const run = useCallback(
    (result: KeyResult, event?: { preventDefault(): void }) => {
      const previous = stateRef.current;
      const keepText =
        latest.current?.settings.keepStartNumber === true &&
        previous.mode === 'start-number' &&
        previous.text !== '';
      commit(keepText ? { ...result.state, text: previous.text } : result.state);
      const warnings = result.effects.flatMap((effect) =>
        effect.kind === 'warn' ? [effect.warning] : [],
      );
      for (const effect of result.effects) {
        if (effect.kind === 'preventDefault') event?.preventDefault();
        else if (effect.kind === 'record') startRecord(effect.record, warnings);
        // `clearInput`: the controlled input shows the cleared text of the new state.
      }
    },
    [commit, startRecord],
  );

  // Keys work on the whole page (Req 17.1), but not while a dialog or the station prompt has
  // the keyboard.
  const keysActive = sync.status === 'ready' && assigning === undefined;
  useEffect(() => {
    if (!keysActive) return undefined;
    const onKeyDown = (keyboardEvent: KeyboardEvent) => {
      const current = latest.current;
      if (current === undefined) return;
      if (current.settings.beepOnRecord || current.settings.warningSound) current.sound.prepare();
      const key = toKeyInput(keyboardEvent, (target) => classifyTarget(target, inputRef.current));
      run(handleKey(stateRef.current, key, current.recordingSettings), keyboardEvent);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [keysActive, run]);

  // A button press is the Recording_Key pressed with the type of the button: same linking by
  // the typed start number, same clearing, same warnings.
  const recordWithButton = useCallback(
    (type: RecordType) => {
      const current = latest.current;
      if (current === undefined) return;
      if (current.settings.beepOnRecord || current.settings.warningSound) current.sound.prepare();
      const key: KeyInput = {
        key: current.settings.recordingKey,
        repeat: false,
        composing: false,
        target: 'control',
        ...NO_MODIFIERS,
      };
      run(handleKey(stateRef.current, key, { ...current.recordingSettings, recordType: type }));
    },
    [run],
  );

  // The warning sound for a start number without a registration (Req 16.3): when the typed
  // number turns unknown, not at every further digit.
  const unknownNumber = inspection.kind === 'unknown-start-number';
  useEffect(() => {
    const current = latest.current;
    if (unknownNumber && current?.settings.warningSound === true) current.sound.play('warning');
  }, [unknownNumber]);

  const reloadStartListCount = useCallback(async () => {
    const list = await reloadStartList();
    return list.filter((entry) => entry.startNumber !== undefined).length;
  }, [reloadStartList]);

  const { flush, resume } = sync;
  const ready = sync.status === 'ready';
  const offsetMs = sync.clock.measurement?.offsetMs ?? 0;

  return (
    <div className="timekeeping">
      <header className="timekeeping-header">
        <p className="timekeeping-header__back">
          <Link to="/">{t('timekeeping.backHome')}</Link>
        </p>
        <h1>{t('timekeeping.title')}</h1>
        <p className="timekeeping-header__event">{event.name}</p>
        <Checkbox
          label={t('timekeeping.settings.outdoor')}
          hint={t('timekeeping.settings.outdoorHint')}
          checked={settings.outdoor}
          onChange={(changed) => {
            onSettingsChange({ outdoor: changed.target.checked });
          }}
        />
      </header>

      {sync.status === 'loading' ? <Loading label={t('timekeeping.loading')} /> : null}
      {sync.needsStationName ? (
        <StationForm initialName="" onSave={(name) => sync.setStationName(name)} />
      ) : null}

      {ready ? (
        <>
          {renaming ? (
            <StationForm
              initialName={sync.station?.stationName ?? ''}
              onSave={async (name) => {
                await sync.setStationName(name);
                setRenaming(false);
              }}
              onCancel={() => {
                setRenaming(false);
              }}
            />
          ) : (
            <p className="timekeeping-station-line">
              <span>
                {t('timekeeping.sync.station', { name: sync.station?.stationName ?? '' })}
              </span>
              <Button
                variant="secondary"
                onClick={() => {
                  setRenaming(true);
                }}
              >
                {t('timekeeping.sync.stationRename')}
              </Button>
            </p>
          )}
          <ClockDisplay
            env={environment}
            offsetMs={offsetMs}
            countdown={settings.countdown}
            schedule={schedule}
          />
          <SyncStatus
            queue={sync.queue}
            clock={sync.clock}
            persistent={sync.persistent}
            streamLost={feed.stream === 'lost'}
            onFlush={flush}
            onResume={resume}
          />
          <RecordControls
            recordType={recordType}
            onRecordTypeChange={(type) => {
              onSettingsChange({ recordType: type });
            }}
            mode={input.mode}
            text={input.text}
            onTextChange={(text) => {
              commit(setInputText(stateRef.current, text));
            }}
            inspection={inspection}
            recordingKey={settings.recordingKey}
            onRecordButton={recordWithButton}
            disabled={!ready}
            inputRef={inputRef}
          />
          <LastRecorded last={last} />
          <RecordList
            records={records}
            status={feed.status}
            error={feed.error}
            maxRecordsPerNumber={event.maxRecordsPerNumber ?? DEFAULT_MAX_RECORDS_PER_NUMBER}
            onRetry={() => {
              void feed.reload();
            }}
            onAssign={(record) => {
              if (record.id !== undefined) setAssigning({ ...record, id: record.id });
            }}
          />
          <SettingsPanel
            settings={settings}
            onChange={onSettingsChange}
            stored={settingsStored}
            transponderAvailable={transponderAvailable}
            transponderMode={input.mode === 'transponder'}
            onTransponderModeChange={(enabled) => {
              commit(setInputMode(stateRef.current, enabled ? 'transponder' : 'start-number'));
            }}
            onReloadStartList={reloadStartListCount}
            sound={sound}
          />
        </>
      ) : null}

      <VisuallyHidden role="status">{announcement}</VisuallyHidden>
      {assigning === undefined ? null : (
        <AssignDialog
          eventId={event.id}
          record={assigning}
          onClose={() => {
            setAssigning(undefined);
          }}
          onAssigned={(updated) => {
            feed.replace(updated);
            setAssigning(undefined);
            const [display] = mergeRecords([updated], [], index);
            if (display !== undefined) {
              setAnnouncement(
                t('timekeeping.records.announceAssigned', {
                  who: recordOwner(t, display),
                  time: formatTimeOfDay(format, display.effectiveTimeMs, 3),
                }),
              );
            }
          }}
        />
      )}
    </div>
  );
}
