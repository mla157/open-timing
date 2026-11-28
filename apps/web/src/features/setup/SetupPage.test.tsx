import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ApiProvider } from '../../api';
import { AuthProvider } from '../../auth/AuthProvider';
import { I18nProvider } from '../../i18n';
import { expectNoA11yViolations } from '../../test/axe';
import { createFakeApi, type FakeHandler } from '../../test/fake-api';
import SetupPage from './SetupPage';

const admin = {
  id: 'u1',
  email: 'admin@example.org',
  displayName: 'Ada Admin',
  roles: ['administrator'],
  active: true,
  failedLoginCount: 0,
  createdAt: 0,
};

/** A server that needs the setup until the administrator was created. */
function server(create?: FakeHandler) {
  let created = false;
  return createFakeApi({
    'GET /api/setup/status': () => ({ body: { setupRequired: !created } }),
    'GET /api/auth/me': () =>
      created
        ? { body: { user: admin, eventGrants: [] } }
        : { status: 401, body: { error: 'unauthorized', message: 'x' } },
    'POST /api/setup/admin':
      create ??
      (() => {
        created = true;
        return { status: 201, body: { user: admin } };
      }),
  });
}

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

function renderSetup(fake: ReturnType<typeof server>, locale = 'de') {
  return render(
    <I18nProvider initialLocale={locale}>
      <ApiProvider api={fake.api}>
        <MemoryRouter initialEntries={['/setup']}>
          <AuthProvider>
            <Routes>
              <Route path="/setup" element={<SetupPage />} />
              <Route path="*" element={<Where />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </ApiProvider>
    </I18nProvider>,
  );
}

async function fillForm(values: {
  name?: string;
  email?: string;
  password?: string;
  confirm?: string;
}) {
  const user = userEvent.setup();
  await screen.findByRole('heading', { level: 1, name: 'Ersteinrichtung' });
  const type = async (label: RegExp, text: string | undefined) => {
    if (text !== undefined && text !== '') await user.type(screen.getByLabelText(label), text);
  };
  await type(/Ihr Name/, values.name);
  await type(/E-Mail-Adresse/, values.email);
  await type(/^Passwort(?! wiederholen)/, values.password);
  await type(/Passwort wiederholen/, values.confirm);
  await user.click(screen.getByRole('button', { name: 'Administrator anlegen' }));
}

describe('SetupPage (Req 10.10)', () => {
  it('lists every missing entry and sends nothing', async () => {
    const fake = server();
    renderSetup(fake);
    await fillForm({});
    const summary = await screen.findByRole('alert');
    expect(within(summary).getAllByRole('link')).toHaveLength(4);
    expect(document.activeElement).toBe(summary);
    expect(fake.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('wants a password of at least 10 characters and two equal entries', async () => {
    renderSetup(server());
    await fillForm({
      name: 'Ada Admin',
      email: 'admin@example.org',
      password: 'kurz',
      confirm: 'anders',
    });
    const summary = await screen.findByRole('alert');
    expect(summary.textContent).toContain('Das Passwort muss mindestens 10 Zeichen lang sein.');
    expect(summary.textContent).toContain('Die beiden Passwörter stimmen nicht überein.');
  });

  it('creates the administrator and opens the backend', async () => {
    const fake = server();
    renderSetup(fake);
    await fillForm({
      name: 'Ada Admin',
      email: 'admin@example.org',
      password: 'a long enough password',
      confirm: 'a long enough password',
    });
    await waitFor(() => {
      expect(screen.getByTestId('where').textContent).toBe('/admin');
    });
    expect(fake.calls.find((call) => call.path === '/api/setup/admin')?.body).toEqual({
      email: 'admin@example.org',
      displayName: 'Ada Admin',
      password: 'a long enough password',
    });
  });

  it('shows the server error when the setup was completed by somebody else', async () => {
    const fake = server({
      status: 409,
      body: { error: 'setup_already_completed', message: 'The first administrator exists.' },
    });
    renderSetup(fake);
    await fillForm({
      name: 'Ada Admin',
      email: 'admin@example.org',
      password: 'a long enough password',
      confirm: 'a long enough password',
    });
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Der erste Administrator wurde bereits angelegt.',
    );
    // The passwords are not kept in the fields after a failure.
    expect((screen.getByLabelText(/^Passwort(?! wiederholen)/) as HTMLInputElement).value).toBe('');
  });

  it('only points to the login when no setup is needed any more', async () => {
    const fake = createFakeApi({
      'GET /api/setup/status': { body: { setupRequired: false } },
      'GET /api/auth/me': { status: 401, body: { error: 'unauthorized', message: 'x' } },
    });
    renderSetup(fake as unknown as ReturnType<typeof server>);
    expect(await screen.findByRole('heading', { level: 1, name: 'Ersteinrichtung' })).toBeTruthy();
    expect(await screen.findByText(/Es gibt bereits einen Administrator/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Zur Anmeldung' }).getAttribute('href')).toBe('/login');
    expect(screen.queryByRole('button', { name: 'Administrator anlegen' })).toBeNull();
  });

  it('is available in English and has no accessibility violations', async () => {
    const { container } = renderSetup(server(), 'en');
    expect(await screen.findByRole('heading', { level: 1, name: 'First-run setup' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create administrator' })).toBeTruthy();
    await expectNoA11yViolations(container);
  });
});
