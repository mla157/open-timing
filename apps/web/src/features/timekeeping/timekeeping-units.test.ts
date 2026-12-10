import { describe, expect, it, vi } from 'vitest';
import type { StartListEntry, TimeRecordView } from '../../api';
import { createFormatters } from '../../i18n/format';
import { findNextStart, formatCountdown, formatTimeOfDay, startSchedule } from './clock';
import {
  buildParticipantIndex,
  countFor,
  countRecordsByNumber,
  mergeRecords,
  toParticipant,
} from './display-records';
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  loadSettings,
  parseSettings,
  saveSettings,
} from './settings';
import { createWebAudioPlayer } from './sound';
import type { QueuedRecord } from './sync';

const entry = (overrides: Partial<StartListEntry> = {}): StartListEntry => ({
  registrationId: 'r1',
  startNumber: 12,
  firstName: 'Anna',
  lastName: 'Muster',
  participationStatus: 'ok',
  ...overrides,
});

const serverRecord = (overrides: Partial<TimeRecordView> = {}): TimeRecordView => ({
  id: 's1',
  eventId: 'e1',
  recordIdentifier: 'rec-1',
  type: 'finish',
  source: 'online',
  serverReceivedAt: 0,
  effectiveTimeMs: 1000,
  uncorrected: false,
  flaggedForReview: false,
  deleted: false,
  ...overrides,
});

const queued = (overrides: Partial<QueuedRecord> = {}): QueuedRecord => ({
  eventId: 'e1',
  stationId: 'st',
  stationName: 'Ziel',
  recordIdentifier: 'rec-q',
  type: 'finish',
  source: 'offline',
  deviceTapMs: 5000,
  appliedOffsetMs: 20,
  uncorrected: false,
  sequence: 1,
  ...overrides,
});

describe('clock helpers', () => {
  it('formats a countdown in whole seconds, rounded up', () => {
    expect(formatCountdown(65_000)).toBe('01:05');
    expect(formatCountdown(64_001)).toBe('01:05');
    expect(formatCountdown(1)).toBe('00:01');
    expect(formatCountdown(0)).toBe('00:00');
    expect(formatCountdown(-500)).toBe('00:00');
    expect(formatCountdown(3_600_000)).toBe('1:00:00');
    expect(formatCountdown(3_725_000)).toBe('1:02:05');
  });

  it('formats the time of day with the decimal separator of the language', () => {
    const at = new Date(2027, 4, 15, 14, 3, 27, 123).getTime();
    expect(formatTimeOfDay(createFormatters('de'), at, 3)).toBe('14:03:27,123');
    expect(formatTimeOfDay(createFormatters('en'), at, 3)).toBe('14:03:27.123');
    expect(formatTimeOfDay(createFormatters('en'), at, 1)).toBe('14:03:27.1');
    expect(formatTimeOfDay(createFormatters('de'), at, 0)).toBe('14:03:27');
  });

  it('finds the next scheduled start and leaves out participants marked DNS', () => {
    const schedule = startSchedule(
      [
        entry({ registrationId: 'a', startNumber: 3, startTime: 3000 }),
        entry({ registrationId: 'b', startNumber: 1, startTime: 1000 }),
        entry({ registrationId: 'c', startNumber: 2, startTime: 2000, participationStatus: 'DNS' }),
        entry({ registrationId: 'd', startNumber: 4 }),
      ].map(toParticipant),
    );
    expect(schedule.map((p) => p.startNumber)).toEqual([1, 3]);
    expect(findNextStart(schedule, 0)?.startNumber).toBe(1);
    expect(findNextStart(schedule, 1000)?.startNumber).toBe(3);
    expect(findNextStart(schedule, 3000)).toBeUndefined();
  });
});

