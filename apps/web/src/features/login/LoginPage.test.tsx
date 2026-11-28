import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, type InitialEntry } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ApiProvider } from '../../api';
import { AuthProvider } from '../../auth/AuthProvider';
import { I18nProvider } from '../../i18n';
import { expectNoA11yViolations } from '../../test/axe';
import { createFakeApi, type FakeHandler, type FakeResponse } from '../../test/fake-api';
import LoginPage from './LoginPage';

const unauthorized: FakeResponse = {
  status: 401,
  body: { error: 'unauthorized', message: 'Authentication required.' },
};

const session = (roles: string[]) => ({
  user: {
    id: 'u1',
    email: 'olivia@example.org',
    displayName: 'Olivia Organizer',
    roles,
    active: true,
    failedLoginCount: 0,
    createdAt: 0,
  },
  eventGrants: [],
});

/** A fake server in which `/api/auth/me` answers 401 until the login succeeded. */
function server(roles: string[], login?: FakeHandler) {
  let loggedIn = false;
  return createFakeApi({
    'GET /api/setup/status': { body: { setupRequired: false } },
    'GET /api/auth/me': () => (loggedIn ? { body: session(roles) } : unauthorized),
    'POST /api/auth/login':
      login ??
      (() => {
        loggedIn = true;
        return { body: { user: session(roles).user } };
      }),
  });
}

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname}</p>;
}

function renderLogin(
  fake: ReturnType<typeof server>,
  entry: InitialEntry = '/login',
  locale = 'de',
) {
  return render(
    <I18nProvider initialLocale={locale}>
      <ApiProvider api={fake.api}>
        <MemoryRouter initialEntries={[entry]}>
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="*" element={<Where />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      </ApiProvider>
    </I18nProvider>,
  );
}

async function fill(email: string, password: string) {
  const user = userEvent.setup();
  await screen.findByRole('heading', { level: 1, name: 'Anmelden' });
  if (email !== '') await user.type(screen.getByLabelText(/E-Mail-Adresse/), email);
  if (password !== '') await user.type(screen.getByLabelText(/Passwort/), password);
  await user.click(screen.getByRole('button', { name: 'Anmelden' }));
}

describe('LoginPage (Req 10.2-10.5)', () => {
  it('asks for both entries and moves focus to the error summary (WCAG 3.3.1)', async () => {
    const fake = server(['organizer']);
    renderLogin(fake);
    await fill('', '');
    const summary = await screen.findByRole('alert');
    expect(
      within(summary)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([
      'E-Mail-Adresse: Bitte füllen Sie dieses Feld aus.',
      'Passwort: Bitte füllen Sie dieses Feld aus.',
    ]);
    expect(document.activeElement).toBe(summary);
    expect(screen.getByLabelText(/E-Mail-Adresse/).getAttribute('aria-invalid')).toBe('true');
    expect(fake.calls.some((call) => call.path === '/api/auth/login')).toBe(false);
  });

  it('refuses an email address without @', async () => {
    renderLogin(server(['organizer']));
    await fill('olivia', 'geheim');
    expect(
      await screen.findByText('E-Mail-Adresse: Bitte geben Sie eine gültige E-Mail-Adresse an.'),
    ).toBeTruthy();
  });

  it('logs in and opens the backend for an organizer', async () => {
    const fake = server(['organizer']);
    renderLogin(fake);
    await fill('olivia@example.org', 'correct horse');
    await waitFor(() => {
      expect(screen.getByTestId('where').textContent).toBe('/admin');
    });
    const login = fake.calls.find((call) => call.path === '/api/auth/login');
    expect(login?.body).toEqual({ email: 'olivia@example.org', password: 'correct horse' });
  });

  it('sends a timekeeper to the home page, not to the backend', async () => {
    renderLogin(server(['timekeeper']));
    await fill('olivia@example.org', 'correct horse');
    await waitFor(() => {
      expect(screen.getByTestId('where').textContent).toBe('/');
    });
  });

  it('returns to the page the visitor wanted before the login (RequireRole)', async () => {
    renderLogin(server(['administrator']), {
      pathname: '/login',
      state: { from: '/admin/events/e1/registrations' },
    });
    await fill('olivia@example.org', 'correct horse');
    await waitFor(() => {
      expect(screen.getByTestId('where').textContent).toBe('/admin/events/e1/registrations');
    });
  });

  it('does not follow a redirect target outside the app', async () => {
    renderLogin(server(['organizer']), {
      pathname: '/login',
      state: { from: '//evil.example/phish' },
    });
    await fill('olivia@example.org', 'correct horse');
    await waitFor(() => {
      expect(screen.getByTestId('where').textContent).toBe('/admin');
    });
  });

  it('shows one generic message for wrong credentials and clears the password (Req 10.4)', async () => {
    const fake = server(['organizer'], {
      status: 401,
      body: { error: 'invalid_credentials', message: 'Invalid email or password.' },
    });
    renderLogin(fake);
    await fill('nobody@example.org', 'wrong password');
    const summary = await screen.findByRole('alert');
    expect(summary.textContent).toContain('E-Mail-Adresse oder Passwort ist falsch.');
    expect((screen.getByLabelText(/Passwort/) as HTMLInputElement).value).toBe('');
    expect((screen.getByLabelText(/E-Mail-Adresse/) as HTMLInputElement).value).toBe(
      'nobody@example.org',
    );
  });

  it('explains a lockout (Req 10.5)', async () => {
    const fake = server(['organizer'], {
      status: 429,
      body: { error: 'too_many_attempts', message: 'Too many failed attempts.' },
      headers: { 'Retry-After': '600' },
    });
    renderLogin(fake);
    await fill('olivia@example.org', 'x'.repeat(12));
    expect((await screen.findByRole('alert')).textContent).toContain('Zu viele Versuche.');
  });

  it('is available in English', async () => {
    renderLogin(server(['organizer']), '/login', 'en');
    expect(await screen.findByRole('heading', { level: 1, name: 'Log in' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Forgot your password?' })).toBeTruthy();
  });

  it('links to the password reset and has no accessibility violations', async () => {
    const { container } = renderLogin(server(['organizer']));
    const link = await screen.findByRole('link', { name: 'Passwort vergessen?' });
    expect(link.getAttribute('href')).toBe('/reset-password');
    await expectNoA11yViolations(container);
  });
});
