import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Route, Routes } from 'react-router';
import { expectNoA11yViolations } from '../../test/axe';
import { createFakeApi, type FakeHandler } from '../../test/fake-api';
import { renderWithProviders } from '../../test/render';
import EventPage from './EventPage';

const EVENT = 'GET /api/public/events/e1';

const event = (registrationOpen: boolean) => ({
  event: {
    id: 'e1',
    name: 'City Time Trial',
    date: '2026-06-14',
    location: 'Bielefeld',
    registrationDeadline: Date.UTC(2026, 5, 10, 12, 0, 0),
    privacyNotice: '',
    registration: registrationOpen ? { open: true } : { open: false, reason: 'closed' },
  },
});

function renderPage(handler: FakeHandler) {
  const { api } = createFakeApi({ [EVENT]: handler });
  return renderWithProviders(
    <main>
      <Routes>
        <Route path="/events/:eventId" element={<EventPage />} />
      </Routes>
    </main>,
    { api, route: '/events/e1' },
  );
}

describe('EventPage', () => {
  it('shows the event and links to registration, start list and results', async () => {
    const { container } = renderPage({ body: event(true) });
    expect(await screen.findByRole('heading', { level: 1, name: 'City Time Trial' })).toBeTruthy();
    expect(screen.getByText(/Bielefeld/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /Anmeldung/ }).getAttribute('href')).toBe(
      '/events/e1/register',
    );
    expect(screen.getByRole('link', { name: /Startliste/ }).getAttribute('href')).toBe(
      '/events/e1/start-list',
    );
    expect(screen.getByRole('link', { name: /Ergebnisse/ }).getAttribute('href')).toBe(
      '/events/e1/results',
    );
    expect(screen.getByText('Anmeldung ist möglich')).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it('says when registration is closed', async () => {
    renderPage({ body: event(false) });
    expect(await screen.findByText('Die Anmeldung ist geschlossen')).toBeTruthy();
  });

  it('reports an unknown event', async () => {
    renderPage({ status: 404, body: { error: 'not_found', message: 'Not found.' } });
    expect(
      await screen.findByText('Diese Veranstaltung gibt es nicht. Bitte prüfen Sie den Link.'),
    ).toBeTruthy();
  });
});
