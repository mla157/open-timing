import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PublicUser } from '../../../api';
import { expectNoA11yViolations } from '../../../test/axe';
import type { FakeHandler, FakeRequest } from '../../../test/fake-api';
import { failure, makeEvent, makeUser, renderAdmin } from '../lib/test-fixtures';

const ROUTE = '/admin/users';
const ADMIN = { roles: ['administrator' as const] };

// The signed-in user of `sessionHandlers` has the id `u1`.
const admin = makeUser({
  id: 'u1',
  email: 'ada@example.org',
  displayName: 'Ada Admin',
  roles: ['administrator'],
});
const olivia = makeUser({ id: 'u2', displayName: 'Olivia Organizer', roles: ['organizer'] });
const tim = makeUser({
  id: 'u3',
  email: 'tim@example.org',
  displayName: 'Tim Zeit',
  roles: ['timekeeper', 'organizer'],
  active: false,
});

/** A fake user server whose list changes when the page creates or updates a user. */
function setup(initial: readonly PublicUser[] = [admin, olivia, tim]) {
  const state = { users: [...initial] };
  const handlers: Record<string, FakeHandler> = {
    'GET /api/users': () => ({ body: { users: state.users } }),
    'GET /api/users/grants': {
      body: {
        grants: [
          // Tim Zeit (u3) keeps times on the sample event.
          { userId: 'u3', eventId: 'e1', eventName: 'Zeitfahren Testhausen', grantedAt: 0 },
        ],
      },
    },
    'POST /api/users': (request: FakeRequest) => {
      const input = request.body as Pick<PublicUser, 'email' | 'displayName' | 'roles'>;
      const created = makeUser({ ...input, id: `u${state.users.length + 1}` });
      state.users.push(created);
      return { status: 201, body: { user: created } };
    },
    'PATCH /api/users/u2': (request: FakeRequest) => {
      const changes = request.body as Partial<PublicUser>;
      state.users = state.users.map((user) => (user.id === 'u2' ? { ...user, ...changes } : user));
      return { body: { user: state.users.find((user) => user.id === 'u2') } };
    },
    'PATCH /api/users/u3': (request: FakeRequest) => {
      const changes = request.body as Partial<PublicUser>;
      state.users = state.users.map((user) => (user.id === 'u3' ? { ...user, ...changes } : user));
      return { body: { user: state.users.find((user) => user.id === 'u3') } };
    },
  };
  return { state, handlers };
}

const table = () => screen.findByRole('table', { name: 'Benutzer' });
const bodyRows = async () =>
  within(await table())
    .getAllByRole('row')
    .slice(1);
const names = async () =>
  (await bodyRows()).map((row) => within(row).getAllByRole('rowheader')[0]?.textContent);
const dialog = (name: string) => screen.findByRole('dialog', { name });

describe('access (Req 10.1)', () => {
  it('lets an administrator in and links the section in the navigation', async () => {
    renderAdmin(ROUTE, setup().handlers, ADMIN);
    expect(await screen.findByRole('heading', { level: 1, name: 'Benutzer' })).toBeTruthy();
    expect(
      within(screen.getByRole('navigation', { name: 'Bereiche der Verwaltung' })).getByRole(
        'link',
        {
          name: 'Benutzer',
        },
      ),
    ).toBeTruthy();
  });

  it.each([['organizer' as const], ['timekeeper' as const]])(
    'shows a %s the "no access" page and never asks for the users',
    async (role) => {
      const { calls } = renderAdmin(ROUTE, setup().handlers, { roles: [role] });
      expect(await screen.findByRole('heading', { level: 1, name: 'Kein Zugriff' })).toBeTruthy();
      expect(screen.queryByRole('table')).toBeNull();
      expect(screen.queryByRole('link', { name: 'Benutzer' })).toBeNull();
      expect(calls.some((call) => call.path === '/api/users')).toBe(false);
    },
  );

  it('keeps the section out of the navigation of an organizer', async () => {
    renderAdmin('/admin', { 'GET /api/events': { body: { events: [makeEvent()] } } });
    await screen.findByRole('link', { name: 'Zeitfahren Testhausen' });
    expect(screen.queryByRole('link', { name: 'Benutzer' })).toBeNull();
  });
});

