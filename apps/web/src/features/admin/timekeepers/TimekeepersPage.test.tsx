import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { EventGrantEntry, PublicUser } from '../../../api';
import { expectNoA11yViolations } from '../../../test/axe';
import type { FakeHandler } from '../../../test/fake-api';
import { failure, makeEvent, makeUser, renderAdmin } from '../lib/test-fixtures';

const ROUTE = '/admin/events/e1/timekeepers';
const grantedAt = new Date(2027, 4, 1, 9, 30).getTime();

const tina = makeUser({
  id: 'u10',
  displayName: 'Tina Timer',
  email: 'tina@example.org',
  roles: ['timekeeper'],
});
const tim = makeUser({
  id: 'u11',
  displayName: 'Tim Takt',
  email: 'tim@example.org',
  roles: ['timekeeper'],
});
const gone = makeUser({
  id: 'u12',
  displayName: 'Greta Gesperrt',
  email: 'greta@example.org',
  roles: ['timekeeper'],
  active: false,
});
const olivia = makeUser();

/** A fake server with a list of grants that the PUT and DELETE routes change. */
function setup(
  users: PublicUser[] | 'forbidden' = [olivia, tina, tim, gone],
  initial: EventGrantEntry[] = [{ userId: 'u11', eventId: 'e1', grantedAt }],
) {
  const state = { grants: [...initial] };
  const handlers: Record<string, FakeHandler> = {
    'GET /api/events/e1': { body: { event: makeEvent() } },
    'GET /api/users': users === 'forbidden' ? failure(403, 'forbidden') : { body: { users } },
    'GET /api/events/e1/grants': () => ({ body: { grants: state.grants } }),
  };
  for (const user of [...(users === 'forbidden' ? [] : users), { id: 'u99' }, { id: 'a/b' }]) {
    const path = `/api/events/e1/grants/${encodeURIComponent(user.id)}`;
    handlers[`PUT ${path}`] = () => {
      if (!state.grants.some((g) => g.userId === user.id)) {
        state.grants.push({ userId: user.id, eventId: 'e1', grantedAt: grantedAt + 60000 });
      }
      return { status: 204 };
    };
    handlers[`DELETE ${path}`] = () => {
      state.grants = state.grants.filter((g) => g.userId !== user.id);
      return { status: 204 };
    };
  }
  return { state, handlers };
}

const directory = () =>
  screen.findByRole('table', { name: 'Zeitnehmer und ihr Zugriff auf diese Veranstaltung' });
const grantsTable = () =>
  screen.findByRole('table', { name: 'Zeitnehmer mit Zugriff auf diese Veranstaltung' });
const rowOf = async (table: Promise<HTMLElement>, text: string) => {
  const found = within(await table)
    .getAllByRole('row')
    .find((row) => row.textContent?.includes(text));
  if (found === undefined) throw new Error(`No row with ${text}`);
  return within(found);
};

