import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/render';
import { SyncStatus, type SyncStatusProps } from './SyncStatus';
import type { QueueError, QueueState } from './sync';
import type { ClockSyncState } from './sync/clock-sync-client';

const IDLE_QUEUE: QueueState = {
  pending: 0,
  online: true,
  uploading: false,
  blocked: false,
  error: null,
  nextRetryAtMs: null,
  lastUploadAtMs: null,
};

const IDLE_CLOCK: ClockSyncState = {
  measurement: null,
  lastSuccessAtMs: null,
  measuring: false,
  failure: null,
  warnings: [],
  syncThresholdMs: 100,
};

function renderStatus(overrides: Partial<SyncStatusProps> = {}) {
  const props: SyncStatusProps = {
    queue: IDLE_QUEUE,
    clock: IDLE_CLOCK,
    persistent: true,
    streamLost: false,
    onFlush: vi.fn(),
    onResume: vi.fn(),
    ...overrides,
  };
  renderWithProviders(<SyncStatus {...props} />);
  return props;
}

describe('SyncStatus upload errors', () => {
  // Every QueueError kind gets its own wording (Req 6.4, 18.7): the organizer must be able to
  // tell a full device storage from an expired session without reading the console.
  const cases: Array<{ error: QueueError; text: RegExp }> = [
    {
      error: { kind: 'network', status: 0, code: 'network_error', message: 'offline' },
      text: /Der Server ist nicht erreichbar/,
    },
    {
      error: { kind: 'server', status: 503, code: 'internal_error', message: 'boom' },
      text: /Status 503/,
    },
    {
      error: { kind: 'storage', status: 0, code: 'storage_error', message: 'quota' },
      text: /Der Gerätespeicher meldet einen Fehler/,
    },
    {
      error: { kind: 'unauthorized', status: 401, code: 'unauthorized', message: 'expired' },
      text: /Die Sitzung ist abgelaufen\. Melden Sie sich erneut an/,
    },
    {
      error: { kind: 'forbidden', status: 403, code: 'forbidden', message: 'nope' },
      text: /darf für diese Veranstaltung keine Zeiten senden/,
    },
    {
      error: {
        kind: 'rejected',
        status: 422,
        code: 'validation_failed',
        message: 'bad record',
        recordIdentifier: 'rec-42',
      },
      text: /abgelehnt \(Kennung rec-42\)/,
    },
  ];

  for (const { error, text } of cases) {
    it(`words a “${error.kind}” failure under the upload-error heading`, () => {
      renderStatus({
        queue: { ...IDLE_QUEUE, pending: 1, error },
      });
      const alert = screen.getByRole('alert');
      expect(alert.textContent).toContain('Upload-Fehler');
      expect(alert.textContent).toMatch(text);
      expect(alert.textContent).toContain('Die Zeiten bleiben auf dem Gerät.');
    });
  }

  it('announces the next retry when one is scheduled', () => {
    renderStatus({
      queue: {
        ...IDLE_QUEUE,
        pending: 1,
        error: { kind: 'network', status: 0, code: 'network_error', message: 'offline' },
        nextRetryAtMs: Date.now(),
      },
    });
    expect(screen.getByRole('alert').textContent).toMatch(/Nächster Versuch um/);
  });
});

describe('SyncStatus actions and warnings', () => {
  it('offers “resume” instead of “upload now” while uploads are blocked, and wires both buttons', async () => {
    const user = userEvent.setup();
    const blocked = renderStatus({
      queue: { ...IDLE_QUEUE, pending: 2, blocked: true },
    });
    await user.click(screen.getByRole('button', { name: 'Upload fortsetzen' }));
    expect(blocked.onResume).toHaveBeenCalledTimes(1);
    expect(blocked.onFlush).not.toHaveBeenCalled();
  });

  it('offers “upload now” for queued records that are not uploading', async () => {
    const user = userEvent.setup();
    const waiting = renderStatus({ queue: { ...IDLE_QUEUE, pending: 2 } });
    await user.click(screen.getByRole('button', { name: 'Jetzt hochladen' }));
    expect(waiting.onFlush).toHaveBeenCalledTimes(1);
    expect(waiting.onResume).not.toHaveBeenCalled();
  });

  it('warns when the device cannot store records persistently and when the live stream is lost', () => {
    renderStatus({ persistent: false, streamLost: true });
    expect(screen.getByText(/nicht dauerhaft speichern/)).toBeTruthy();
    expect(screen.getByText(/keine Verbindung mehr|Live-Verbindung|aktualisiert/)).toBeTruthy();
  });

  it('shows the clock warnings with their measurements', () => {
    renderStatus({
      clock: {
        ...IDLE_CLOCK,
        measurement: { offsetMs: 250, uncertaintyMs: 180 },
        warnings: ['offset-exceeds-threshold', 'uncertainty-exceeds-threshold'],
      },
    });
    expect(screen.getByText(/Uhrabweichung \+250 ms/)).toBeTruthy();
    expect(screen.getByText(/Die Abweichung der Geräteuhr von 250 ms überschreitet/)).toBeTruthy();
    expect(
      screen.getByText(/Die Unsicherheit des Uhrenabgleichs von 180 ms überschreitet/),
    ).toBeTruthy();
  });
});
