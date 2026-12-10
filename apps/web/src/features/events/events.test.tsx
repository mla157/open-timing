import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Route, Routes } from 'react-router';
import { expectNoA11yViolations } from '../../test/axe';
import { createFakeApi, type FakeHandler } from '../../test/fake-api';
import { renderWithProviders } from '../../test/render';
import EventsPage from './EventsPage';

const EVENTS = 'GET /api/public/events';

const EVENT = {
  id: 'e1',
  name: 'City Time Trial',
  date: '2026-06-14',
  location: 'Bielefeld',
  registrationDeadline: Date.UTC(2026, 5, 10, 12, 0, 0),
};

function renderPage(handler: FakeHandler) {
  const { api } = createFakeApi({ [EVENTS]: handler });
  return renderWithProviders(
    <main>
      <Routes>
        <Route path="/events" element={<EventsPage />} />
      </Routes>
    </main>,
    { api, route: '/events' },
  );
}

describe('EventsPage', () => {
  it('lists the upcoming events with a link to each event page', async () => {
    const { container } = renderPage({ body: { events: [EVENT] } });
    const link = await screen.findByRole('link', { name: /City Time Trial/ });
    expect(link.getAttribute('href')).toBe('/events/e1');
    expect(screen.getByText('Bielefeld')).toBeTruthy();
    expect(screen.getByText(/Anmeldeschluss/)).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it('says when nothing is open for registration', async () => {
    renderPage({ body: { events: [] } });
    expect(
      await screen.findByText('Zurzeit ist keine Veranstaltung zur Anmeldung geöffnet.'),
    ).toBeTruthy();
  });

  it('offers a retry after a failure', async () => {
    renderPage({ status: 500, body: { error: 'internal_error', message: 'boom' } });
    expect(
      await screen.findByText('Die Veranstaltungen konnten nicht geladen werden.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeTruthy();
  });
});
