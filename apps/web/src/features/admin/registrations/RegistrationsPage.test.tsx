import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { RegistrationView } from '../../../api';
import { expectNoA11yViolations } from '../../../test/axe';
import type { FakeHandler, FakeRequest } from '../../../test/fake-api';
import {
  AGE_GROUPS,
  failure,
  makeEvent,
  makeRegistration,
  renderAdmin,
} from '../lib/test-fixtures';
import { PAGE_SIZE } from './RegistrationsPage';

const ROUTE = '/admin/events/e1/registrations';

const anna = makeRegistration('r1', {
  firstName: 'Anna',
  lastName: 'Müller',
  startNumber: 12,
  transponderCode: 'CHIP-0012',
});
const bernd = makeRegistration('r2', {
  firstName: 'Bernd',
  lastName: 'Ärmel',
  gender: 'male',
  birthDate: '2015-01-02',
  assignmentStatus: 'unassigned',
  startNumber: 3,
  participationStatus: 'DNS',
});
const carla = makeRegistration('r3', {
  firstName: 'Carla',
  lastName: 'Zander',
  ageGroupId: 'g1',
});

/** A fake server whose registration list can change while a test runs. */
function setup(initial: RegistrationView[] = [anna, bernd, carla]) {
  const state = { rows: [...initial] };
  const handlers: Record<string, FakeHandler> = {
    'GET /api/events/e1': () => ({
      body: { event: makeEvent({ registrationCount: state.rows.length }) },
    }),
    'GET /api/events/e1/registrations': () => ({
      body: { registrations: state.rows, total: state.rows.length },
    }),
    'GET /api/events/e1/age-groups': { body: { ageGroups: AGE_GROUPS } },
  };
  return { state, handlers };
}

const table = () => screen.findByRole('table', { name: 'Anmeldungen der Veranstaltung' });
const bodyRows = async () =>
  within(await table())
    .getAllByRole('row')
    .slice(1);
const names = async () =>
  (await bodyRows())
    .map((row) => within(row).queryAllByRole('rowheader')[0]?.textContent)
    .filter((name) => name !== undefined);
const dialog = (name: string) => screen.findByRole('dialog', { name });

