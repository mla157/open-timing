/**
 * Helpers for the tests of the timekeeping page: sample data in the shapes of the API, a fake
 * server that keeps the time records of the event, a fake `EventSource`, and a render function
 * that mounts the page at its route with a fake clock and an in-memory device storage.
 */
import { act, render, type RenderResult } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { vi, type Mock } from 'vitest';
import type { Api, EventView, StartListEntry, TimeRecordUpload, TimeRecordView } from '../../api';
import { createFormatters } from '../../i18n/format';
import {
  createFakeApi,
  type FakeHandler,
  type FakeRequest,
  type FakeResponse,
} from '../../test/fake-api';
import { renderWithProviders } from '../../test/render';
import { formatTimeOfDay } from './clock';
import type { SettingsStorage } from './settings';
import type { SoundKind, SoundPlayer } from './sound';
import { MemorySyncStorage } from './sync';
import { createTestEnvironment, type TestEnvironment } from './sync/test-support';
import TimekeepingPage from './TimekeepingPage';

export const ROUTE = '/events/e1/timekeeping';

export function makeEvent(overrides: Partial<EventView> = {}): EventView {
  return {
    id: 'e1',
    ownerId: 'u1',
    name: 'Zeitfahren Testhausen',
    date: '2027-05-15',
    location: 'Testhausen',
    registrationDeadline: 0,
    registrationOpen: false,
    type: 'individual_time_trial',
    ageBasis: 'event_date',
    timeResolution: 'milliseconds',
    syncThresholdMs: 100,
    certificatesEnabled: false,
    resultsPublished: false,
    emailConfirmationEnabled: false,
    privacyNotice: '',
    hasAccessPassword: false,
    registrationCount: 3,
    unassignedCount: 0,
    ...overrides,
  };
}

export const ANNA: StartListEntry = {
  registrationId: 'r1',
  startNumber: 12,
  firstName: 'Anna',
  lastName: 'Muster',
  participationStatus: 'ok',
  transponderCode: 'T-100',
};
export const BEN: StartListEntry = {
  registrationId: 'r2',
  startNumber: 7,
  firstName: 'Ben',
  lastName: 'Beispiel',
  participationStatus: 'ok',
};

export const START_OF_DAY = 1_700_000_000_000;

export interface ServerOptions {
  env: TestEnvironment;
  event?: EventView;
  startList?: StartListEntry[];
  /** Server clock minus device clock, in ms. `undefined`: the clock endpoint fails. */
  serverOffsetMs?: number | undefined;
  records?: TimeRecordView[];
}

/** A fake server that keeps the records of the event, like the real one does. */
export class FakeEventServer {
  readonly records: TimeRecordView[];
  readonly uploads: TimeRecordUpload[] = [];
  readonly calls: FakeRequest[] = [];
  event: EventView;
  startList: StartListEntry[];
  serverOffsetMs: number | undefined;
  /** The network is gone: every call of the page fails without an answer. */
  networkDown = false;
  /** Answer of the next uploads: a status code to fail with. */
  uploadFailure: { status: number; error: string } | undefined;
  private counter = 0;

  constructor(private readonly options: ServerOptions) {
    this.event = options.event ?? makeEvent();
    this.startList = options.startList ?? [ANNA, BEN];
    this.serverOffsetMs = 'serverOffsetMs' in options ? options.serverOffsetMs : 20;
    this.records = options.records ?? [];
  }

  /** A record as the server returns it. */
  view(upload: TimeRecordUpload): TimeRecordView {
    this.counter += 1;
    const registration = this.startList.find(
      (entry) =>
        (upload.startNumber !== undefined && entry.startNumber === upload.startNumber) ||
        (upload.transponderCode !== undefined && entry.transponderCode === upload.transponderCode),
    );
    return {
      id: `srv-${this.counter}`,
      eventId: 'e1',
      recordIdentifier: upload.recordIdentifier,
      type: upload.type,
      source: upload.source,
      serverReceivedAt: this.options.env.wallMs,
      effectiveTimeMs: upload.deviceTapMs + (upload.appliedOffsetMs ?? 0),
      uncorrected: upload.uncorrected ?? false,
      flaggedForReview: false,
      deleted: false,
      ...(upload.stationId !== undefined ? { stationId: upload.stationId } : {}),
      ...(upload.transponderCode !== undefined ? { transponderCode: upload.transponderCode } : {}),
      ...(registration !== undefined
        ? {
            registrationId: registration.registrationId,
            ...(registration.startNumber !== undefined
              ? { startNumber: registration.startNumber }
              : {}),
          }
        : {}),
    };
  }

