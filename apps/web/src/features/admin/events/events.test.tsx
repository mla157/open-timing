import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../../../test/axe';
import type { FakeHandler, FakeRequest, FakeResponse } from '../../../test/fake-api';
import { failure, makeEvent, renderAdmin } from '../lib/test-fixtures';

const spring = makeEvent({ id: 'e1', name: 'Frühjahrszeitfahren', date: '2027-04-10' });
const autumn = makeEvent({
  id: 'e2',
  name: 'Herbstzeitfahren',
  date: '2027-10-02',
  registrationOpen: false,
  resultsPublished: true,
  registrationCount: 40,
  unassignedCount: 2,
});

describe('event list (Req 2.1)', () => {
  const handlers = { 'GET /api/events': { body: { events: [spring, autumn] } } };

  it('shows the heading of the backend even before the events are loaded', async () => {
    renderAdmin('/admin', handlers);
    expect(screen.getByRole('heading', { level: 1, name: 'Verwaltung' })).toBeTruthy();
    expect(await screen.findByRole('link', { name: 'Herbstzeitfahren' })).toBeTruthy();
  });

  it('lists the events, newest first, with status and counters', async () => {
    renderAdmin('/admin', handlers);
    const table = await screen.findByRole('table', { name: 'Veranstaltungen' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getByRole('link').textContent)).toEqual([
      'Herbstzeitfahren',
      'Frühjahrszeitfahren',
    ]);
    const autumnRow = rows[0] as HTMLElement;
    expect(within(autumnRow).getByText('geschlossen')).toBeTruthy();
    expect(within(autumnRow).getByText('veröffentlicht')).toBeTruthy();
    expect(within(autumnRow).getByText('40')).toBeTruthy();
    // Registrations without an age group are called out (Req 1.5).
    expect(within(autumnRow).getByText('2')).toBeTruthy();
    expect(
      within(table).getByRole('columnheader', { name: /Datum/ }).getAttribute('aria-sort'),
    ).toBe('descending');
    expect(screen.getByRole('link', { name: 'Neue Veranstaltung' }).getAttribute('href')).toBe(
      '/admin/events/new',
    );
  });

  it('opens an event from its name', async () => {
    renderAdmin('/admin', {
      ...handlers,
      'GET /api/events/e1': { body: { event: spring } },
    });
    await userEvent.setup().click(await screen.findByRole('link', { name: 'Frühjahrszeitfahren' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Einstellungen' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Bereiche der Veranstaltung' })).toBeTruthy();
  });

  it('invites to create the first event', async () => {
    renderAdmin('/admin', { 'GET /api/events': { body: { events: [] } } });
    expect(await screen.findByText(/Es gibt noch keine Veranstaltung/)).toBeTruthy();
  });

  it('explains a failed load and offers to retry', async () => {
    let answers = 0;
    renderAdmin('/admin', {
      'GET /api/events': () =>
        answers++ === 0 ? failure(500, 'internal_error') : { body: { events: [spring] } },
    });
    expect(await screen.findByText('Die Daten konnten nicht geladen werden.')).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByRole('link', { name: 'Frühjahrszeitfahren' })).toBeTruthy();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderAdmin('/admin', handlers);
    await screen.findByRole('table');
    await expectNoA11yViolations(container);
  });
});