describe('registration table (Req 4.1)', () => {
  it('lists every registration with start number, age group and status', async () => {
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers);
    expect(await names()).toEqual(['Müller, Anna', 'Ärmel, Bernd', 'Zander, Carla']);
    const [first, second] = await bodyRows();
    expect(within(first as HTMLElement).getByText('W 30-39')).toBeTruthy();
    expect(within(first as HTMLElement).getByText('CHIP-0012')).toBeTruthy();
    expect(within(first as HTMLElement).getByText('12')).toBeTruthy();
    // Without an age group the row says so in words, not only in colour (WCAG 1.4.1).
    expect(within(second as HTMLElement).getByText('nicht zugeordnet')).toBeTruthy();
    expect(within(second as HTMLElement).getByText('DNS (nicht gestartet)')).toBeTruthy();
    expect(screen.getByText('3 von 3 Anmeldungen')).toBeTruthy();
  });

  it('searches names, start numbers and transponder codes while the organizer types', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers);
    await names();
    const search = screen.getByRole('searchbox', { name: /Suche/ });

    await user.type(search, 'armel');
    expect(await names()).toEqual(['Ärmel, Bernd']);
    expect(screen.getByText('1 von 3 Anmeldungen')).toBeTruthy();

    await user.clear(search);
    await user.type(search, '12');
    expect(await names()).toEqual(['Müller, Anna']);

    await user.clear(search);
    await user.type(search, 'chip-00');
    expect(await names()).toEqual(['Müller, Anna']);

    await user.clear(search);
    await user.type(search, 'unbekannt');
    expect(await names()).toEqual([]);
    expect(screen.getByText('Keine Anmeldung passt zu Ihrer Suche.')).toBeTruthy();
  });

  it('sorts by a column and tells assistive technology with aria-sort (WCAG 1.3.1)', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers);
    await names();

    await user.click(screen.getByRole('button', { name: 'Name: Sortierung ändern' }));
    expect(await names()).toEqual(['Ärmel, Bernd', 'Müller, Anna', 'Zander, Carla']);
    expect(screen.getByRole('columnheader', { name: /Name/ }).getAttribute('aria-sort')).toBe(
      'ascending',
    );

    await user.click(screen.getByRole('button', { name: 'Name: Sortierung ändern' }));
    expect(await names()).toEqual(['Zander, Carla', 'Müller, Anna', 'Ärmel, Bernd']);
    expect(screen.getByRole('columnheader', { name: /Name/ }).getAttribute('aria-sort')).toBe(
      'descending',
    );

    await user.click(screen.getByRole('button', { name: 'Startnr.: Sortierung ändern' }));
    // Numbers sort by value (3 before 12), and the registration without a number is last.
    expect(await names()).toEqual(['Ärmel, Bernd', 'Müller, Anna', 'Zander, Carla']);
  });

  it('shows registrations without an age group first when the filter asks for them', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers);
    await names();
    await user.selectOptions(screen.getByLabelText('Zuordnung'), 'unassigned');
    expect(await names()).toEqual(['Ärmel, Bernd']);
    await user.selectOptions(screen.getByLabelText('Zuordnung'), 'assigned');
    expect(await names()).toEqual(['Müller, Anna', 'Zander, Carla']);
  });

  it('applies the filter of the link on the event page (?filter=unassigned)', async () => {
    const { handlers } = setup();
    renderAdmin(`${ROUTE}?filter=unassigned`, handlers);
    expect(await names()).toEqual(['Ärmel, Bernd']);
    expect((screen.getByLabelText('Zuordnung') as HTMLSelectElement).value).toBe('unassigned');
  });

  it('pages a large event instead of rendering every row', async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: PAGE_SIZE * 2 + 20 }, (_, i) =>
      makeRegistration(`m${i}`, {
        firstName: `Vorname${i}`,
        lastName: `Name${String(i).padStart(3, '0')}`,
        startNumber: i + 1,
        createdAt: i,
      }),
    );
    const { handlers } = setup(many);
    renderAdmin(ROUTE, handlers);
    expect(await bodyRows()).toHaveLength(PAGE_SIZE);
    expect(screen.getByText('Seite 1 von 3')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Vorherige Seite' }).hasAttribute('disabled')).toBe(
      true,
    );

    await user.click(screen.getByRole('button', { name: 'Nächste Seite' }));
    expect(screen.getByText('Seite 2 von 3')).toBeTruthy();
    expect((await names())[0]).toBe('Name050, Vorname50');

    // Sorting covers all pages, not only the visible one.
    await user.click(screen.getByRole('button', { name: 'Startnr.: Sortierung ändern' }));
    await user.click(screen.getByRole('button', { name: 'Startnr.: Sortierung ändern' }));
    expect(screen.getByText('Seite 1 von 3')).toBeTruthy();
    expect((await names())[0]).toBe('Name119, Vorname119');

    // A search starts at the first page again.
    await user.click(screen.getByRole('button', { name: 'Nächste Seite' }));
    await user.type(screen.getByRole('searchbox', { name: /Suche/ }), 'Name07');
    expect(await bodyRows()).toHaveLength(10);
    expect(screen.queryByRole('navigation', { name: 'Seiten der Anmeldungen' })).toBeNull();
  });

  it('has no accessibility violations', async () => {
    const { handlers } = setup();
    const { container } = renderAdmin(ROUTE, handlers);
    await names();
    await expectNoA11yViolations(container, { fullPage: false });
  });
});