describe('timekeepers of an administrator (Req 10.8)', () => {
  it('lists the timekeepers with their access to this event', async () => {
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers, { roles: ['administrator'] });
    const table = await directory();
    expect(screen.getByRole('heading', { level: 1, name: 'Zeitnehmer' })).toBeTruthy();
    const rows = within(table).getAllByRole('row').slice(1);
    // Only timekeepers are candidates; inactive ones and other roles do not appear.
    expect(
      rows.map((row) =>
        within(row)
          .getAllByRole('cell')
          .map((c) => c.textContent),
      ),
    ).toEqual([
      ['tina@example.org', 'kein Zugriff', 'Zugriff erteilen'],
      ['tim@example.org', 'hat Zugriff', 'Zugriff entziehen'],
    ]);
    expect(within(rows[0] as HTMLElement).getByRole('rowheader').textContent).toBe('Tina Timer');
    expect(
      within(rows[0] as HTMLElement).getByRole('button', {
        name: 'Zugriff für Tina Timer erteilen',
      }),
    ).toBeTruthy();
    expect(
      within(rows[1] as HTMLElement).getByRole('button', {
        name: 'Zugriff für Tim Takt entziehen',
      }),
    ).toBeTruthy();
    expect(screen.queryByText('Olivia Organizer')).toBeNull();
    expect(screen.queryByText('Greta Gesperrt')).toBeNull();
    expect(screen.queryByText(/Die Benutzerliste sehen nur Administratoren/)).toBeNull();
    await waitFor(() => expect(document.title).toContain('Zeitnehmer – Zeitfahren Testhausen'));
  });

  it('keeps a deactivated timekeeper in the list while the user still has access', async () => {
    const { handlers } = setup([tina, gone], [{ userId: 'u12', eventId: 'e1', grantedAt }]);
    renderAdmin(ROUTE, handlers, { roles: ['administrator'] });
    const row = await rowOf(directory(), 'Greta Gesperrt');
    expect(row.getByText('hat Zugriff')).toBeTruthy();
    expect(row.getByRole('button', { name: 'Zugriff für Greta Gesperrt entziehen' })).toBeTruthy();
  });

  it('grants access to a timekeeper and shows the new state', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin(ROUTE, handlers, { roles: ['administrator'] });
    await directory();
    await user.click(screen.getByRole('button', { name: 'Zugriff für Tina Timer erteilen' }));
    expect(
      await screen.findByText('Tina Timer hat jetzt Zugriff auf diese Veranstaltung.'),
    ).toBeTruthy();
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.path)).toEqual([
      '/api/events/e1/grants/u10',
    ]);
    const row = await rowOf(directory(), 'Tina Timer');
    await waitFor(() => {
      expect(row.getByText('hat Zugriff')).toBeTruthy();
    });
    expect(row.getByRole('button', { name: 'Zugriff für Tina Timer entziehen' })).toBeTruthy();
  });

  it('revokes access and moves focus to the message', async () => {
    const user = userEvent.setup();
    const { handlers, state } = setup();
    const { calls } = renderAdmin(ROUTE, handlers, { roles: ['administrator'] });
    await directory();
    await user.click(screen.getByRole('button', { name: 'Zugriff für Tim Takt entziehen' }));
    const message = await screen.findByText(
      'Tim Takt hat keinen Zugriff mehr auf diese Veranstaltung.',
    );
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual([
      '/api/events/e1/grants/u11',
    ]);
    expect(state.grants).toEqual([]);
    await waitFor(() => {
      expect(document.activeElement).toBe(message.closest('.admin-notice'));
    });
    const row = await rowOf(directory(), 'Tim Takt');
    expect(row.getByText('kein Zugriff')).toBeTruthy();
    expect(row.getByRole('button', { name: 'Zugriff für Tim Takt erteilen' })).toBeTruthy();
  });

  it('explains that the user needs the timekeeper role', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['PUT /api/events/e1/grants/u10'] = failure(400, 'not_a_timekeeper');
    renderAdmin(ROUTE, handlers, { roles: ['administrator'] });
    await directory();
    await user.click(screen.getByRole('button', { name: 'Zugriff für Tina Timer erteilen' }));
    const alert = await screen.findByText('Dieser Benutzer hat nicht die Rolle Zeitnehmer.');
    expect(alert.closest('.alert--error')).not.toBeNull();
    // The row did not change.
    expect((await rowOf(directory(), 'Tina Timer')).getByText('kein Zugriff')).toBeTruthy();
  });

  it('shows other failures of a grant or revoke in words of the page language', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    handlers['PUT /api/events/e1/grants/u10'] = failure(404, 'not_found');
    handlers['DELETE /api/events/e1/grants/u11'] = failure(403, 'forbidden');
    renderAdmin(ROUTE, handlers, { roles: ['administrator'] });
    await directory();
    await user.click(screen.getByRole('button', { name: 'Zugriff für Tina Timer erteilen' }));
    expect(await screen.findByText('Der Eintrag wurde nicht gefunden.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Zugriff für Tim Takt entziehen' }));
    expect(await screen.findByText('Sie haben keine Berechtigung für diese Aktion.')).toBeTruthy();
    expect(screen.queryByText('Der Eintrag wurde nicht gefunden.')).toBeNull();
    // The buttons work again after a failure.
    expect(
      screen
        .getByRole('button', { name: 'Zugriff für Tim Takt entziehen' })
        .hasAttribute('disabled'),
    ).toBe(false);
  });

  it('points an administrator to the user management when there are no timekeepers', async () => {
    const { handlers } = setup([olivia], []);
    renderAdmin(ROUTE, handlers, { roles: ['administrator'] });
    expect(
      await screen.findByText(/Es gibt noch keine Benutzer mit der Rolle Zeitnehmer/),
    ).toBeTruthy();
  });

  it('has no accessibility violations', async () => {
    const { handlers } = setup();
    const { container } = renderAdmin(ROUTE, handlers, { roles: ['administrator'] });
    await directory();
    await expectNoA11yViolations(container);
  });
});