describe('event import (Req 15.5)', () => {
  const imported = makeEvent({ id: 'e7', name: 'Importiert' });
  const file = (text: string) => new File([text], 'event.json', { type: 'application/json' });

  async function upload(user: ReturnType<typeof userEvent.setup>, text: string) {
    await user.upload(await screen.findByLabelText('Veranstaltungsdatei (JSON)'), file(text));
    await user.click(screen.getByRole('button', { name: 'Importieren' }));
  }

  it('sends the parsed file and opens the new event with a summary', async () => {
    const user = userEvent.setup();
    const { calls } = renderAdmin('/admin', {
      'GET /api/events': { body: { events: [] } },
      'POST /api/events/import': {
        status: 201,
        body: {
          event: imported,
          imported: { ageGroups: 2, registrations: 30, timeRecords: 5 },
          warnings: ['Results were unpublished: the results password is not part of the export.'],
        },
      },
      'GET /api/events/e7': { body: { event: imported } },
    });
    await upload(user, JSON.stringify({ version: 1, event: { name: 'Importiert' } }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Einstellungen' })).toBeTruthy();
    expect(calls.find((call) => call.path === '/api/events/import')?.body).toEqual({
      version: 1,
      event: { name: 'Importiert' },
    });
    expect(
      await screen.findByText(/Anmeldungen: 30, Altersklassen: 2, Zeiterfassungen: 5/),
    ).toBeTruthy();
    expect(screen.getByText(/Die Ergebnisse sind nicht veröffentlicht/)).toBeTruthy();
  });

  it('refuses a file that is not JSON without asking the server', async () => {
    const user = userEvent.setup();
    const { calls } = renderAdmin('/admin', { 'GET /api/events': { body: { events: [] } } });
    await upload(user, 'this is { not json');
    expect(await screen.findByText('Die Datei enthält kein gültiges JSON.')).toBeTruthy();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('lists what the server found wrong in the file', async () => {
    const user = userEvent.setup();
    renderAdmin('/admin', {
      'GET /api/events': { body: { events: [] } },
      'POST /api/events/import': failure(400, 'invalid_event_json', {
        fields: [
          { field: '(body)', message: 'registrations[3].startNumber: duplicate 5' },
          { field: '(body)', message: 'timeRecords[0].registrationId: unknown registration' },
        ],
      }),
    });
    await upload(user, '{}');
    expect(await screen.findByText('Die Veranstaltungsdatei ist ungültig.')).toBeTruthy();
    expect(screen.getByText('registrations[3].startNumber: duplicate 5')).toBeTruthy();
    expect(screen.getByText('timeRecords[0].registrationId: unknown registration')).toBeTruthy();
  });

  it('asks for a file first', async () => {
    const user = userEvent.setup();
    renderAdmin('/admin', { 'GET /api/events': { body: { events: [] } } });
    await user.click(await screen.findByRole('button', { name: 'Importieren' }));
    expect(await screen.findByText('Bitte wählen Sie eine Datei aus.')).toBeTruthy();
  });
});

describe('event settings page', () => {
  const route = '/admin/events/e1/settings';
  const base = (event = spring): Record<string, FakeHandler> => ({
    'GET /api/events/e1': { body: { event } },
  });

  it('shows the event with its tabs and opens settings by default', async () => {
    renderAdmin('/admin/events/e1', base());
    expect(await screen.findByRole('heading', { level: 1, name: 'Einstellungen' })).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Bereiche der Veranstaltung' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([
      'Einstellungen',
      'Altersklassen',
      'Anmeldungen',
      'Zeiten',
      'Startliste',
      'Ergebnisse',
      'Urkunden',
      'Zeitnehmer',
    ]);
    expect(
      within(nav).getByRole('link', { name: 'Einstellungen' }).getAttribute('aria-current'),
    ).toBe('page');
    expect(screen.getByText('Frühjahrszeitfahren')).toBeTruthy();
    await waitFor(() =>
      expect(document.title).toBe('Einstellungen – Frühjahrszeitfahren – open-timing'),
    );
  });

  it('warns about registrations without an age group and links to them (Req 1.5)', async () => {
    renderAdmin(route, base(makeEvent({ unassignedCount: 2 })));
    const warning = await screen.findByText(/2 Anmeldungen haben keine passende Altersklasse\./);
    const link = within(warning.closest('.alert') as HTMLElement).getByRole('link', {
      name: 'Diese Anmeldungen anzeigen',
    });
    expect(link.getAttribute('href')).toBe('/admin/events/e1/registrations?filter=unassigned');
  });

  it('says that an unknown event was not found', async () => {
    renderAdmin('/admin/events/zzz/settings', {
      'GET /api/events/zzz': failure(404, 'not_found'),
    });
    expect(await screen.findByText('Der Eintrag wurde nicht gefunden.')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Veranstaltung' })).toBeTruthy();
  });

  it('duplicates the event and switches to the copy', async () => {
    const user = userEvent.setup();
    const copy = makeEvent({ id: 'e2', name: 'Frühjahrszeitfahren (Kopie)' });
    const { calls } = renderAdmin(route, {
      ...base(),
      'POST /api/events/e1/clone': { body: { event: copy } },
      // The copy's own page is opened after the clone.
      'GET /api/events/e2': { body: { event: copy } },
    });
    await user.click(await screen.findByRole('button', { name: 'Veranstaltung duplizieren' }));
    const cloneCall = calls.find((call) => call.path === '/api/events/e1/clone');
    expect(cloneCall?.body).toEqual({ name: 'Frühjahrszeitfahren (Kopie)' });
    // The page of the copy opens with the notice (the GET of the copy is not part of this test).
    expect(await screen.findByText(/Die Veranstaltung wurde kopiert\./)).toBeTruthy();
  });

  describe('registration open and closed (Req 2.3)', () => {
    it('closes registration at once and tells the organizer', async () => {
      const user = userEvent.setup();
      const { calls } = renderAdmin(route, {
        ...base(),
        'POST /api/events/e1/registration/close': {
          body: { event: { ...spring, registrationOpen: false } },
        },
      });
      expect(await screen.findByText('Die Anmeldung ist geöffnet.')).toBeTruthy();
      await user.click(screen.getByRole('button', { name: 'Anmeldung schließen' }));
      expect(await screen.findByText('Die Anmeldung ist jetzt geschlossen.')).toBeTruthy();
      expect(screen.getByText('Die Anmeldung ist geschlossen.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Anmeldung öffnen' })).toBeTruthy();
      expect(calls.some((call) => call.path.endsWith('/registration/close'))).toBe(true);
    });

    it('opens registration', async () => {
      const user = userEvent.setup();
      renderAdmin(route, {
        ...base(makeEvent({ registrationOpen: false })),
        'POST /api/events/e1/registration/open': { body: { event: spring } },
      });
      await user.click(await screen.findByRole('button', { name: 'Anmeldung öffnen' }));
      expect(await screen.findByText('Die Anmeldung ist jetzt geöffnet.')).toBeTruthy();
    });

    it('warns that registration stays closed after the deadline or at the limit', async () => {
      renderAdmin(
        route,
        base(
          makeEvent({
            registrationDeadline: new Date(2020, 0, 1).getTime(),
            participantLimit: 3,
            registrationCount: 3,
          }),
        ),
      );
      expect(await screen.findByText(/Der Anmeldeschluss .* ist vorbei/)).toBeTruthy();
      expect(screen.getByText(/Das Teilnehmerlimit ist erreicht/)).toBeTruthy();
    });

    it('shows the address of the registration form', async () => {
      renderAdmin(route, base());
      const link = await screen.findByRole('link', {
        name: `${window.location.origin}/events/e1/register`,
      });
      expect(link.getAttribute('href')).toBe('/events/e1/register');
    });
  });

  describe('deleting an event (Req 2.4)', () => {
    function deleting(answer: (request: FakeRequest) => FakeResponse) {
      return {
        ...base(),
        'GET /api/events': { body: { events: [] } },
        'DELETE /api/events/e1': answer,
      } as Record<string, FakeHandler>;
    }

    it('asks for explicit confirmation naming what is lost, and deletes only after it', async () => {
      const user = userEvent.setup();
      const { calls } = renderAdmin(
        route,
        deleting((request) =>
          request.query.get('confirm') === 'true'
            ? { status: 204 }
            : failure(409, 'confirmation_required', { registrationCount: 12, timeRecordCount: 31 }),
        ),
      );
      const opener = await screen.findByRole('button', { name: 'Veranstaltung löschen' });
      await user.click(opener);

      const confirm = within(
        await screen.findByRole('dialog', { name: '„Frühjahrszeitfahren“ löschen?' }),
      );
      expect(confirm.getByText('12 Anmeldungen')).toBeTruthy();
      expect(confirm.getByText('31 Zeiterfassungen')).toBeTruthy();
      expect(document.activeElement).toBe(confirm.getByRole('button', { name: 'Abbrechen' }));

      // Cancel changes nothing.
      await user.click(confirm.getByRole('button', { name: 'Abbrechen' }));
      expect(document.activeElement).toBe(opener);
      expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(1);

      await user.click(opener);
      await user.click(
        within(await screen.findByRole('dialog')).getByRole('button', {
          name: 'Endgültig löschen',
        }),
      );
      expect(
        await screen.findByText('Die Veranstaltung „Frühjahrszeitfahren“ wurde gelöscht.'),
      ).toBeTruthy();
      expect(
        calls.filter((call) => call.method === 'DELETE').map((call) => call.query.get('confirm')),
      ).toEqual([null, null, 'true']);
    });

    it('asks as well for an event without registrations, but needs no server confirmation', async () => {
      const user = userEvent.setup();
      const { calls } = renderAdmin(route, {
        ...deleting(() => ({ status: 204 })),
        'GET /api/events/e1': { body: { event: makeEvent({ registrationCount: 0 }) } },
      });
      await user.click(await screen.findByRole('button', { name: 'Veranstaltung löschen' }));
      const confirm = within(await screen.findByRole('dialog'));
      expect(confirm.getByText(/enthält keine Anmeldungen/)).toBeTruthy();
      expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
      await user.click(confirm.getByRole('button', { name: 'Endgültig löschen' }));
      expect(await screen.findByText(/wurde gelöscht/)).toBeTruthy();
      expect(calls.filter((call) => call.method === 'DELETE')[0]?.query.has('confirm')).toBe(false);
    });

    it('has no accessibility violations in the confirmation', async () => {
      const user = userEvent.setup();
      renderAdmin(
        route,
        deleting(() =>
          failure(409, 'confirmation_required', { registrationCount: 1, timeRecordCount: 0 }),
        ),
      );
      await user.click(await screen.findByRole('button', { name: 'Veranstaltung löschen' }));
      await expectNoA11yViolations(await screen.findByRole('dialog'));
    });
  });

  describe('anonymizing an event (Req 12.5)', () => {
    const anonymize = (request: FakeRequest): FakeResponse =>
      request.query.get('confirm') === 'true'
        ? { body: { anonymized: 3 } }
        : failure(409, 'confirmation_required', { registrationCount: 3 });

    it('is offered to administrators only', async () => {
      renderAdmin(route, base());
      await screen.findByRole('button', { name: 'Veranstaltung löschen' });
      expect(screen.queryByRole('button', { name: 'Veranstaltung anonymisieren' })).toBeNull();
    });

    it('states that it cannot be undone and anonymizes after the confirmation', async () => {
      const user = userEvent.setup();
      const { calls } = renderAdmin(
        route,
        { ...base(), 'POST /api/events/e1/anonymize': anonymize },
        { roles: ['administrator'] },
      );
      await user.click(await screen.findByRole('button', { name: 'Veranstaltung anonymisieren' }));
      const confirm = within(
        await screen.findByRole('dialog', { name: 'Veranstaltung anonymisieren?' }),
      );
      expect(confirm.getByText('Die Daten von 3 Anmeldungen werden anonymisiert.')).toBeTruthy();
      expect(confirm.getByText(/nicht wiederherstellen/)).toBeTruthy();
      await user.click(confirm.getByRole('button', { name: 'Anonymisieren' }));
      expect(await screen.findByText('3 Anmeldungen wurden anonymisiert.')).toBeTruthy();
      expect(
        calls.filter((call) => call.path.endsWith('/anonymize')).map((c) => c.query.get('confirm')),
      ).toEqual([null, 'true']);
    });

    it('does nothing when the administrator cancels', async () => {
      const user = userEvent.setup();
      const { calls } = renderAdmin(
        route,
        { ...base(), 'POST /api/events/e1/anonymize': anonymize },
        { roles: ['administrator'] },
      );
      await user.click(await screen.findByRole('button', { name: 'Veranstaltung anonymisieren' }));
      await user.click(
        within(await screen.findByRole('dialog')).getByRole('button', { name: 'Abbrechen' }),
      );
      expect(calls.filter((call) => call.path.endsWith('/anonymize'))).toHaveLength(1);
    });
  });

  it('exports the event as JSON', async () => {
    const user = userEvent.setup();
    const download = vi.fn();
    URL.createObjectURL = () => 'blob:x';
    URL.revokeObjectURL = () => undefined;
    const original = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      download(this.download);
    };
    try {
      renderAdmin(route, {
        ...base(),
        'GET /api/events/e1/export': {
          body: { event: {} },
          headers: { 'Content-Disposition': 'attachment; filename="event-e1.json"' },
        },
      });
      await user.click(await screen.findByRole('button', { name: 'Als JSON exportieren' }));
      await waitFor(() => {
        expect(download).toHaveBeenCalledWith('event-e1.json');
      });
    } finally {
      HTMLAnchorElement.prototype.click = original;
    }
  });

  it('shows a failed download next to the button instead of saving an error file', async () => {
    const user = userEvent.setup();
    renderAdmin(route, {
      ...base(),
      'GET /api/events/e1/export': failure(403, 'forbidden'),
    });
    await user.click(await screen.findByRole('button', { name: 'Als JSON exportieren' }));
    expect(await screen.findByText('Sie haben keine Berechtigung für diese Aktion.')).toBeTruthy();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderAdmin(route, base());
    await screen.findByRole('button', { name: 'Veranstaltung löschen' });
    await expectNoA11yViolations(container);
  });
});