describe('user list', () => {
  it('lists name, email, roles and status of every user', async () => {
    renderAdmin(ROUTE, setup().handlers, ADMIN);
    expect(await names()).toEqual(['Ada Admin', 'Olivia Organizer', 'Tim Zeit']);
    const [, second, third] = (await bodyRows()) as HTMLElement[];
    expect(within(second as HTMLElement).getByText('olivia@example.org')).toBeTruthy();
    expect(within(second as HTMLElement).getByText('Veranstalter')).toBeTruthy();
    expect(within(second as HTMLElement).getByText('aktiv')).toBeTruthy();
    expect(within(third as HTMLElement).getByText('Zeitnehmer, Veranstalter')).toBeTruthy();
    // The state is written out, not only coloured (WCAG 1.4.1).
    expect(within(third as HTMLElement).getByText('deaktiviert')).toBeTruthy();
  });

  it('shows a lockout of the login', async () => {
    const locked = makeUser({
      id: 'u4',
      displayName: 'Lars Locked',
      lockedUntil: Date.now() + 600_000,
    });
    renderAdmin(ROUTE, setup([admin, locked]).handlers, ADMIN);
    expect(await screen.findByText(/^gesperrt bis /)).toBeTruthy();
  });

  it('offers to deactivate an active user and to activate an inactive one', async () => {
    renderAdmin(ROUTE, setup().handlers, ADMIN);
    await table();
    expect(
      screen.getByRole('button', { name: 'Benutzer Olivia Organizer deaktivieren' }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Benutzer Tim Zeit aktivieren' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Benutzer Tim Zeit deaktivieren' })).toBeNull();
  });

  it('shows the loading state, then an error with a retry', async () => {
    const { handlers } = setup();
    let answers = 0;
    renderAdmin(
      ROUTE,
      {
        ...handlers,
        'GET /api/users': () =>
          answers++ === 0 ? failure(500, 'internal_error') : { body: { users: [admin] } },
      },
      ADMIN,
    );
    expect(await screen.findByRole('status')).toBeTruthy();
    expect(await screen.findByText('Die Daten konnten nicht geladen werden.')).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await names()).toEqual(['Ada Admin']);
  });

  it('has no accessibility violations', async () => {
    const { container } = renderAdmin(ROUTE, setup().handlers, ADMIN);
    await table();
    await expectNoA11yViolations(container);
  });

  it('has no accessibility violations with the dialog open', async () => {
    const user = userEvent.setup();
    const { container } = renderAdmin(ROUTE, setup().handlers, ADMIN);
    await table();
    await user.click(screen.getByRole('button', { name: 'Benutzer anlegen' }));
    await dialog('Benutzer anlegen');
    await expectNoA11yViolations(container);
  });
});

