import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ApiProvider } from '../../api';
import { AuthProvider } from '../../auth/AuthProvider';
import { I18nProvider } from '../../i18n';
import { expectNoA11yViolations } from '../../test/axe';
import { createFakeApi, type FakeHandler } from '../../test/fake-api';
import AccountPage from './AccountPage';

const user = {
  id: 'u1',
  email: 'olivia@example.org',
  displayName: 'Olivia Organizer',
  roles: ['organizer'],
  active: true,
  failedLoginCount: 0,
  createdAt: 0,
};

const session = (overrides: Partial<{ id: string; current: boolean }> = {}) => ({
  id: overrides.id ?? 's1',
  createdAt: 1_700_000_000_000,
  lastSeenAt: 1_700_000_100_000,
  current: overrides.current ?? true,
});

function server(patch?: FakeHandler, sessions = [session()], demo = false) {
  let current = user;
  return createFakeApi({
    ...(demo
      ? {
          'GET /api/demo': {
            body: {
              enabled: true,
              eventId: 'demo-event',
              accounts: [
                { role: 'administrator', email: 'admin@demo.open-timing.local', password: 'demo' },
              ],
            },
          },
        }
      : {}),
    'GET /api/setup/status': { body: { setupRequired: false } },
    'GET /api/auth/me': () => ({ body: { user: current, eventGrants: [] } }),
    'GET /api/users/me/sessions': { body: { sessions } },
    'PATCH /api/users/me': (request) => {
      if (patch !== undefined) {
        return typeof patch === 'function' ? patch(request) : patch;
      }
      const body = request.body as { displayName?: string };
      current = { ...current, ...(body.displayName ? { displayName: body.displayName } : {}) };
      return { body: { user: current } };
    },
    'POST /api/users/me/sessions/logout-others': { body: undefined },
  });
}

function renderAccount(fake: ReturnType<typeof server>) {
  return render(
    <I18nProvider initialLocale="de">
      <ApiProvider api={fake.api}>
        <MemoryRouter initialEntries={['/account']}>
          <AuthProvider>
            <AccountPage />
          </AuthProvider>
        </MemoryRouter>
      </ApiProvider>
    </I18nProvider>,
  );
}

describe('AccountPage (Req 10.7)', () => {
  it('updates the display name and shows a confirmation', async () => {
    const fake = server();
    renderAccount(fake);
    await screen.findByRole('heading', { level: 1, name: 'Ihr Konto' });
    const userEventSetup = userEvent.setup();
    const field = screen.getByLabelText('Anzeigename');
    await userEventSetup.clear(field);
    await userEventSetup.type(field, 'Olivia Neu');
    await userEventSetup.click(screen.getByRole('button', { name: 'Namen speichern' }));

    expect(await screen.findByText('Ihr Name wurde gespeichert.')).toBeTruthy();
    expect(fake.calls).toContainEqual(
      expect.objectContaining({
        method: 'PATCH',
        path: '/api/users/me',
        body: { displayName: 'Olivia Neu' },
      }),
    );
  });

  it('validates the password change before it sends anything', async () => {
    const fake = server();
    renderAccount(fake);
    await screen.findByRole('heading', { level: 1, name: 'Ihr Konto' });
    const userEventSetup = userEvent.setup();
    await userEventSetup.type(screen.getByLabelText(/^Aktuelles Passwort/), 'old password');
    await userEventSetup.type(screen.getByLabelText(/^Neues Passwort( \*)?$/), 'short');
    await userEventSetup.type(screen.getByLabelText(/^Neues Passwort wiederholen/), 'different');
    await userEventSetup.click(screen.getByRole('button', { name: 'Passwort ändern' }));

    const summary = await screen.findByRole('alert');
    expect(summary.textContent).toContain('mindestens 10 Zeichen');
    expect(summary.textContent).toContain('stimmen nicht überein');
    expect(
      fake.calls.filter((call) => call.method === 'PATCH' && call.path === '/api/users/me'),
    ).toHaveLength(0);
  });

  it('lists sessions and can end the other sessions', async () => {
    const fake = server(undefined, [
      session({ id: 's1', current: true }),
      session({ id: 's2', current: false }),
    ]);
    renderAccount(fake);
    await screen.findByRole('heading', { level: 1, name: 'Ihr Konto' });
    expect(await screen.findByText('Diese Sitzung')).toBeTruthy();
    const userEventSetup = userEvent.setup();
    await userEventSetup.click(screen.getByRole('button', { name: 'Andere Sitzungen beenden' }));

    expect(await screen.findByText('Alle anderen Sitzungen wurden beendet.')).toBeTruthy();
    expect(fake.calls).toContainEqual(
      expect.objectContaining({
        method: 'POST',
        path: '/api/users/me/sessions/logout-others',
      }),
    );
  });

  it('hides the password change and the session controls on a demo instance', async () => {
    renderAccount(server(undefined, undefined, true));
    expect(
      await screen.findByText(
        'Auf dieser Demo-Instanz ist das Passwort für alle Besucher gleich und kann nicht geändert werden.',
      ),
    ).toBeTruthy();
    expect(screen.queryByLabelText(/Aktuelles Passwort/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Passwort ändern' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Andere Sitzungen beenden' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Überall abmelden' })).toBeNull();
    expect(
      screen.getByText(
        'Die Demo-Konten werden von allen Besuchern gemeinsam genutzt. Sitzungen können hier nicht beendet werden.',
      ),
    ).toBeTruthy();
  });

  it('has no automatically detectable accessibility violations', async () => {
    const fake = server(undefined, [
      session({ id: 's1', current: true }),
      session({ id: 's2', current: false }),
    ]);
    const { container } = renderAccount(fake);
    await screen.findByRole('heading', { level: 1, name: 'Ihr Konto' });
    await waitFor(() => {
      expect(screen.queryByText('Diese Sitzung')).not.toBeNull();
    });
    await expectNoA11yViolations(container);
  });
});
