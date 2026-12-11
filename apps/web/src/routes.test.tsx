import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ApiProvider, type Api } from './api';
import { AuthProvider } from './auth/AuthProvider';
import { I18nProvider } from './i18n';
import { routes } from './routes';
import { expectNoA11yViolations } from './test/axe';
import { createFakeApi, type FakeHandler } from './test/fake-api';

const unauthorized: FakeHandler = {
  status: 401,
  body: { error: 'unauthorized', message: 'Authentication required.' },
};
const user = (roles: string[]) => ({
  user: {
    id: 'u1',
    email: 'a@example.org',
    displayName: 'Alex Admin',
    roles,
    active: true,
    failedLoginCount: 0,
    createdAt: 0,
  },
  eventGrants: ['e1'],
});

function renderApp(path: string, api: Api, locale = 'de') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <I18nProvider initialLocale={locale}>
      <ApiProvider api={api}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </ApiProvider>
    </I18nProvider>,
  );
  return { ...view, router };
}

const meta = { version: '1.2.3', revision: null, legal: null };

const anonymous = () =>
  createFakeApi({
    'GET /api/setup/status': { body: { setupRequired: false } },
    'GET /api/auth/me': unauthorized,
    'GET /api/meta': { body: meta },
  }).api;

const signedIn = (roles: string[]) =>
  createFakeApi({
    'GET /api/setup/status': { body: { setupRequired: false } },
    'GET /api/auth/me': { body: user(roles) },
    'GET /api/meta': { body: meta },
  }).api;

describe('routes', () => {
  it.each([
    ['/', 'Willkommen bei open-timing'],
    ['/login', 'Anmelden'],
    ['/setup', 'Ersteinrichtung'],
    ['/reset-password', 'Passwort zurücksetzen'],
    ['/events/e1/register', 'Anmeldung zur Veranstaltung'],
    ['/events/e1/start-list', 'Startliste'],
    ['/events/e1', 'Veranstaltung'],
    ['/events/e1/results', 'Ergebnisse'],
    ['/changelog', 'Änderungen'],
    ['/impressum', 'Impressum'],
    ['/demo', 'Demo'],
    ['/no/such/page', 'Seite nicht gefunden'],
  ])('shows %s to anonymous visitors', async (path, heading) => {
    renderApp(path, anonymous());
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeTruthy();
  });

  it('sends visitors without a session from the protected pages to the login', async () => {
    const { router } = renderApp('/admin', anonymous());
    expect(await screen.findByRole('heading', { level: 1, name: 'Anmelden' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/login');
    // The wanted page is remembered for after the login.
    expect((router.state.location.state as { from: string }).from).toBe('/admin');
  });

  it('lets organizers into the backend', async () => {
    renderApp('/admin', signedIn(['organizer']));
    expect(await screen.findByRole('heading', { level: 1, name: 'Verwaltung' })).toBeTruthy();
  });

  it('hides the logout button on a demo instance (shared accounts)', async () => {
    const api = createFakeApi({
      'GET /api/setup/status': { body: { setupRequired: false } },
      'GET /api/auth/me': { body: user(['administrator']) },
      'GET /api/meta': { body: meta },
      'GET /api/demo': {
        body: {
          enabled: true,
          eventId: 'demo-event',
          accounts: [
            { role: 'administrator', email: 'admin@demo.open-timing.local', password: 'demo' },
          ],
        },
      },
    }).api;
    renderApp('/', api);
    // The demo hint proves the demo status was loaded.
    expect(await screen.findByText('Demo-Instanz')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Abmelden' })).toBeNull();
  });

  it('lets timekeepers into the timekeeping view', async () => {
    renderApp('/events/e1/timekeeping', signedIn(['timekeeper']));
    expect(await screen.findByRole('heading', { level: 1, name: 'Zeitnahme' })).toBeTruthy();
  });

  it('shows "no access" to a timekeeper who opens the backend', async () => {
    renderApp('/admin/events', signedIn(['timekeeper']));
    expect(await screen.findByRole('heading', { level: 1, name: 'Kein Zugriff' })).toBeTruthy();
  });

  it('opens nested backend routes and answers unknown ones inside /admin', async () => {
    renderApp('/admin/unknown', signedIn(['administrator']));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Seite nicht gefunden' }),
    ).toBeTruthy();
  });

  it('sends every page to /setup while no administrator exists (Req 10.10)', async () => {
    const api = createFakeApi({
      'GET /api/setup/status': { body: { setupRequired: true } },
      'GET /api/auth/me': unauthorized,
    }).api;
    const { router } = renderApp('/events/e1/results', api);
    expect(await screen.findByRole('heading', { level: 1, name: 'Ersteinrichtung' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/setup');
  });

  it('has landmarks, a skip link, and no accessibility violations', async () => {
    const { container } = renderApp('/', anonymous());
    await screen.findByRole('heading', { level: 1 });
    expect(screen.getByRole('banner')).toBeTruthy();
    expect(screen.getByRole('main')).toBeTruthy();
    expect(screen.getByRole('contentinfo')).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Hauptnavigation' })).toBeTruthy();
    const skip = screen.getByRole('link', { name: 'Zum Inhalt springen' });
    // The skip link is the first thing a keyboard user reaches.
    await userEvent.setup().tab();
    expect(document.activeElement).toBe(skip);
    await expectNoA11yViolations(container, { fullPage: true });
  });

  it('skips to the main content', async () => {
    renderApp('/', anonymous());
    await screen.findByRole('heading', { level: 1 });
    await userEvent.setup().click(screen.getByRole('link', { name: 'Zum Inhalt springen' }));
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });

  it('switches the whole interface to English and sets the document language (Req 13.2)', async () => {
    renderApp('/', anonymous());
    await screen.findByRole('heading', { level: 1, name: 'Willkommen bei open-timing' });
    expect(document.documentElement.lang).toBe('de');
    const header = screen.getByRole('banner');
    await userEvent.setup().selectOptions(within(header).getByLabelText('Sprache'), 'en');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Welcome to open-timing' }),
    ).toBeTruthy();
    expect(document.documentElement.lang).toBe('en');
    expect(screen.getByRole('link', { name: 'Log in' })).toBeTruthy();
  });

  it('shows the user and logs out', async () => {
    const { api } = createFakeApi({
      'GET /api/setup/status': { body: { setupRequired: false } },
      'GET /api/auth/me': { body: user(['organizer']) },
      'POST /api/auth/logout': {},
    });
    renderApp('/', api);
    // The header chip shows the initials and the name; its accessible name says where it leads.
    expect(await screen.findByRole('link', { name: 'Konto: Alex Admin' })).toBeTruthy();
    expect(screen.getByText('Alex Admin')).toBeTruthy();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Abmelden' }));
    expect(await screen.findByRole('link', { name: 'Anmelden' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Konto: Alex Admin' })).toBeNull();
  });
});