describe('create a user (Req 10.1)', () => {
  it('sends email, display name and roles; without a password the server invites', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers, ADMIN);
    await table();
    await user.click(screen.getByRole('button', { name: 'Benutzer anlegen' }));
    const form = within(await dialog('Benutzer anlegen'));
    // New users start as organizers.
    expect((form.getByRole('checkbox', { name: 'Veranstalter' }) as HTMLInputElement).checked).toBe(
      true,
    );
    await user.type(form.getByLabelText(/^E-Mail-Adresse/), ' neu@example.org ');
    await user.type(form.getByLabelText(/^Anzeigename/), 'Nina Neu');
    await user.click(form.getByRole('checkbox', { name: 'Zeitnehmer' }));
    await user.click(form.getByRole('button', { name: 'Speichern' }));

    expect(await screen.findByText('Der Benutzer Nina Neu wurde gespeichert.')).toBeTruthy();
    expect(calls.find((call) => call.method === 'POST')?.body).toEqual({
      email: 'neu@example.org',
      displayName: 'Nina Neu',
      roles: ['organizer', 'timekeeper'],
    });
    expect(await names()).toContain('Nina Neu');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sends a password when one is typed', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers, ADMIN);
    await table();
    await user.click(screen.getByRole('button', { name: 'Benutzer anlegen' }));
    const form = within(await dialog('Benutzer anlegen'));
    await user.type(form.getByLabelText(/^E-Mail-Adresse/), 'pw@example.org');
    await user.type(form.getByLabelText(/^Anzeigename/), 'Paul Pass');
    await user.type(form.getByLabelText(/^Passwort/), 'correct horse battery');
    await user.click(form.getByRole('button', { name: 'Speichern' }));
    await screen.findByText('Der Benutzer Paul Pass wurde gespeichert.');
    expect(calls.find((call) => call.method === 'POST')?.body).toMatchObject({
      password: 'correct horse battery',
    });
  });

  it('checks the entries before it asks the server', async () => {
    const user = userEvent.setup();
    const { calls } = renderAdmin(ROUTE, setup().handlers, ADMIN);
    await table();
    await user.click(screen.getByRole('button', { name: 'Benutzer anlegen' }));
    const form = within(await dialog('Benutzer anlegen'));
    await user.type(form.getByLabelText(/^E-Mail-Adresse/), 'not-an-email');
    await user.click(form.getByRole('checkbox', { name: 'Veranstalter' }));
    await user.type(form.getByLabelText(/^Passwort/), 'short');
    await user.click(form.getByRole('button', { name: 'Speichern' }));

    await waitFor(() => {
      expect(form.getByLabelText(/^E-Mail-Adresse/).getAttribute('aria-invalid')).toBe('true');
    });
    expect(form.getByLabelText(/^Anzeigename/).getAttribute('aria-invalid')).toBe('true');
    expect(form.getByLabelText(/^Passwort/).getAttribute('aria-invalid')).toBe('true');
    expect(form.getByText('Bitte wählen Sie mindestens eine Rolle.')).toBeTruthy();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('shows a taken email address at the email field', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    renderAdmin(ROUTE, { ...handlers, 'POST /api/users': failure(409, 'email_taken') }, ADMIN);
    await table();
    await user.click(screen.getByRole('button', { name: 'Benutzer anlegen' }));
    const form = within(await dialog('Benutzer anlegen'));
    await user.type(form.getByLabelText(/^E-Mail-Adresse/), 'olivia@example.org');
    await user.type(form.getByLabelText(/^Anzeigename/), 'Doppelt');
    await user.click(form.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(form.getByLabelText(/^E-Mail-Adresse/).getAttribute('aria-invalid')).toBe('true');
    });
    expect(
      form.getAllByText('Für diese E-Mail-Adresse gibt es bereits ein Konto.').length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('shows the validation errors of the server at their fields', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    renderAdmin(
      ROUTE,
      {
        ...handlers,
        'POST /api/users': failure(400, 'validation_error', {
          fields: [
            { field: 'email', message: 'must match format "email"' },
            { field: 'displayName', message: 'must NOT have more than 100 characters' },
          ],
        }),
      },
      ADMIN,
    );
    await table();
    await user.click(screen.getByRole('button', { name: 'Benutzer anlegen' }));
    const form = within(await dialog('Benutzer anlegen'));
    await user.type(form.getByLabelText(/^E-Mail-Adresse/), 'a@b.de');
    await user.type(form.getByLabelText(/^Anzeigename/), 'Name');
    await user.click(form.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => {
      expect(form.getByLabelText(/^Anzeigename/).getAttribute('aria-invalid')).toBe('true');
    });
    expect(form.getByLabelText(/^E-Mail-Adresse/).getAttribute('aria-invalid')).toBe('true');
    expect(form.getByLabelText(/^Passwort/).getAttribute('aria-invalid')).not.toBe('true');
  });

  it('shows a refusal of the server as a message of the form', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    renderAdmin(ROUTE, { ...handlers, 'POST /api/users': failure(403, 'forbidden') }, ADMIN);
    await table();
    await user.click(screen.getByRole('button', { name: 'Benutzer anlegen' }));
    const form = within(await dialog('Benutzer anlegen'));
    await user.type(form.getByLabelText(/^E-Mail-Adresse/), 'a@b.de');
    await user.type(form.getByLabelText(/^Anzeigename/), 'Name');
    await user.click(form.getByRole('button', { name: 'Speichern' }));
    expect(await form.findByText('Sie haben keine Berechtigung für diese Aktion.')).toBeTruthy();
  });
});

describe('edit a user (Req 10.1)', () => {
  it('changes display name and roles but not the email address', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers, ADMIN);
    await table();
    await user.click(screen.getByRole('button', { name: 'Benutzer Olivia Organizer bearbeiten' }));
    const form = within(await dialog('Benutzer bearbeiten'));
    expect(form.queryByLabelText(/^E-Mail-Adresse/)).toBeNull();
    expect(form.getByText('olivia@example.org')).toBeTruthy();
    await user.clear(form.getByLabelText(/^Anzeigename/));
    await user.type(form.getByLabelText(/^Anzeigename/), 'Olivia Chefin');
    await user.click(form.getByRole('checkbox', { name: 'Administrator' }));
    await user.click(form.getByRole('button', { name: 'Speichern' }));

    expect(await screen.findByText('Der Benutzer Olivia Chefin wurde gespeichert.')).toBeTruthy();
    expect(calls.find((call) => call.method === 'PATCH')?.body).toEqual({
      displayName: 'Olivia Chefin',
      roles: ['administrator', 'organizer'],
    });
  });
});