  handlers(): Record<string, FakeHandler> {
    const { env } = this.options;
    const guard = (handler: (request: FakeRequest) => FakeResponse) => (request: FakeRequest) => {
      // A thrown error is what `fetch` does when no answer arrives.
      if (this.networkDown) throw new TypeError('Failed to fetch');
      return handler(request);
    };
    return {
      'GET /api/events/e1': () => ({ body: { event: this.event } }),
      'GET /api/events/e1/start-list': () => ({ body: { startList: this.startList } }),
      'GET /api/events/e1/time-records': guard(() => ({
        body: {
          records: [...this.records].sort((a, b) => a.effectiveTimeMs - b.effectiveTimeMs),
        },
      })),
      'POST /api/events/e1/time-records': guard((request) => {
        if (this.uploadFailure !== undefined) {
          const { status, error } = this.uploadFailure;
          return { status, body: { error, message: `server: ${error}` } };
        }
        const { records } = request.body as { records: TimeRecordUpload[] };
        const results = records.map((upload) => {
          this.uploads.push(upload);
          const known = this.records.find((r) => r.recordIdentifier === upload.recordIdentifier);
          if (known !== undefined) {
            return { recordIdentifier: upload.recordIdentifier, status: 'duplicate' as const };
          }
          const record = this.view(upload);
          this.records.push(record);
          return { recordIdentifier: upload.recordIdentifier, status: 'stored' as const, record };
        });
        return {
          body: {
            stored: results.filter((r) => r.status === 'stored').length,
            duplicates: results.filter((r) => r.status === 'duplicate').length,
            discarded: 0,
            results,
          },
        };
      }),
      'POST /api/events/e1/clock-offset': guard(() =>
        this.serverOffsetMs === undefined
          ? { status: 503, body: { error: 'unavailable', message: 'down' } }
          : {
              body: {
                serverReceivedMs: env.wallMs + this.serverOffsetMs,
                serverSentMs: env.wallMs + this.serverOffsetMs,
              },
            },
      ),
    };
  }
}

/** A record of another station (or an organizer's correction base), as the server stores it. */
export function serverRecord(overrides: Partial<TimeRecordView> = {}): TimeRecordView {
  return {
    id: 'srv-x',
    eventId: 'e1',
    recordIdentifier: 'remote-1',
    type: 'finish',
    source: 'online',
    serverReceivedAt: START_OF_DAY,
    effectiveTimeMs: START_OF_DAY - 60_000,
    uncorrected: false,
    flaggedForReview: false,
    deleted: false,
    stationId: 'other-station',
    ...overrides,
  };
}

export class FakeEventSource {
  static instances: FakeEventSource[] = [];
  static get last(): FakeEventSource | undefined {
    return FakeEventSource.instances[FakeEventSource.instances.length - 1];
  }
  readonly listeners = new Map<string, ((event: Event) => void)[]>();
  closed = false;
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, listener: (event: Event) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  close() {
    this.closed = true;
  }
  /** Delivers a message to the page, inside `act` like a real event would be. */
  async emit(type: string, data?: unknown) {
    await act(async () => {
      for (const listener of this.listeners.get(type) ?? []) {
        listener(
          data === undefined
            ? new Event(type)
            : new MessageEvent(type, { data: JSON.stringify(data) }),
        );
      }
      await Promise.resolve();
    });
  }
}

export function installFakeEventSource(): void {
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
}

export class MemorySettings implements SettingsStorage {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

export function fakeSound(): SoundPlayer & { play: Mock<(kind: SoundKind) => void> } {
  return { play: vi.fn<(kind: SoundKind) => void>(), prepare: vi.fn() };
}

export interface RenderedPage extends RenderResult {
  api: Api;
  calls: FakeRequest[];
  env: TestEnvironment;
  server: FakeEventServer;
  storage: MemorySyncStorage;
  settings: MemorySettings;
  sound: ReturnType<typeof fakeSound>;
}

export interface RenderPageOptions extends Partial<Omit<ServerOptions, 'env'>> {
  locale?: string;
  /** Overrides or adds handlers of the fake API. */
  handlers?: Record<string, FakeHandler>;
  /** Set up the station of the device (default: yes, called "Ziel"). */
  station?: string | false;
  env?: TestEnvironment;
  settings?: MemorySettings;
  /** Use the default storage of the hook (memory, `persistent: false`) instead of the fake one. */
  defaultStorage?: boolean;
}

/** Mounts the page at its route. The default station exists, so the page opens ready. */
export async function renderPage(options: RenderPageOptions = {}): Promise<RenderedPage> {
  const env = options.env ?? createTestEnvironment({ startWallMs: START_OF_DAY });
  const storage = new MemorySyncStorage();
  if (options.station !== false) {
    await storage.putStation('e1', {
      stationId: 'station-1',
      stationName: options.station ?? 'Ziel',
    });
  }
  const server = new FakeEventServer({ env, ...options });
  const { api, calls } = createFakeApi({ ...server.handlers(), ...options.handlers });
  const settings = options.settings ?? new MemorySettings();
  const sound = fakeSound();
  const view = renderWithProviders(
    <Routes>
      <Route
        path="/events/:eventId/timekeeping"
        element={
          <TimekeepingPage
            storage={options.defaultStorage === true ? undefined : storage}
            environment={env}
            settingsStorage={settings}
            sound={sound}
          />
        }
      />
    </Routes>,
    { api, route: ROUTE, ...(options.locale !== undefined ? { locale: options.locale } : {}) },
  );
  return { ...view, api, calls, env, server, storage, settings, sound };
}

/** The time of day as the page shows it (German, with milliseconds). */
export function clockText(epochMs: number, digits: 0 | 1 | 2 | 3 = 3, locale = 'de'): string {
  return formatTimeOfDay(createFormatters(locale), epochMs, digits);
}

export { render };
