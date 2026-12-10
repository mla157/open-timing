/**
 * Settings of the timekeeping view that stay on the device: outdoor mode (Req 20.5, 20.6), the
 * acoustic options (Req 16.3, 17.15), the countdown mode (Req 6.7) and the Recording_Key
 * (Req 17.7). They belong to the device, not to an event, so every event opens the way the
 * timekeeper left the screen.
 */
import type { RecordType } from '@open-timing/shared';
import { useCallback, useMemo, useRef, useState } from 'react';
import { DEFAULT_RECORDING_KEY, resolveRecordingKey } from './input';

export interface TimekeepingSettings {
  /** Large type and high contrast (Req 20). */
  outdoor: boolean;
  /** Confirmation sound for every recorded time (Req 17.15). */
  beepOnRecord: boolean;
  /** Warning sound for a start number that no registration has (Req 16.3). */
  warningSound: boolean;
  /** Short vibration for every recorded time, on devices that can vibrate (roadmap 2.7). */
  hapticOnRecord: boolean;
  /** Show the time remaining until the next scheduled start (Req 6.7). */
  countdown: boolean;
  /** `KeyboardEvent.key` of the Recording_Key (Req 17.7). */
  recordingKey: string;
  /** The record type of the last session, so a start station does not switch every time. */
  recordType: RecordType;
  /** Keep the typed start number after a record instead of clearing it. */
  keepStartNumber: boolean;
}

export const DEFAULT_SETTINGS: TimekeepingSettings = {
  outdoor: false,
  beepOnRecord: false,
  warningSound: false,
  hapticOnRecord: false,
  countdown: false,
  recordingKey: DEFAULT_RECORDING_KEY,
  recordType: 'finish',
  keepStartNumber: false,
};

export const SETTINGS_STORAGE_KEY = 'open-timing.timekeeping.settings';

/** The part of `Storage` the settings need. */
export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** Reads the stored settings; anything missing or malformed falls back to the default. */
export function parseSettings(raw: string | null): TimekeepingSettings {
  if (raw === null) return DEFAULT_SETTINGS;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return DEFAULT_SETTINGS;
  }
  if (typeof value !== 'object' || value === null) return DEFAULT_SETTINGS;
  const stored = value as Record<string, unknown>;
  return {
    outdoor: flag(stored['outdoor'], DEFAULT_SETTINGS.outdoor),
    beepOnRecord: flag(stored['beepOnRecord'], DEFAULT_SETTINGS.beepOnRecord),
    warningSound: flag(stored['warningSound'], DEFAULT_SETTINGS.warningSound),
    hapticOnRecord: flag(stored['hapticOnRecord'], DEFAULT_SETTINGS.hapticOnRecord),
    countdown: flag(stored['countdown'], DEFAULT_SETTINGS.countdown),
    recordingKey: resolveRecordingKey(
      typeof stored['recordingKey'] === 'string' ? stored['recordingKey'] : null,
    ),
    recordType:
      stored['recordType'] === 'start' || stored['recordType'] === 'finish'
        ? stored['recordType']
        : DEFAULT_SETTINGS.recordType,
    keepStartNumber: flag(stored['keepStartNumber'], DEFAULT_SETTINGS.keepStartNumber),
  };
}

function defaultStorage(): SettingsStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    // Access to the storage can throw (blocked cookies, private mode).
    return undefined;
  }
}

export function loadSettings(storage: SettingsStorage | undefined): TimekeepingSettings {
  try {
    return parseSettings(storage?.getItem(SETTINGS_STORAGE_KEY) ?? null);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** Returns false when the device refused to store the settings. */
export function saveSettings(
  storage: SettingsStorage | undefined,
  settings: TimekeepingSettings,
): boolean {
  if (storage === undefined) return false;
  try {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

export interface DeviceSettings {
  settings: TimekeepingSettings;
  update(change: Partial<TimekeepingSettings>): void;
  /** False after a change that the device could not store. */
  stored: boolean;
}

/** The settings of this device. Each change is stored at once. */
export function useDeviceSettings(storage?: SettingsStorage): DeviceSettings {
  const device = useMemo(() => storage ?? defaultStorage(), [storage]);
  const [settings, setSettings] = useState(() => loadSettings(device));
  const [stored, setStored] = useState(true);
  // The ref makes two changes in one tick both end up in the storage.
  const latest = useRef(settings);
  const update = useCallback(
    (change: Partial<TimekeepingSettings>) => {
      const next = { ...latest.current, ...change };
      latest.current = next;
      setSettings(next);
      setStored(saveSettings(device, next));
    },
    [device],
  );
  return { settings, update, stored };
}
