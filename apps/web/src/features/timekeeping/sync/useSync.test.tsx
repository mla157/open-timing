import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { ApiProvider, type Api, type TimeRecordUpload } from '../../../api';
import { createFakeApi } from '../../../test/fake-api';
import { InvalidStationNameError } from './station';
import { MemorySyncStorage } from './storage';
import { createTestEnvironment, type TestEnvironment } from './test-support';
import { useSync, type UseSyncOptions } from './useSync';

function fakeServer(env: TestEnvironment, serverOffsetMs = 50) {
  const uploads: TimeRecordUpload[] = [];
  const { api } = createFakeApi({
    'POST /api/events/e1/clock-offset': () => ({
      body: {
        serverReceivedMs: env.wallMs + serverOffsetMs,
        serverSentMs: env.wallMs + serverOffsetMs,
      },
    }),
    'POST /api/events/e1/time-records': (request) => {
      const { records } = request.body as { records: TimeRecordUpload[] };
      uploads.push(...records);
      return {
        body: {
          stored: records.length,
          duplicates: 0,
          discarded: 0,
          results: records.map((r) => ({ recordIdentifier: r.recordIdentifier, status: 'stored' })),
        },
      };
    },
  });
  return { api, uploads };
}

function render(api: Api, options: Omit<UseSyncOptions, 'eventId'> & { eventId?: string } = {}) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ApiProvider api={api}>{children}</ApiProvider>
  );
  return renderHook((props: UseSyncOptions) => useSync(props), {
    wrapper,
    initialProps: { eventId: 'e1', ...options },
  });
}

describe('useSync', () => {
  it('asks for a station name on first use and goes on once it is saved (Req 18.3)', async () => {
    const env = createTestEnvironment();
    const storage = new MemorySyncStorage();
    const { api } = fakeServer(env);
    const { result } = render(api, { storage, environment: env });

    expect(result.current.status).toBe('loading');
    await waitFor(() => {
      expect(result.current.status).toBe('needs-station');
    });
    expect(result.current.needsStationName).toBe(true);
    expect(result.current.station).toBeUndefined();
    await expect(result.current.record({ type: 'finish' })).rejects.toThrow('not set up');

    let saved;
    await act(async () => {
      saved = await result.current.setStationName('  Ziel  ');
    });
    expect(saved).toMatchObject({ stationName: 'Ziel' });
    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });
    expect(result.current.needsStationName).toBe(false);
    expect(result.current.station).toEqual(saved);
  });

  it('does not ask again on the next visit and keeps the station identifier', async () => {
    const env = createTestEnvironment();
    const storage = new MemorySyncStorage();
    const { api } = fakeServer(env);
    const first = render(api, { storage, environment: env });
    await waitFor(() => {
      expect(first.result.current.status).toBe('needs-station');
    });
    let station;
    await act(async () => {
      station = await first.result.current.setStationName('Start');
    });
    await waitFor(() => {
      expect(first.result.current.status).toBe('ready');
    });
    first.unmount();

    const second = render(api, { storage, environment: env });
    await waitFor(() => {
      expect(second.result.current.status).toBe('ready');
    });
    expect(second.result.current.needsStationName).toBe(false);
    expect(second.result.current.station).toEqual(station);
  });

  it('rejects an empty station name and keeps asking', async () => {
    const env = createTestEnvironment();
    const { api } = fakeServer(env);
    const { result } = render(api, { storage: new MemorySyncStorage(), environment: env });
    await waitFor(() => {
      expect(result.current.status).toBe('needs-station');
    });
    await act(async () => {
      await expect(result.current.setStationName('   ')).rejects.toBeInstanceOf(
        InvalidStationNameError,
      );
    });
    expect(result.current.needsStationName).toBe(true);
  });

  it('records, uploads and reports the pending count and the clock', async () => {
    const env = createTestEnvironment();
    const storage = new MemorySyncStorage();
    const { api, uploads } = fakeServer(env, 50);
    const { result } = render(api, { storage, environment: env, syncThresholdMs: 100 });
    await waitFor(() => {
      expect(result.current.status).toBe('needs-station');
    });
    await act(async () => {
      await result.current.setStationName('Ziel');
    });
    await waitFor(() => {
      expect(result.current.clock.measurement).not.toBeNull();
    });
    expect(result.current.clock.measurement).toMatchObject({ offsetMs: 50 });
    expect(result.current.clock.warnings).toEqual([]);

    await act(async () => {
      await result.current.record({ type: 'finish', startNumber: 12 });
    });
    await waitFor(() => {
      expect(uploads).toHaveLength(1);
    });
    await waitFor(() => {
      expect(result.current.queue.pending).toBe(0);
    });
    expect(uploads[0]).toMatchObject({
      type: 'finish',
      startNumber: 12,
      appliedOffsetMs: 50,
      uncorrected: false,
      stationName: 'Ziel',
    });
    expect(result.current.queue).toMatchObject({ online: true, error: null, blocked: false });
  });

  it('warns with the sync threshold of the event and follows a change of it (Req 18.7, 18.10)', async () => {
    const env = createTestEnvironment();
    const { api } = fakeServer(env, 150);
    const storage = new MemorySyncStorage();
    const { result, rerender } = render(api, { storage, environment: env, syncThresholdMs: 100 });
    await waitFor(() => {
      expect(result.current.status).toBe('needs-station');
    });
    expect(result.current.clock.warnings).toEqual(['not-synchronized']);
    await act(async () => {
      await result.current.setStationName('Ziel');
    });
    await waitFor(() => {
      expect(result.current.clock.warnings).toEqual(['offset-exceeds-threshold']);
    });
    rerender({ eventId: 'e1', storage, environment: env, syncThresholdMs: 200 });
    await waitFor(() => {
      expect(result.current.clock.warnings).toEqual([]);
    });
    expect(result.current.clock.syncThresholdMs).toBe(200);
  });

  it('keeps a station per event: another event asks again', async () => {
    const env = createTestEnvironment();
    const storage = new MemorySyncStorage();
    const { api } = fakeServer(env);
    const { result, rerender } = render(api, { storage, environment: env });
    await waitFor(() => {
      expect(result.current.status).toBe('needs-station');
    });
    await act(async () => {
      await result.current.setStationName('Ziel');
    });
    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });

    rerender({ eventId: 'e2', storage, environment: env });
    await waitFor(() => {
      expect(result.current.status).toBe('needs-station');
    });
    expect(result.current.station).toBeUndefined();

    rerender({ eventId: 'e1', storage, environment: env });
    await waitFor(() => {
      expect(result.current.status).toBe('ready');
    });
    expect(result.current.station?.stationName).toBe('Ziel');
  });

  it('works in memory, and says so, when IndexedDB is not available', async () => {
    const env = createTestEnvironment();
    const { api } = fakeServer(env);
    const { result } = render(api, { environment: env });
    await waitFor(() => {
      expect(result.current.status).toBe('needs-station');
    });
    expect(result.current.persistent).toBe(false);
  });

  it('stops the sync when the page goes away', async () => {
    const env = createTestEnvironment();
    const { api } = fakeServer(env);
    const { result, unmount } = render(api, { storage: new MemorySyncStorage(), environment: env });
    await waitFor(() => {
      expect(result.current.status).toBe('needs-station');
    });
    await act(async () => {
      await result.current.setStationName('Ziel');
    });
    await waitFor(() => {
      expect(result.current.clock.measurement).not.toBeNull();
    });
    expect(env.pendingTimers()).toBeGreaterThan(0); // the next measurement
    unmount();
    expect(env.pendingTimers()).toBe(0);
  });
});