describe('adding a registration (Req 4.2)', () => {
  async function openDialog(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: 'Anmeldung hinzufügen' }));
    return within(await dialog('Anmeldung hinzufügen'));
  }

  async function fillValid(
    form: ReturnType<typeof within>,
    user: ReturnType<typeof userEvent.setup>,
  ) {
    await user.type(form.getByLabelText(/Vorname/), 'Dora');
    await user.type(form.getByLabelText(/Nachname/), 'Neumann');
    fireEvent.change(form.getByLabelText(/Geburtsdatum/), { target: { value: '1988-09-30' } });
    await user.selectOptions(form.getByLabelText(/Geschlecht/), 'female');
    await user.type(form.getByLabelText(/Kontakt/), 'dora@example.org');
    await user.click(form.getByLabelText(/Einwilligung/));
  }

  it('checks the entries and lists every problem with a link to its field', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    const form = await openDialog(user);
    await user.click(form.getByRole('button', { name: 'Speichern' }));

    const summary = form.getByRole('alert');
    expect(
      within(summary)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([
      'Vorname: Bitte füllen Sie dieses Feld aus.',
      'Nachname: Bitte füllen Sie dieses Feld aus.',
      'Geburtsdatum: Bitte füllen Sie dieses Feld aus.',
      'Geschlecht: Bitte füllen Sie dieses Feld aus.',
      'Kontakt: Bitte füllen Sie dieses Feld aus.',
      'Die Einwilligung der Person zur Verarbeitung ihrer Daten liegt vor: Bitte bestätigen Sie, dass die Einwilligung vorliegt.',
    ]);
    expect(document.activeElement).toBe(summary);
    expect(form.getByLabelText(/Vorname/).getAttribute('aria-invalid')).toBe('true');
    expect(calls.some((call) => call.method === 'POST')).toBe(false);

    // The link moves focus to the control with the problem.
    await user.click(within(summary).getAllByRole('link')[0] as HTMLElement);
    expect(document.activeElement).toBe(form.getByLabelText(/Vorname/));
  });

  it('creates the registration, closes the dialog, returns focus and refreshes the table', async () => {
    const user = userEvent.setup();
    const { handlers, state } = setup();
    const dora = makeRegistration('r4', { firstName: 'Dora', lastName: 'Neumann' });
    handlers['POST /api/events/e1/registrations'] = () => {
      state.rows.push(dora);
      return { status: 201, body: { registration: dora } };
    };
    const { calls } = renderAdmin(ROUTE, handlers);
    const form = await openDialog(user);
    await fillValid(form, user);
    await user.type(form.getByLabelText(/Transponder-Code/), ' CHIP-77 ');
    await user.click(form.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    const post = calls.find((call) => call.method === 'POST');
    expect(post?.body).toEqual({
      firstName: 'Dora',
      lastName: 'Neumann',
      birthDate: '1988-09-30',
      gender: 'female',
      contact: 'dora@example.org',
      consent: true,
      transponderCode: 'CHIP-77',
    });
    expect(
      await screen.findByText('Die Anmeldung von Dora Neumann wurde gespeichert.'),
    ).toBeTruthy();
    expect(await names()).toContain('Neumann, Dora');
    // Focus returns to the control that opened the dialog (WCAG 2.4.3).
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Anmeldung hinzufügen' }),
    );
  });

  it('adds a late entry with the suggested start number and start time', async () => {
    const user = userEvent.setup();
    const { handlers, state } = setup([anna, bernd, { ...carla, startTime: 1_700_000_000_000 }]);
    const dora = makeRegistration('r4', { firstName: 'Dora', lastName: 'Neumann' });
    handlers['POST /api/events/e1/registrations'] = () => {
      state.rows.push(dora);
      return { status: 201, body: { registration: dora } };
    };
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('button', { name: 'Nachmeldung' }));
    const form = within(await dialog('Nachmeldung erfassen'));
    // The highest start number is 12, so the late entry gets 13; the start time follows the
    // latest one by the default interval of one minute.
    expect((form.getByLabelText(/Startnummer/) as HTMLInputElement).value).toBe('13');
    expect((form.getByLabelText(/Startzeit/) as HTMLInputElement).value).not.toBe('');
    await fillValid(form, user);
    await user.click(form.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    const post = calls.find((call) => call.method === 'POST');
    expect(post?.body).toMatchObject({ startNumber: 13, startTime: 1_700_000_060_000 });
  });

  it('names each invalid field the server rejects', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['POST /api/events/e1/registrations'] = failure(400, 'validation_error', {
      fields: [
        { field: 'birthDate', message: 'must match format "date"' },
        { field: 'contact', message: 'must NOT have more than 254 characters' },
      ],
    });
    renderAdmin(ROUTE, handlers);
    const form = await openDialog(user);
    await fillValid(form, user);
    await user.click(form.getByRole('button', { name: 'Speichern' }));

    const summary = await form.findByRole('alert');
    expect(summary.textContent).toContain('Geburtsdatum: Bitte geben Sie ein gültiges Datum an.');
    expect(summary.textContent).toContain('Kontakt: Bitte geben Sie höchstens 254 Zeichen ein.');
    expect(form.getByLabelText(/Geburtsdatum/).getAttribute('aria-invalid')).toBe('true');
    expect(form.getByLabelText(/Kontakt/).getAttribute('aria-invalid')).toBe('true');
    expect(form.getByLabelText(/Vorname/).getAttribute('aria-invalid')).toBeNull();
    // The dialog stays open with the entries, so nothing typed is lost.
    expect((form.getByLabelText(/Vorname/) as HTMLInputElement).value).toBe('Dora');
  });

  it('names the registration that already holds a transponder code (Req 17.10)', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['POST /api/events/e1/registrations'] = failure(409, 'transponder_in_use', {
      message: 'The transponder code is already assigned to Anna Müller (registration r1).',
      fields: [{ field: 'transponderCode', message: 'English text' }],
      registrationId: 'r1',
    });
    renderAdmin(ROUTE, handlers);
    const form = await openDialog(user);
    await fillValid(form, user);
    await user.type(form.getByLabelText(/Transponder-Code/), 'CHIP-0012');
    await user.click(form.getByRole('button', { name: 'Speichern' }));

    const message = 'Der Transponder-Code ist schon Anna Müller zugeordnet (Startnummer: 12).';
    const field = form.getByLabelText(/Transponder-Code/);
    await waitFor(() => {
      expect(field.getAttribute('aria-invalid')).toBe('true');
    });
    expect(form.getByRole('alert').textContent).toContain(message);
    // The error text is also tied to the field itself (WCAG 3.3.1).
    const describedBy = field.getAttribute('aria-describedby') ?? '';
    expect(
      describedBy
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent)
        .join(' '),
    ).toContain(message);
  });

  it('reports a duplicate registration at the name field', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['POST /api/events/e1/registrations'] = failure(409, 'duplicate_registration');
    renderAdmin(ROUTE, handlers);
    const form = await openDialog(user);
    await fillValid(form, user);
    await user.click(form.getByRole('button', { name: 'Speichern' }));
    expect((await form.findByRole('alert')).textContent).toContain(
      'Vorname: Für diese Person (Vorname, Nachname, Geburtsdatum) gibt es bereits eine Anmeldung.',
    );
  });

  it('closes with Escape and gives focus back to the button', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers);
    await openDialog(user);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Anmeldung hinzufügen' }),
    );
  });

  it('has no accessibility violations while the dialog is open', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers);
    await openDialog(user);
    await expectNoA11yViolations(screen.getByRole('dialog'));
  });
});

