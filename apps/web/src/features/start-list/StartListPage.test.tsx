import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Route, Routes } from 'react-router';
import { expectNoA11yViolations } from '../../test/axe';
import { createFakeApi, type FakeHandler } from '../../test/fake-api';
import { renderWithProviders } from '../../test/render';
import StartListPage from './StartListPage';

const START_LIST = 'GET /api/public/events/e1/start-list';

const EVENT = {
  id: 'e1',
  name: 'City Time Trial',
  date: '2026-06-14',
  location: 'Bielefeld',
  hasAccessPassword: false,
};

function renderPage(handler: FakeHandler) {
  const { api } = createFakeApi({ [START_LIST]: handler });
  return renderWithProviders(
    <main>
      <Routes>
        <Route path="/events/:eventId/start-list" element={<StartListPage />} />
      </Routes>
    </main>,
    { api, route: '/events/e1/start-list' },
  );
}

describe('StartListPage', () => {
  it('lists start numbers, names, age groups and start times', async () => {
    const { container } = renderPage({
      body: {
        event: EVENT,
        entries: [
          {
            startNumber: 1,
            name: 'Anna B.',
            ageGroup: 'W30',
            startTime: Date.UTC(2026, 5, 14, 8, 0, 0),
          },
          { startNumber: 2, name: 'Max M.', ageGroup: 'M40' },
        ],
      },
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Startliste: City Time Trial' }),
    ).toBeTruthy();
    // Header row plus one row per entry.
    expect(screen.getAllByRole('row')).toHaveLength(3);
    expect(screen.getByText('Anna B.')).toBeTruthy();
    expect(screen.getByText('M40')).toBeTruthy();
    expect(screen.getByText('offen')).toBeTruthy();
    expect(screen.getByText('2 Starter')).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it('asks for the access password of a protected event', async () => {
    renderPage({
      status: 401,
      body: { error: 'access_password_required', message: 'The access password is required.' },
    });
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Passwort erforderlich' }),
    ).toBeTruthy();
  });

  it('shows an empty state before the start list is created', async () => {
    renderPage({ body: { event: EVENT, entries: [] } });
    expect(await screen.findByText('Die Startliste ist noch nicht erstellt.')).toBeTruthy();
  });

  it('reports an unknown event', async () => {
    renderPage({ status: 404, body: { error: 'not_found', message: 'Not found.' } });
    expect(
      await screen.findByText(
        'Diese Veranstaltung wurde nicht gefunden. Bitte prüfen Sie den Link.',
      ),
    ).toBeTruthy();
  });
});
