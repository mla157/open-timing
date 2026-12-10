import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api';
import { I18nProvider } from '../../i18n';
import { createFakeApi } from '../../test/fake-api';
import { msOfDay, parseTimeOfDay, withMsOfDay } from './clock';
import { CorrectDialog } from './CorrectDialog';
import type { DisplayRecord } from './display-records';

const effectiveTimeMs = new Date(2026, 5, 15, 10, 32, 5, 120).getTime();

const record: DisplayRecord & { id: string } = {
  id: 't1',
  recordIdentifier: 'r1',
  type: 'finish',
  source: 'online',
  effectiveTimeMs,
  startNumber: 3,
  unassigned: false,
  uncorrected: false,
  flaggedForReview: false,
  pending: false,
};

const corrected = {
  ...record,
  effectiveTimeMs: withMsOfDay(effectiveTimeMs, parseTimeOfDay('10:45:00.000') ?? 0),
};

function setup(handlers = {}) {
  const fake = createFakeApi({
    'PATCH /api/events/e1/time-records/t1': { body: { record: corrected } },
    ...handlers,
  });
  const onCorrected = vi.fn();
  const onClose = vi.fn();
  render(
    <I18nProvider initialLocale="de">
      <ApiProvider api={fake.api}>
        <CorrectDialog eventId="e1" record={record} onClose={onClose} onCorrected={onCorrected} />
      </ApiProvider>
    </I18nProvider>,
  );
  return { fake, onCorrected, onClose };
}

describe('CorrectDialog (Req 5.5)', () => {
  it('sends only the changed time and reports the corrected record', async () => {
    const user = userEvent.setup();
    const { fake, onCorrected } = setup();
    const field = screen.getByRole('textbox', { name: /^Zeit/ });
    await user.clear(field);
    await user.type(field, '10:45:00.000');
    await user.click(screen.getByRole('button', { name: 'Korrektur speichern' }));

    const patch = fake.calls.find(
      (call) => call.method === 'PATCH' && call.path === '/api/events/e1/time-records/t1',
    );
    expect(patch?.body).toEqual({ effectiveTimeMs: corrected.effectiveTimeMs });
    expect(onCorrected).toHaveBeenCalledWith(expect.objectContaining({ id: 't1' }));
  });

  it('rejects an unreadable time without sending anything', async () => {
    const user = userEvent.setup();
    const { fake } = setup();
    const field = screen.getByRole('textbox', { name: /^Zeit/ });
    await user.clear(field);
    await user.type(field, 'noon');
    await user.click(screen.getByRole('button', { name: 'Korrektur speichern' }));

    expect(await screen.findByText(/Geben Sie die Zeit als HH:MM:SS\.mmm ein/)).toBeTruthy();
    expect(fake.calls.some((call) => call.method === 'PATCH')).toBe(false);
  });

  it('closes without a request when nothing changed', async () => {
    const user = userEvent.setup();
    const { fake, onClose } = setup();
    expect(msOfDay(record.effectiveTimeMs)).toBe(parseTimeOfDay('10:32:05.120'));
    await user.click(screen.getByRole('button', { name: 'Korrektur speichern' }));
    expect(onClose).toHaveBeenCalled();
    expect(fake.calls.some((call) => call.method === 'PATCH')).toBe(false);
  });
});