describe('editing a registration (Req 4.2)', () => {
  it('sends only the changed entries and clears a removed transponder code with null', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['PATCH /api/events/e1/registrations/r1'] = (request: FakeRequest) => ({
      body: { registration: { ...anna, ...(request.body as object) } },
    });
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(
      await screen.findByRole('button', { name: 'Anmeldung von Anna Müller bearbeiten' }),
    );
    const form = within(await dialog('Anmeldung bearbeiten'));
    expect((form.getByLabelText(/Startnummer/) as HTMLInputElement).value).toBe('12');

    await user.clear(form.getByLabelText(/Nachname/));
    await user.type(form.getByLabelText(/Nachname/), 'Meier');
    await user.clear(form.getByLabelText(/Transponder-Code/));
    await user.selectOptions(form.getByLabelText(/Teilnahmestatus/), 'DNF');
    await user.click(form.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      lastName: 'Meier',
      transponderCode: null,
      participationStatus: 'DNF',
    });
    // The button of the row that was edited has the focus again.
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Anmeldung von Anna Müller bearbeiten' }),
    );
  });

  it('closes without a request when nothing changed', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(
      await screen.findByRole('button', { name: 'Anmeldung von Anna Müller bearbeiten' }),
    );
    await user.click(
      within(await dialog('Anmeldung bearbeiten')).getByRole('button', { name: 'Speichern' }),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls.some((call) => call.method === 'PATCH')).toBe(false);
  });
});