describe('timekeepers of an organizer (Req 10.8)', () => {
  const entries: EventGrantEntry[] = [
    { userId: 'u11', eventId: 'e1', grantedAt },
    { userId: 'u99', eventId: 'e1', grantedAt: grantedAt + 3600000 },
  ];

  it('lists the grants by user id, because organizers cannot list users', async () => {
    const { handlers } = setup('forbidden', entries);
    renderAdmin(ROUTE, handlers);
    expect(await screen.findByText(/Die Benutzerliste sehen nur Administratoren/)).toBeTruthy();
    const table = await grantsTable();
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0] as HTMLElement).getByRole('rowheader').textContent).toBe('u11');
    expect(rows[0]?.textContent).toMatch(/2027/);
    expect(
      within(rows[1] as HTMLElement).getByRole('button', { name: 'Zugriff für u99 entziehen' }),
    ).toBeTruthy();
    expect(screen.getByLabelText('Benutzer-ID des Zeitnehmers')).toBeTruthy();
  });

  it('says so when no timekeeper has access yet', async () => {
    const { handlers } = setup('forbidden', []);
    renderAdmin(ROUTE, handlers);
    expect(
      await screen.findByText('Noch kein Zeitnehmer hat Zugriff auf diese Veranstaltung.'),
    ).toBeTruthy();
  });

  it('asks for a user id before it calls the server', async () => {
    const user = userEvent.setup();
    const { handlers } = setup('forbidden', []);
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('button', { name: 'Zugriff erteilen' }));
    const field = screen.getByLabelText('Benutzer-ID des Zeitnehmers');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Bitte füllen Sie dieses Feld aus.')).toBeTruthy();
    await user.type(field, '   ');
    await user.click(screen.getByRole('button', { name: 'Zugriff erteilen' }));
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('grants access by user id and clears the field', async () => {
    const user = userEvent.setup();
    const { handlers } = setup('forbidden', []);
    const { calls } = renderAdmin(ROUTE, handlers);
    const field = await screen.findByLabelText('Benutzer-ID des Zeitnehmers');
    await user.type(field, '  u99 ');
    await user.click(screen.getByRole('button', { name: 'Zugriff erteilen' }));
    expect(await screen.findByText('Der Zugriff wurde erteilt.')).toBeTruthy();
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.path)).toEqual([
      '/api/events/e1/grants/u99',
    ]);
    expect(
      (await rowOf(grantsTable(), 'u99')).getByRole('button', {
        name: 'Zugriff für u99 entziehen',
      }),
    ).toBeTruthy();
    expect((screen.getByLabelText('Benutzer-ID des Zeitnehmers') as HTMLInputElement).value).toBe(
      '',
    );
    expect(screen.queryByText('Bitte füllen Sie dieses Feld aus.')).toBeNull();
  });

  it('escapes the user id in the path of the request', async () => {
    const user = userEvent.setup();
    const { handlers } = setup('forbidden', []);
    const { calls } = renderAdmin(ROUTE, handlers);
    await user.type(await screen.findByLabelText('Benutzer-ID des Zeitnehmers'), 'a/b');
    await user.click(screen.getByRole('button', { name: 'Zugriff erteilen' }));
    await screen.findByText('Der Zugriff wurde erteilt.');
    expect(calls.find((c) => c.method === 'PUT')?.path).toBe('/api/events/e1/grants/a%2Fb');
  });

  it('keeps the entry and names the problem when the user is not a timekeeper', async () => {
    const user = userEvent.setup();
    const { handlers } = setup('forbidden', []);
    handlers['PUT /api/events/e1/grants/u99'] = failure(400, 'not_a_timekeeper');
    renderAdmin(ROUTE, handlers);
    await user.type(await screen.findByLabelText('Benutzer-ID des Zeitnehmers'), 'u99');
    await user.click(screen.getByRole('button', { name: 'Zugriff erteilen' }));
    expect(await screen.findByText('Dieser Benutzer hat nicht die Rolle Zeitnehmer.')).toBeTruthy();
    expect((screen.getByLabelText('Benutzer-ID des Zeitnehmers') as HTMLInputElement).value).toBe(
      'u99',
    );
  });

  it('says when the user id does not exist', async () => {
    const user = userEvent.setup();
    const { handlers } = setup('forbidden', []);
    handlers['PUT /api/events/e1/grants/u99'] = failure(404, 'not_found');
    renderAdmin(ROUTE, handlers);
    await user.type(await screen.findByLabelText('Benutzer-ID des Zeitnehmers'), 'u99');
    await user.click(screen.getByRole('button', { name: 'Zugriff erteilen' }));
    expect(await screen.findByText('Der Eintrag wurde nicht gefunden.')).toBeTruthy();
  });

  it('revokes access by user id', async () => {
    const user = userEvent.setup();
    const { handlers, state } = setup('forbidden', entries);
    const { calls } = renderAdmin(ROUTE, handlers);
    await grantsTable();
    await user.click(await screen.findByRole('button', { name: 'Zugriff für u99 entziehen' }));
    expect(
      await screen.findByText('u99 hat keinen Zugriff mehr auf diese Veranstaltung.'),
    ).toBeTruthy();
    expect(calls.filter((c) => c.method === 'DELETE').map((c) => c.path)).toEqual([
      '/api/events/e1/grants/u99',
    ]);
    expect(state.grants.map((g) => g.userId)).toEqual(['u11']);
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Zugriff für u99 entziehen' })).toBeNull();
    });
  });

  it('has no accessibility violations', async () => {
    const { handlers } = setup('forbidden', entries);
    const { container } = renderAdmin(ROUTE, handlers);
    await grantsTable();
    await expectNoA11yViolations(container);
  });

  it('has no accessibility violations with an error in the form', async () => {
    const user = userEvent.setup();
    const { handlers } = setup('forbidden', []);
    const { container } = renderAdmin(ROUTE, handlers);
    await user.click(await screen.findByRole('button', { name: 'Zugriff erteilen' }));
    await expectNoA11yViolations(container);
  });
});

