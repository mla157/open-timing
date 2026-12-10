import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Route, Routes } from 'react-router';
import { expectNoA11yViolations } from '../../test/axe';
import { createFakeApi, type FakeHandler } from '../../test/fake-api';
import { renderWithProviders } from '../../test/render';
import DemoPage from './DemoPage';

const STATUS = 'GET /api/demo';
const SESSION = 'POST /api/demo/session';
const RESET = 'POST /api/demo/reset';

const ENABLED = {
  enabled: true,
  eventId: 'demo-event',
  accounts: [
    { role: 'administrator', email: 'admin@demo.open-timing.local', password: 'demo' },
    { role: 'timekeeper', email: 'zeitnahme@demo.open-timing.local', password: 'demo' },
  ],
};

function renderPage(handlers: Record<string, FakeHandler>) {
  const { api, calls } = createFakeApi({
    'GET /api/setup/status': { body: { setupRequired: false } },
    'GET /api/auth/me': {
      status: 401,
      body: { error: 'unauthorized', message: 'Authentication required.' },
    },
    ...handlers,
  });
  const view = renderWithProviders(
    <main>
      <Routes>
        <Route path="/demo" element={<DemoPage />} />
        <Route path="/admin" element={<p>Admin page</p>} />
        <Route path="/events/:eventId/timekeeping" element={<p>Timekeeping page</p>} />
      </Routes>
    </main>,
    { api, route: '/demo', withAuth: true },
  );
  return { ...view, calls };
}

describe('DemoPage', () => {
  it('explains that demo mode is off', async () => {
    renderPage({ [STATUS]: { body: { enabled: false } } });
    expect(await screen.findByText('Demo-Modus ist nicht aktiviert')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('lists the demo accounts and signs in with one click', async () => {
    const { container, calls } = renderPage({
      [STATUS]: { body: ENABLED },
      [SESSION]: { body: { user: { id: 'demo-admin' } } },
    });
    expect(await screen.findByText('admin@demo.open-timing.local')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Demo-Veranstaltung öffnen' }).getAttribute('href'),
    ).toBe('/events/demo-event');
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Als Administrator anmelden' }));
    expect(await screen.findByText('Admin page')).toBeTruthy();
    expect(calls.find((c) => c.method === 'POST' && c.path === '/api/demo/session')?.body).toEqual({
      role: 'administrator',
    });
    await expectNoA11yViolations(container);
  });

  it('opens the timekeeping view for the timekeeper', async () => {
    renderPage({
      [STATUS]: { body: ENABLED },
      [SESSION]: { body: { user: { id: 'demo-keeper' } } },
    });
    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Als Zeitnehmer anmelden' }));
    expect(await screen.findByText('Timekeeping page')).toBeTruthy();
  });

  it('resets the demo only after a confirmation', async () => {
    const { calls } = renderPage({
      [STATUS]: { body: ENABLED },
      [RESET]: { body: { user: { id: 'demo-admin' } } },
    });
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Demo zurücksetzen' }));
    expect(calls.some((c) => c.path === '/api/demo/reset')).toBe(false);
    const dialog = screen.getByRole('dialog');
    await userEvent
      .setup()
      .click(within(dialog).getByRole('button', { name: 'Demo zurücksetzen' }));
    expect(await screen.findByText('Die Demo wurde zurückgesetzt.')).toBeTruthy();
    expect(calls.filter((c) => c.method === 'POST' && c.path === '/api/demo/reset')).toHaveLength(
      1,
    );
  });
});