describe('deleting a registration (Req 4.3, 12.4)', () => {
  function withDelete() {
    const { handlers, state } = setup();
    handlers['DELETE /api/events/e1/registrations/r2'] = (request: FakeRequest) => {
      if (request.query.get('confirm') !== 'true') {
        return failure(409, 'confirmation_required', { timeRecordCount: 4 });
      }
      state.rows = state.rows.filter((row) => row.id !== 'r2');
      return { status: 204 };
    };
    return { handlers, state };
  }

  it('asks first, naming the time records that go with it, and deletes only after the confirmation', async () => {
    const user = userEvent.setup();
    const { handlers } = withDelete();
    const { calls } = renderAdmin(ROUTE, handlers);
    const opener = await screen.findByRole('button', { name: 'Anmeldung von Bernd Ärmel löschen' });
    await user.click(opener);

    const confirm = within(await dialog('Anmeldung von Bernd Ärmel löschen?'));
    expect(confirm.getByText(/4 Zeiterfassungen/)).toBeTruthy();
    // Focus starts on Cancel, so a stray Enter destroys nothing.
    expect(document.activeElement).toBe(confirm.getByRole('button', { name: 'Abbrechen' }));
    expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(1);

    // Cancel: nothing is deleted and the focus returns to the delete button.
    await user.click(confirm.getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(await names()).toHaveLength(3);

    await user.click(opener);
    await user.click(
      within(await dialog('Anmeldung von Bernd Ärmel löschen?')).getByRole('button', {
        name: 'Löschen',
      }),
    );
    await waitFor(async () => {
      expect(await names()).toEqual(['Müller, Anna', 'Zander, Carla']);
    });
    const deletes = calls.filter((call) => call.method === 'DELETE');
    expect(deletes.map((call) => call.query.get('confirm'))).toEqual([null, null, 'true']);
  });

  it('moves focus to the confirmation message because the row with the focus is gone', async () => {
    const user = userEvent.setup();
    const { handlers } = withDelete();
    renderAdmin(ROUTE, handlers);
    await user.click(
      await screen.findByRole('button', { name: 'Anmeldung von Bernd Ärmel löschen' }),
    );
    await user.click(
      within(await dialog('Anmeldung von Bernd Ärmel löschen?')).getByRole('button', {
        name: 'Löschen',
      }),
    );
    const message = await screen.findByText('Die Anmeldung von Bernd Ärmel wurde gelöscht.');
    await waitFor(() => {
      expect(document.activeElement).toBe(message.closest('.admin-notice'));
    });
  });

  it('shows the error when the server refuses', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['DELETE /api/events/e1/registrations/r2'] = failure(403, 'forbidden');
    renderAdmin(ROUTE, handlers);
    await user.click(
      await screen.findByRole('button', { name: 'Anmeldung von Bernd Ärmel löschen' }),
    );
    expect(await screen.findByText('Sie haben keine Berechtigung für diese Aktion.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('has no accessibility violations in the confirmation', async () => {
    const user = userEvent.setup();
    const { handlers } = withDelete();
    renderAdmin(ROUTE, handlers);
    await user.click(
      await screen.findByRole('button', { name: 'Anmeldung von Bernd Ärmel löschen' }),
    );
    await expectNoA11yViolations(await dialog('Anmeldung von Bernd Ärmel löschen?'));
  });
});

describe('bulk status changes (roadmap 2.4)', () => {
  it('sets the status of the marked registrations and keeps failed ones marked', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const calls: FakeRequest[] = [];
    handlers['PUT /api/events/e1/registrations/r1/participation-status'] = (request) => {
      calls.push(request);
      return { body: { registrationId: 'r1', participationStatus: 'DNS' } };
    };
    handlers['PUT /api/events/e1/registrations/r3/participation-status'] = failure(
      500,
      'internal_error',
    );
    renderAdmin(ROUTE, handlers);
    await names();

    await user.click(screen.getByRole('checkbox', { name: 'Anmeldung von Anna Müller auswählen' }));
    await user.click(
      screen.getByRole('checkbox', { name: 'Anmeldung von Carla Zander auswählen' }),
    );
    expect(screen.getByText('2 Anmeldungen ausgewählt')).toBeTruthy();

    // The status select starts at DNS; apply it to both marked rows.
    await user.click(screen.getByRole('button', { name: 'Status übernehmen' }));
    await waitFor(() => {
      expect(calls).toHaveLength(1);
    });
    expect(calls[0]?.body).toEqual({ participationStatus: 'DNS' });
    expect(await screen.findByText(/1 Anmeldung konnte nicht geändert werden/)).toBeTruthy();
    expect(
      (
        screen.getByRole('checkbox', {
          name: 'Anmeldung von Carla Zander auswählen',
        }) as HTMLInputElement
      ).checked,
    ).toBe(true);
    expect(
      (
        screen.getByRole('checkbox', {
          name: 'Anmeldung von Anna Müller auswählen',
        }) as HTMLInputElement
      ).checked,
    ).toBe(false);
  });

  it('marks all rows of the page at once and can clear them', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers);
    await names();
    await user.click(screen.getByRole('button', { name: 'Alle auf dieser Seite auswählen' }));
    expect(screen.getByText('3 Anmeldungen ausgewählt')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Auswahl aufheben' }));
    expect(screen.getByText('0 Anmeldungen ausgewählt')).toBeTruthy();
  });

  it('has no accessibility violations with a selection', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers);
    await names();
    await user.click(screen.getByRole('checkbox', { name: 'Anmeldung von Anna Müller auswählen' }));
    await expectNoA11yViolations(document.body);
  });
});