describe('deactivate and reactivate (Req 10.7)', () => {
  it('asks first, then deactivates the user', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers, ADMIN);
    await table();
    await user.click(
      screen.getByRole('button', { name: 'Benutzer Olivia Organizer deaktivieren' }),
    );
    const confirm = within(await dialog('Olivia Organizer deaktivieren?'));
    expect(confirm.getByText(/Alle Sitzungen des Benutzers werden beendet/)).toBeTruthy();
    expect(confirm.queryByText(/Das ist Ihr eigenes Konto/)).toBeNull();
    expect(calls.some((call) => call.method === 'PATCH')).toBe(false);
    await user.click(confirm.getByRole('button', { name: 'Deaktivieren' }));

    expect(
      await screen.findByText('Der Benutzer Olivia Organizer wurde deaktiviert.'),
    ).toBeTruthy();
    expect(calls.find((call) => call.method === 'PATCH')).toMatchObject({
      path: '/api/users/u2',
      body: { active: false },
    });
    expect(
      await screen.findByRole('button', { name: 'Benutzer Olivia Organizer aktivieren' }),
    ).toBeTruthy();
  });

  it('keeps the user active when the administrator cancels', async () => {
    const user = userEvent.setup();
    const { calls } = renderAdmin(ROUTE, setup().handlers, ADMIN);
    await table();
    await user.click(
      screen.getByRole('button', { name: 'Benutzer Olivia Organizer deaktivieren' }),
    );
    await user.click(
      within(await dialog('Olivia Organizer deaktivieren?')).getByRole('button', {
        name: 'Abbrechen',
      }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(calls.some((call) => call.method === 'PATCH')).toBe(false);
  });

  it('warns before the administrator deactivates their own account', async () => {
    const user = userEvent.setup();
    renderAdmin(ROUTE, setup().handlers, ADMIN);
    await table();
    await user.click(screen.getByRole('button', { name: 'Benutzer Ada Admin deaktivieren' }));
    const confirm = within(await dialog('Ada Admin deaktivieren?'));
    expect(confirm.getByText(/Das ist Ihr eigenes Konto/)).toBeTruthy();
  });

  it('shows the refusal for the last active administrator', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    renderAdmin(
      ROUTE,
      { ...handlers, 'PATCH /api/users/u1': failure(409, 'last_administrator') },
      ADMIN,
    );
    await table();
    await user.click(screen.getByRole('button', { name: 'Benutzer Ada Admin deaktivieren' }));
    await user.click(
      within(await dialog('Ada Admin deaktivieren?')).getByRole('button', { name: 'Deaktivieren' }),
    );
    expect(
      await screen.findByText('Es muss mindestens ein aktiver Administrator bleiben.'),
    ).toBeTruthy();
    expect(screen.queryByText('Der Benutzer Ada Admin wurde deaktiviert.')).toBeNull();
  });

  it('reactivates a deactivated user at once', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers, ADMIN);
    await table();
    await user.click(screen.getByRole('button', { name: 'Benutzer Tim Zeit aktivieren' }));

    expect(await screen.findByText('Der Benutzer Tim Zeit ist wieder aktiv.')).toBeTruthy();
    expect(calls.find((call) => call.method === 'PATCH')).toMatchObject({
      path: '/api/users/u3',
      body: { active: true },
    });
    expect(
      await screen.findByRole('button', { name: 'Benutzer Tim Zeit deaktivieren' }),
    ).toBeTruthy();
  });
});

describe('bulk import and role overview (roadmap 4.4)', () => {
  it('shows roles and timekeeper grants per user in the overview', async () => {
    renderAdmin(ROUTE, setup().handlers, ADMIN);
    const overview = await screen.findByRole('table', {
      name: 'Rollen und Zugriffe je Benutzer',
    });
    const timRow = within(overview)
      .getAllByRole('row')
      .find((row) => within(row).queryByRole('rowheader', { name: 'Tim Zeit' }) !== null);
    expect(timRow).toBeDefined();
    expect(within(timRow as HTMLElement).getByText('Zeitfahren Testhausen')).toBeTruthy();
  });

  it('imports a CSV and shows the report', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    let sent: unknown;
    handlers['POST /api/users/import'] = (request: FakeRequest) => {
      sent = request.body;
      return {
        body: {
          total: 2,
          created: 1,
          skipped: 1,
          rejected: [{ row: 2, line: 3, column: 'roles', message: 'Unknown role "root".' }],
        },
      };
    };
    renderAdmin(ROUTE, handlers, ADMIN);
    await table();
    await user.click(screen.getByRole('button', { name: 'Benutzer importieren' }));
    const form = within(await dialog('Benutzer aus CSV importieren'));
    const file = new File(
      ['email,display_name,roles\nnew@example.org,New,organizer\nx@example.org,X,root\n'],
      'users.csv',
      { type: 'text/csv' },
    );
    await user.upload(form.getByLabelText('CSV-Datei'), file);
    await user.click(form.getByRole('button', { name: 'Importieren' }));

    expect(await form.findByText(/1 von 2 Zeilen angelegt, 1 übersprungen/)).toBeTruthy();
    expect(form.getByText('Unknown role "root".')).toBeTruthy();
    expect((sent as { csv: string }).csv).toContain('new@example.org');
  });
});