describe('merging the records of the server and of the device', () => {
  const index = buildParticipantIndex([entry(), entry({ registrationId: 'r2', startNumber: 7 })]);

  it('orders by effective time, newest first, and takes the device records on top', () => {
    const records = mergeRecords(
      [
        serverRecord({ id: 'a', recordIdentifier: 'a', effectiveTimeMs: 3000 }),
        serverRecord({ id: 'b', recordIdentifier: 'b', effectiveTimeMs: 1000 }),
      ],
      [queued({ deviceTapMs: 1980, appliedOffsetMs: 20 })],
      index,
    );
    expect(records.map((r) => [r.recordIdentifier, r.effectiveTimeMs, r.pending])).toEqual([
      ['a', 3000, false],
      ['rec-q', 2000, true],
      ['b', 1000, false],
    ]);
  });

  it('shows a record once when the server already has it, with the version of the server', () => {
    const records = mergeRecords(
      [serverRecord({ recordIdentifier: 'rec-q', effectiveTimeMs: 9999 })],
      [queued()],
      index,
    );
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ effectiveTimeMs: 9999, pending: false });
  });

  it('leaves out deleted records', () => {
    expect(mergeRecords([serverRecord({ deleted: true })], [], index)).toEqual([]);
  });

  it('links device records by start number or transponder code, and marks the others unassigned', () => {
    const [byNumber, byCode, unknown, none] = mergeRecords(
      [],
      [
        queued({ recordIdentifier: 'n', startNumber: 12, deviceTapMs: 4 }),
        queued({ recordIdentifier: 'c', transponderCode: 'T-1', deviceTapMs: 3 }),
        queued({ recordIdentifier: 'u', startNumber: 99, deviceTapMs: 2 }),
        queued({ recordIdentifier: 'x', deviceTapMs: 1 }),
      ],
      buildParticipantIndex([
        entry(),
        entry({ registrationId: 'r3', startNumber: 5, transponderCode: 'T-1' }),
      ]),
    );
    expect(byNumber).toMatchObject({ startNumber: 12, unassigned: false });
    expect(byCode).toMatchObject({ startNumber: 5, unassigned: false });
    expect(unknown).toMatchObject({ unassigned: true });
    expect(none).toMatchObject({ unassigned: true });
  });

  it('takes uncorrected from the record and keeps the review flag of the server', () => {
    const [a, b] = mergeRecords(
      [serverRecord({ flaggedForReview: true, effectiveTimeMs: 10 })],
      [queued({ uncorrected: true, deviceTapMs: 1, appliedOffsetMs: 0 })],
      index,
    );
    expect(a).toMatchObject({ flaggedForReview: true, uncorrected: false });
    expect(b).toMatchObject({ uncorrected: true, effectiveTimeMs: 1 });
  });

  it('counts records per type and start number, without unassigned ones', () => {
    const records = mergeRecords(
      [
        serverRecord({ id: '1', recordIdentifier: '1', registrationId: 'r1', startNumber: 12 }),
        serverRecord({
          id: '2',
          recordIdentifier: '2',
          registrationId: 'r1',
          startNumber: 12,
          type: 'start',
        }),
        serverRecord({ id: '3', recordIdentifier: '3' }),
      ],
      [queued({ startNumber: 12 }), queued({ recordIdentifier: 'q2', startNumber: 99 })],
      index,
    );
    const counts = countRecordsByNumber(records);
    expect(countFor(counts, 12, 'finish')).toBe(2);
    expect(countFor(counts, 12, 'start')).toBe(1);
    expect(countFor(counts, 7, 'finish')).toBe(0);
    expect(countFor(counts, 99, 'finish')).toBe(0);
  });
});

describe('settings of the device', () => {
  const memory = () => {
    const data = new Map<string, string>();
    return {
      data,
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
    };
  };

  it('starts with the defaults: F5, everything else off', () => {
    expect(loadSettings(memory())).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS).toMatchObject({ recordingKey: 'F5', outdoor: false });
  });

  it('stores and restores every setting', () => {
    const storage = memory();
    const settings = {
      outdoor: true,
      beepOnRecord: true,
      warningSound: true,
      hapticOnRecord: true,
      countdown: true,
      recordingKey: 'F9',
      recordType: 'start' as const,
      keepStartNumber: true,
    };
    expect(saveSettings(storage, settings)).toBe(true);
    expect(loadSettings(storage)).toEqual(settings);
  });

  it('falls back to defaults for damaged or unusable values', () => {
    expect(parseSettings('nonsense')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('[1]')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('null')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(JSON.stringify({ outdoor: 'yes', recordingKey: 'a' }))).toEqual(
      DEFAULT_SETTINGS,
    );
    expect(parseSettings(JSON.stringify({ countdown: true }))).toEqual({
      ...DEFAULT_SETTINGS,
      countdown: true,
    });
  });

  it('survives a storage that throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(loadSettings(broken)).toEqual(DEFAULT_SETTINGS);
    expect(saveSettings(broken, DEFAULT_SETTINGS)).toBe(false);
    expect(saveSettings(undefined, DEFAULT_SETTINGS)).toBe(false);
    expect(loadSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(SETTINGS_STORAGE_KEY).toContain('timekeeping');
  });
});

describe('sounds', () => {
  it('does nothing, and does not throw, when the browser has no Web Audio', () => {
    const player = createWebAudioPlayer();
    expect(() => {
      player.prepare();
      player.play('confirm');
      player.play('warning');
    }).not.toThrow();
  });

  it('plays one tone for the confirmation and two for the warning', () => {
    const oscillators: { start: ReturnType<typeof vi.fn> }[] = [];
    class FakeContext {
      state = 'running';
      currentTime = 0;
      destination = {};
      createOscillator() {
        const oscillator = {
          type: '',
          frequency: { value: 0 },
          connect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
        oscillators.push(oscillator);
        return oscillator;
      }
      createGain() {
        return {
          gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
          connect: vi.fn(),
        };
      }
      resume() {
        return Promise.resolve();
      }
    }
    vi.stubGlobal('AudioContext', FakeContext);
    try {
      const player = createWebAudioPlayer();
      player.play('confirm');
      expect(oscillators).toHaveLength(1);
      player.play('warning');
      expect(oscillators).toHaveLength(3);
      expect(oscillators.every((o) => o.start.mock.calls.length === 1)).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