describe('CSV import and export (Req 4.5, 4.6)', () => {
  const report = {
    total: 4,
    imported: 2,
    rejected: [
      { row: 2, line: 3, column: 'birth_date', message: 'birth_date must be a real date' },
      { row: 4, message: 'A registration with the same first name already exists.' },
    ],
  };

  async function upload(user: ReturnType<typeof userEvent.setup>, content = 'first_name\nAnna') {
    await user.click(await screen.findByRole('button', { name: 'CSV oder Excel importieren' }));
    const form = within(await dialog('Anmeldungen aus CSV oder Excel importieren'));
    const file = new File([content], 'anmeldungen.csv', { type: 'text/csv' });
    await user.upload(form.getByLabelText('CSV- oder Excel-Datei'), file);
    await user.click(form.getByRole('button', { name: 'Importieren' }));
    return { form, file };
  }

  it('sends the file as it is and lists each rejected row with its reason', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['POST /api/events/e1/registrations/import'] = { body: report };
    const { api, calls } = renderAdmin(ROUTE, handlers);
    const send = vi.spyOn(api.registrations, 'importCsv');
    const { form, file } = await upload(user);

    expect(await form.findByText(/2 von 4 Zeilen wurden importiert\./)).toBeTruthy();
    // The header was read in the browser and guessed as the mapping.
    expect(send).toHaveBeenCalledWith('e1', file, { first_name: 'first_name' }, false);
    expect(calls.some((call) => call.path.endsWith('/import'))).toBe(true);
    expect(form.getByText(/2 Zeilen wurden abgelehnt\./)).toBeTruthy();

    const rejected = form.getByRole('table', { name: 'Abgelehnte Zeilen' });
    const rows = within(rejected).getAllByRole('row').slice(1);
    expect(
      rows.map((row) =>
        within(row)
          .getAllByRole('cell')
          .map((cell) => cell.textContent),
      ),
    ).toEqual([
      ['3', 'birth_date', 'birth_date must be a real date'],
      ['–', '–', 'A registration with the same first name already exists.'],
    ]);
    expect(within(rows[0] as HTMLElement).getByRole('rowheader').textContent).toBe('2');
    // The table of the page was reloaded for the imported rows.
    await waitFor(() => {
      expect(calls.filter((call) => call.path === '/api/events/e1/registrations')).toHaveLength(2);
    });
  });

  it('moves focus to the report so that a screen reader reads it', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['POST /api/events/e1/registrations/import'] = { body: report };
    renderAdmin(ROUTE, handlers);
    const { form } = await upload(user);
    const summary = await form.findByText(/2 von 4 Zeilen/);
    await waitFor(() => {
      expect(document.activeElement).toBe(summary.closest('.admin-notice'));
    });
  });

  it('reports a clean import without a table', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['POST /api/events/e1/registrations/import'] = {
      body: { total: 2, imported: 2, rejected: [] },
    };
    renderAdmin(ROUTE, handlers);
    const { form } = await upload(user);
    expect(await form.findByText(/2 von 2 Zeilen wurden importiert\./)).toBeTruthy();
    expect(form.queryByRole('table')).toBeNull();
  });

  it('previews the import without asking the page to reload', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['POST /api/events/e1/registrations/import'] = { body: report };
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('button', { name: 'CSV oder Excel importieren' }));
    const form = within(await dialog('Anmeldungen aus CSV oder Excel importieren'));
    await user.upload(
      form.getByLabelText('CSV- oder Excel-Datei'),
      new File(['first_name\nAnna'], 'anmeldungen.csv', { type: 'text/csv' }),
    );
    await user.click(form.getByRole('button', { name: 'Prüfen' }));
    expect(await form.findByText('Importvorschau')).toBeTruthy();
    expect(await form.findByText(/Der Import würde 2 von 4 Zeilen anlegen/)).toBeTruthy();
    // The table of the page was not reloaded: nothing was created.
    expect(calls.filter((call) => call.path === '/api/events/e1/registrations')).toHaveLength(1);
  });

  it('explains a file the server rejects as a whole and shows its message', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['POST /api/events/e1/registrations/import'] = failure(400, 'invalid_csv', {
      message: 'Unknown column "vorname".',
    });
    renderAdmin(ROUTE, handlers);
    const { form } = await upload(user, 'vorname\nAnna');
    expect(await form.findByText('Die CSV-Datei ist ungültig.')).toBeTruthy();
    expect(form.getByText('Unknown column "vorname".')).toBeTruthy();
    expect(form.queryByRole('table')).toBeNull();
  });

  it('asks for a file before it sends anything', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('button', { name: 'CSV oder Excel importieren' }));
    const form = within(await dialog('Anmeldungen aus CSV oder Excel importieren'));
    await user.click(form.getByRole('button', { name: 'Importieren' }));
    expect(await form.findByText('Bitte wählen Sie eine Datei aus.')).toBeTruthy();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('exports the registrations as a download', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['GET /api/events/e1/registrations/export'] = {
      body: 'first_name,last_name',
      headers: {
        'Content-Type': 'text/csv',
        'Content-Disposition': 'attachment; filename="registrations-e1.csv"',
      },
    };
    const created: string[] = [];
    URL.createObjectURL = (blob: Blob) => {
      created.push(`blob:${blob.size}`);
      return 'blob:test';
    };
    URL.revokeObjectURL = () => undefined;
    const clicked: string[] = [];
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      clicked.push(this.download);
    };
    try {
      renderAdmin(ROUTE, handlers);
      await user.click(await screen.findByRole('button', { name: 'CSV exportieren' }));
      await waitFor(() => {
        expect(clicked).toEqual(['registrations-e1.csv']);
      });
      expect(created).toHaveLength(1);
    } finally {
      HTMLAnchorElement.prototype.click = click;
    }
  });
});
