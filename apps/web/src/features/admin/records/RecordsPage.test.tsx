import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { TimeRecordView } from '../../../api';
import type { FakeHandler, FakeRequest } from '../../../test/fake-api';
import { makeEvent, makeRegistration, renderAdmin } from '../lib/test-fixtures';

const ROUTE = '/admin/events/e1/records';
const at = (minute: number, second = 0, ms = 0): number =>
  new Date(2026, 5, 15, 10, minute, second, ms).getTime();

function makeRecord(overrides: Partial<TimeRecordView> = {}): TimeRecordView {
  return {
    id: 't1',
    eventId: 'e1',
    recordIdentifier: 'r1',
    type: 'finish',
    serverReceivedAt: at(31),
    effectiveTimeMs: at(32, 5, 120),
    source: 'online',
    uncorrected: false,
    flaggedForReview: false,
    deleted: false,
    ...overrides,
  };
}

const anna = makeRegistration('r1', { firstName: 'Anna', lastName: 'Müller', startNumber: 3 });
const assigned = makeRecord({ id: 't1', registrationId: 'r1', startNumber: 3 });
const unassigned = makeRecord({ id: 't2', effectiveTimeMs: at(33), type: 'start' });

function setup(records: TimeRecordView[] = [assigned, unassigned]) {
  const patches: FakeRequest[] = [];
  const handlers: Record<string, FakeHandler> = {
    'GET /api/events/e1': { body: { event: makeEvent() } },
    'GET /api/events/e1/time-records': (request: FakeRequest) => {
      const onlyUnassigned = request.query.get('unassigned') === 'true';
      return {
        body: {
          records: onlyUnassigned
            ? records.filter((record) => record.registrationId === undefined)
            : records,
        },
      };
    },
    'GET /api/events/e1/registrations': {
      body: { registrations: [anna], total: 1 },
    },
    'POST /api/events/e1/time-records/t2/assign': (request: FakeRequest) => {
      patches.push(request);
      return { body: { record: { ...unassigned, registrationId: 'r1', startNumber: 3 } } };
    },
    'DELETE /api/events/e1/time-records/t1': { body: { record: assigned } },
    'DELETE /api/events/e1/time-records/t2': { body: { record: unassigned } },
  };
  return { ...renderAdmin(ROUTE, handlers), patches };
}

describe('records page (Req 5.3, 5.5)', () => {
  it('lists all times with their participant and offers assign only for unassigned ones', async () => {
    setup();
    const table = await screen.findByRole('table', { name: 'Zeiten' });
    expect(within(table).getByText('#3 Anna Müller')).toBeTruthy();
    expect(within(table).getByText('Nicht zugeordnet')).toBeTruthy();
    // One assign button (the unassigned record), two delete buttons.
    expect(within(table).getAllByRole('button', { name: /zuordnen/i })).toHaveLength(1);
    expect(within(table).getAllByRole('button', { name: /löschen/i })).toHaveLength(2);
  });

  it('assigns an unassigned time by start number', async () => {
    const user = userEvent.setup();
    const { patches } = setup();
    const table = await screen.findByRole('table', { name: 'Zeiten' });
    await user.click(within(table).getByRole('button', { name: /zuordnen/i }));
    await user.type(await screen.findByLabelText(/^Startnummer/), '3');
    await user.click(screen.getByRole('button', { name: 'Zuordnen' }));

    expect(patches).toHaveLength(1);
    expect(patches[0]?.body).toEqual({ startNumber: 3 });
    expect(await screen.findByText(/Startnummer 3 zugeordnet/)).toBeTruthy();
  });

  it('filters to the unassigned times through the URL', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole('table', { name: 'Zeiten' });
    await user.selectOptions(screen.getByLabelText('Anzeige'), 'Nur nicht zugeordnete');
    const table = await screen.findByRole('table', { name: 'Zeiten' });
    expect(within(table).queryByText('#3 Anna Müller')).toBeNull();
    expect(within(table).getByText('Nicht zugeordnet')).toBeTruthy();
  });

  it('deletes a time only after the confirmation', async () => {
    const user = userEvent.setup();
    setup();
    const table = await screen.findByRole('table', { name: 'Zeiten' });
    await user.click(within(table).getAllByRole('button', { name: /löschen/i })[0] as HTMLElement);
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Löschen' }));
    expect(await screen.findByText('Die Zeit wurde gelöscht.')).toBeTruthy();
  });
});