describe('loading and failures', () => {
  it('explains a failed load of the grants and offers to retry', async () => {
    const user = userEvent.setup();
    const { handlers, state } = setup();
    const list = handlers['GET /api/events/e1/grants'] as () => never;
    let answers = 0;
    handlers['GET /api/events/e1/grants'] = () =>
      answers++ === 0 ? failure(500, 'internal_error') : list();
    renderAdmin(ROUTE, handlers, { roles: ['administrator'] });
    expect(await screen.findByText('Die Daten konnten nicht geladen werden.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
    expect(await directory()).toBeTruthy();
    expect(state.grants).toHaveLength(1);
  });

  it('does not take a failed user list for a missing permission', async () => {
    const { handlers } = setup();
    handlers['GET /api/users'] = failure(500, 'internal_error');
    renderAdmin(ROUTE, handlers, { roles: ['administrator'] });
    expect(await screen.findByText('Die Daten konnten nicht geladen werden.')).toBeTruthy();
    expect(screen.queryByText(/Die Benutzerliste sehen nur Administratoren/)).toBeNull();
  });

  it('shows a loading indicator until the grants are there', async () => {
    const { handlers } = setup();
    const view = renderAdmin(ROUTE, handlers, { roles: ['administrator'] });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const listGrants = view.api.users.listGrants.bind(view.api.users);
    vi.spyOn(view.api.users, 'listGrants').mockImplementation(async (eventId) => {
      await gate;
      return listGrants(eventId);
    });
    expect(await screen.findByRole('heading', { level: 1, name: 'Zeitnehmer' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Wird geladen');
    expect(screen.queryByRole('table')).toBeNull();
    release();
    expect(await directory()).toBeTruthy();
  });

  it('speaks English when the language is English', async () => {
    const { handlers } = setup();
    renderAdmin(ROUTE, handlers, { roles: ['administrator'], locale: 'en' });
    expect(await screen.findByRole('button', { name: 'Grant access to Tina Timer' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Revoke access of Tim Takt' })).toBeTruthy();
  });
});
