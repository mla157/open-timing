import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '../../../test/axe';
import type { FakeHandler } from '../../../test/fake-api';
import { failure, makeEvent, renderAdmin } from '../lib/test-fixtures';

const created = makeEvent({ id: 'e9', name: 'Bergzeitfahren', registrationCount: 0 });

const handlers = (): Record<string, FakeHandler> => ({
  'POST /api/events': { status: 201, body: { event: created } },
  'GET /api/events/e9': { body: { event: created } },
});

async function openForm() {
  const view = renderAdmin('/admin/events/new', handlers());
  await screen.findByRole('heading', { level: 1, name: 'Neue Veranstaltung' });
  return view;
}

describe('event form: validation before it sends (Req 2.1)', () => {
  it('lists every missing required entry, links each to its field and sends nothing', async () => {
    const user = userEvent.setup();
    const { calls } = await openForm();
    await user.click(screen.getByRole('button', { name: 'Veranstaltung anlegen' }));

    const summary = await screen.findByRole('alert');
    expect(
      within(summary)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([
      'Name der Veranstaltung: Bitte füllen Sie dieses Feld aus.',
      'Datum der Veranstaltung: Bitte füllen Sie dieses Feld aus.',
      'Ort: Bitte füllen Sie dieses Feld aus.',
      'Anmeldeschluss: Bitte füllen Sie dieses Feld aus.',
    ]);
    expect(document.activeElement).toBe(summary);
    for (const label of [/Name der Veranstaltung/, /Datum der Veranstaltung/, /^Ort/]) {
      expect(screen.getByLabelText(label).getAttribute('aria-invalid')).toBe('true');
    }
    expect(calls.some((call) => call.method === 'POST')).toBe(false);

    await user.click(within(summary).getAllByRole('link')[2] as HTMLElement);
    expect(document.activeElement).toBe(screen.getByLabelText(/^Ort/));
  });

  it('checks the optional numbers', async () => {
    const user = userEvent.setup();
    await openForm();
    await user.type(screen.getByLabelText(/Teilnehmerlimit/), '0');
    await user.type(screen.getByLabelText(/Startintervall/), 'abc');
    await user.type(screen.getByLabelText(/Höchstzahl Zeiten/), '-2');
    await user.clear(screen.getByLabelText(/Schwelle für die Uhrensynchronisation/));
    await user.click(screen.getByRole('button', { name: 'Veranstaltung anlegen' }));

    const summary = (await screen.findByRole('alert')).textContent ?? '';
    expect(summary).toContain('Teilnehmerlimit: Der Wert muss mindestens 1 sein.');
    expect(summary).toContain('Startintervall (Sekunden): Bitte geben Sie eine Zahl an');
    expect(summary).toContain('Höchstzahl Zeiten je Startnummer und Art:');
    expect(summary).toContain(
      'Schwelle für die Uhrensynchronisation (Millisekunden): Bitte füllen Sie dieses Feld aus.',
    );
  });

  it('refuses a date that does not exist', async () => {
    const user = userEvent.setup();
    await openForm();
    fireEvent.change(screen.getByLabelText(/Anmeldeschluss/), {
      target: { value: '2027-02-31T10:00' },
    });
    await user.click(screen.getByRole('button', { name: 'Veranstaltung anlegen' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Anmeldeschluss:');
  });

  it('preselects milliseconds as the time resolution (Req 19.1)', async () => {
    await openForm();
    expect((screen.getByLabelText(/Zeitauflösung/) as HTMLSelectElement).value).toBe(
      'milliseconds',
    );
    expect((screen.getByLabelText(/Alter berechnen/) as HTMLSelectElement).value).toBe(
      'event_date',
    );
  });

  it('has no accessibility violations, also with errors shown', async () => {
    const user = userEvent.setup();
    const { container } = await openForm();
    await expectNoA11yViolations(container);
    await user.click(screen.getByRole('button', { name: 'Veranstaltung anlegen' }));
    await screen.findByRole('alert');
    await expectNoA11yViolations(container);
  });
});

describe('event form: creating the event (Req 2.1, 2.6)', () => {
  async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText(/Name der Veranstaltung/), '  Bergzeitfahren ');
    fireEvent.change(screen.getByLabelText(/Datum der Veranstaltung/), {
      target: { value: '2027-06-20' },
    });
    await user.type(screen.getByLabelText(/^Ort/), 'Hinterzarten');
    fireEvent.change(screen.getByLabelText(/Anmeldeschluss/), {
      target: { value: '2027-06-15T18:30' },
    });
  }

  it('sends the entries in the units of the API and opens the new event', async () => {
    const user = userEvent.setup();
    const { calls } = await openForm();
    await fillRequired(user);
    await user.type(screen.getByLabelText(/Teilnehmerlimit/), '120');
    await user.type(screen.getByLabelText(/Startintervall/), '0,5');
    await user.selectOptions(screen.getByLabelText(/Zeitauflösung/), 'hundredths');
    await user.click(screen.getByLabelText(/Anmeldung sofort öffnen/));
    await user.click(screen.getByRole('button', { name: 'Veranstaltung anlegen' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Einstellungen' })).toBeTruthy();
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({
      name: 'Bergzeitfahren',
      date: '2027-06-20',
      location: 'Hinterzarten',
      registrationDeadline: new Date(2027, 5, 15, 18, 30).getTime(),
      registrationOpen: true,
      ageBasis: 'event_date',
      timeResolution: 'hundredths',
      syncThresholdMs: 100,
      emailConfirmationEnabled: false,
      participantLimit: 120,
      startInterval: 500,
    });
    expect(await screen.findByText(/Die Veranstaltung wurde angelegt/)).toBeTruthy();
  });

  it('leaves out empty optional entries and the privacy notice (the server has a default)', async () => {
    const user = userEvent.setup();
    const { calls } = await openForm();
    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Veranstaltung anlegen' }));
    await screen.findByRole('heading', { level: 1, name: 'Einstellungen' });
    const body = calls.find((call) => call.method === 'POST')?.body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(
      [
        'ageBasis',
        'date',
        'emailConfirmationEnabled',
        'location',
        'name',
        'registrationDeadline',
        'registrationOpen',
        'syncThresholdMs',
        'timeResolution',
      ].sort(),
    );
  });

  it('shows the server answer per field and keeps the entries', async () => {
    const user = userEvent.setup();
    renderAdmin('/admin/events/new', {
      ...handlers(),
      'POST /api/events': failure(400, 'validation_error', {
        fields: [{ field: 'date', message: 'must match format "date"' }],
      }),
    });
    await screen.findByRole('heading', { level: 1, name: 'Neue Veranstaltung' });
    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Veranstaltung anlegen' }));
    const summary = await screen.findByRole('alert');
    expect(summary.textContent).toContain(
      'Datum der Veranstaltung: Bitte geben Sie ein gültiges Datum an.',
    );
    await waitFor(() => {
      expect(screen.getByLabelText(/Datum der Veranstaltung/).getAttribute('aria-invalid')).toBe(
        'true',
      );
    });
    expect((screen.getByLabelText(/^Ort/) as HTMLInputElement).value).toBe('Hinterzarten');
  });

  it('shows a lost connection as a message of the form', async () => {
    const user = userEvent.setup();
    renderAdmin('/admin/events/new', {
      'POST /api/events': () => {
        throw new TypeError('network down');
      },
    });
    await screen.findByRole('heading', { level: 1, name: 'Neue Veranstaltung' });
    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Veranstaltung anlegen' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Der Server ist nicht erreichbar.',
    );
  });

  it('works in English', async () => {
    renderAdmin('/admin/events/new', handlers(), { locale: 'en' });
    expect(await screen.findByRole('heading', { level: 1, name: 'New event' })).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Create event' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Name of the event: Please fill in this field.',
    );
  });
});

describe('event form: editing the event', () => {
  const route = '/admin/events/e1/settings';
  const event = makeEvent({ startInterval: 30_000, participantLimit: 100 });

  const edit = (extra: Record<string, FakeHandler> = {}) => ({
    'GET /api/events/e1': { body: { event } },
    ...extra,
  });

  it('shows the saved values in the units of the form', async () => {
    renderAdmin(route, edit());
    expect(await screen.findByDisplayValue('Zeitfahren Testhausen')).toBeTruthy();
    expect((screen.getByLabelText(/Startintervall/) as HTMLInputElement).value).toBe('30');
    expect((screen.getByLabelText(/Teilnehmerlimit/) as HTMLInputElement).value).toBe('100');
    expect((screen.getByLabelText(/Anmeldeschluss/) as HTMLInputElement).value).toBe(
      '2027-05-10T18:00',
    );
  });

  it('sends only what changed and removes an emptied optional setting with null', async () => {
    const user = userEvent.setup();
    const { calls } = renderAdmin(
      route,
      edit({
        'PATCH /api/events/e1': { body: { event: { ...event, name: 'Neuer Name' } } },
      }),
    );
    const name = await screen.findByLabelText(/Name der Veranstaltung/);
    await user.clear(name);
    await user.type(name, 'Neuer Name');
    await user.clear(screen.getByLabelText(/Teilnehmerlimit/));
    await user.clear(screen.getByLabelText(/Startintervall/));
    await user.type(screen.getByLabelText(/Startintervall/), '45');
    await user.click(screen.getByRole('button', { name: 'Änderungen speichern' }));

    expect(await screen.findByText('Die Änderungen wurden gespeichert.')).toBeTruthy();
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      name: 'Neuer Name',
      participantLimit: null,
      startInterval: 45_000,
    });
  });

  it('fills lockout and code length from a transponder preset (roadmap 5.3)', async () => {
    const user = userEvent.setup();
    const { calls } = renderAdmin(route, edit({ 'PATCH /api/events/e1': { body: { event } } }));
    await screen.findByDisplayValue('Zeitfahren Testhausen');
    await user.selectOptions(screen.getByLabelText(/RFID-System/), 'em4100');
    expect((screen.getByLabelText(/Transponder-Sperrzeit/) as HTMLInputElement).value).toBe('2000');
    expect((screen.getByLabelText(/Transponder-Code-Länge/) as HTMLInputElement).value).toBe('10');
    await user.click(screen.getByRole('button', { name: 'Änderungen speichern' }));
    expect(await screen.findByText('Die Änderungen wurden gespeichert.')).toBeTruthy();
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      transponderIntervalMs: 2000,
      transponderCodeLength: 10,
    });
  });

  it('does not send a request when nothing changed', async () => {
    const user = userEvent.setup();
    const { calls } = renderAdmin(route, edit());
    await user.click(await screen.findByRole('button', { name: 'Änderungen speichern' }));
    expect(await screen.findByText('Es gibt keine Änderungen zu speichern.')).toBeTruthy();
    expect(calls.some((call) => call.method === 'PATCH')).toBe(false);
  });

  it('wants a privacy notice for a saved event', async () => {
    const user = userEvent.setup();
    renderAdmin(route, edit());
    await user.clear(await screen.findByLabelText(/Datenschutzhinweis/));
    await user.click(screen.getByRole('button', { name: 'Änderungen speichern' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Datenschutzhinweis: Bitte füllen Sie dieses Feld aus.',
    );
  });
});

describe('event templates (roadmap 4.6)', () => {
  const template = {
    id: 't1',
    ownerId: 'u1',
    name: 'Standard-Zeitfahren',
    settings: {
      type: 'individual_time_trial',
      ageBasis: 'event_date',
      timeResolution: 'hundredths',
      startInterval: 30_000,
      syncThresholdMs: 100,
      certificatesEnabled: true,
      emailConfirmationEnabled: true,
      privacyNotice: 'Template notice',
    },
    ageGroups: [{ name: 'Men', genderFilter: 'male', minValue: 0, maxValue: 99 }],
    createdAt: 0,
  };

  const fillRequired = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.type(screen.getByLabelText(/Name der Veranstaltung/), 'Bergzeitfahren');
    fireEvent.change(screen.getByLabelText(/Datum der Veranstaltung/), {
      target: { value: '2027-06-20' },
    });
    await user.type(screen.getByLabelText(/^Ort/), 'Hinterzarten');
    fireEvent.change(screen.getByLabelText(/Anmeldeschluss/), {
      target: { value: '2027-06-15T18:30' },
    });
  };

  it('pre-fills the create form from a template and sends its id', async () => {
    const user = userEvent.setup();
    const { calls } = renderAdmin('/admin/events/new', {
      ...handlers(),
      'GET /api/event-templates': { body: { templates: [template] } },
    });
    await screen.findByRole('heading', { level: 1, name: 'Neue Veranstaltung' });
    await user.selectOptions(await screen.findByLabelText('Vorlage'), 't1');
    await user.click(screen.getByRole('button', { name: 'Anwenden' }));

    expect((screen.getByLabelText(/Zeitauflösung/) as HTMLSelectElement).value).toBe('hundredths');
    expect((screen.getByLabelText(/Startintervall/) as HTMLInputElement).value).toBe('30');
    expect(screen.getByText(/Die Vorlage „Standard-Zeitfahren“ wurde übernommen/)).toBeTruthy();

    await fillRequired(user);
    await user.click(screen.getByRole('button', { name: 'Veranstaltung anlegen' }));
    await screen.findByRole('heading', { level: 1, name: 'Einstellungen' });
    expect(calls.find((call) => call.method === 'POST')?.body).toMatchObject({
      templateId: 't1',
      timeResolution: 'hundredths',
      startInterval: 30_000,
    });
  });

  it('deletes an applied template after confirmation and resets the form', async () => {
    const user = userEvent.setup();
    const { calls } = renderAdmin('/admin/events/new', {
      ...handlers(),
      'GET /api/event-templates': { body: { templates: [template] } },
      'DELETE /api/event-templates/t1': { status: 204 },
    });
    await screen.findByRole('heading', { level: 1, name: 'Neue Veranstaltung' });
    const select = await screen.findByLabelText('Vorlage');
    await user.selectOptions(select, 't1');
    await user.click(screen.getByRole('button', { name: 'Anwenden' }));
    expect(screen.getByText(/Die Vorlage „Standard-Zeitfahren“ wurde übernommen/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: 'Vorlage löschen' }));
    const dialog = within(
      await screen.findByRole('dialog', {
        name: 'Vorlage „Standard-Zeitfahren“ löschen?',
      }),
    );
    expect(dialog.getByText(/Die Vorlage wird nur aus dieser Liste entfernt/)).toBeTruthy();
    await user.click(dialog.getByRole('button', { name: 'Vorlage löschen' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Neue Veranstaltung' }),
    ).toBeTruthy();
    await waitFor(() => {
      expect(screen.queryByText(/Die Vorlage „Standard-Zeitfahren“ wurde übernommen/)).toBeNull();
      expect((select as HTMLSelectElement).querySelectorAll('option')).toHaveLength(1);
    });
    expect((select as HTMLSelectElement).value).toBe('');
    expect(screen.getByRole('button', { name: 'Vorlage löschen' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(
      calls.some((call) => call.method === 'DELETE' && call.path === '/api/event-templates/t1'),
    ).toBe(true);
  });

  it('keeps the template and shows the error when deleting it fails', async () => {
    const user = userEvent.setup();
    renderAdmin('/admin/events/new', {
      ...handlers(),
      'GET /api/event-templates': { body: { templates: [template] } },
      'DELETE /api/event-templates/t1': failure(403, 'forbidden'),
    });
    await screen.findByRole('heading', { level: 1, name: 'Neue Veranstaltung' });
    const select = await screen.findByLabelText('Vorlage');
    await user.selectOptions(select, 't1');
    await user.click(screen.getByRole('button', { name: 'Vorlage löschen' }));
    const dialog = within(await screen.findByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Vorlage löschen' }));

    expect(await screen.findByText('Sie haben keine Berechtigung für diese Aktion.')).toBeTruthy();
    // The dialog stays open on failure; leave it without deleting and the template is still there.
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Abbrechen' }),
    );
    expect((select as HTMLSelectElement).value).toBe('t1');
    expect((select as HTMLSelectElement).querySelectorAll('option')).toHaveLength(2);
  });

  it('saves the settings of an event as a template', async () => {
    const user = userEvent.setup();
    const { calls } = renderAdmin('/admin/events/e1/settings', {
      'GET /api/events/e1': { body: { event: makeEvent() } },
      'POST /api/event-templates': { status: 201, body: { template } },
    });
    await user.click(await screen.findByRole('button', { name: 'Als Vorlage speichern' }));
    const form = within(await screen.findByRole('dialog', { name: 'Als Vorlage speichern' }));
    const name = form.getByLabelText('Name der Vorlage');
    await user.clear(name);
    await user.type(name, 'Meine Vorlage');
    await user.click(form.getByRole('button', { name: 'Speichern' }));

    expect(await screen.findByText('Die Vorlage „Meine Vorlage“ wurde gespeichert.')).toBeTruthy();
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({
      eventId: 'e1',
      name: 'Meine Vorlage',
    });
  });
});
