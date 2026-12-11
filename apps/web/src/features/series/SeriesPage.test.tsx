import { screen } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { PublicSeriesDetail } from '../../api';
import { expectNoA11yViolations } from '../../test/axe';
import { createFakeApi, type FakeHandler } from '../../test/fake-api';
import { renderWithProviders } from '../../test/render';
import SeriesPage from './SeriesPage';

const DATA: PublicSeriesDetail = {
  series: { id: 's1', name: 'Vereinscup', scoring: 'best_of', bestOf: 2, minEvents: 2 },
  events: [
    { id: 'e1', name: 'Race 1', date: '2026-04-01', location: 'Town' },
    { id: 'e2', name: 'Race 2', date: '2026-05-01', location: 'City' },
  ],
  ranking: {
    events: [
      { eventId: 'e1', eventName: 'Race 1', eventDate: '2026-04-01' },
      { eventId: 'e2', eventName: 'Race 2', eventDate: '2026-05-01' },
    ],
    participantCount: 2,
    groups: [
      {
        ageGroupName: 'M 30-39',
        rows: [
          {
            firstName: 'Max',
            lastName: 'Muster',
            rank: 1,
            points: 3,
            scored: 2,
            cells: [
              {
                eventId: 'e1',
                eventName: 'Race 1',
                eventDate: '2026-04-01',
                status: 'ok',
                rank: 1,
                elapsed: '10:00,0',
              },
              {
                eventId: 'e2',
                eventName: 'Race 2',
                eventDate: '2026-05-01',
                status: 'ok',
                rank: 2,
                elapsed: '11:00,0',
              },
            ],
          },
          {
            firstName: 'Erika',
            lastName: 'Beispiel',
            points: 0,
            scored: 0,
            cells: [{ eventId: 'e1', eventName: 'Race 1', eventDate: '2026-04-01', status: 'DNS' }],
          },
        ],
      },
    ],
  },
};

function renderPage(handler: FakeHandler) {
  const { api } = createFakeApi({ 'GET /api/public/series/s1': handler });
  return renderWithProviders(
    <main>
      <Routes>
        <Route path="/series/:seriesId" element={<SeriesPage />} />
      </Routes>
    </main>,
    { api, route: '/series/s1' },
  );
}

describe('public SeriesPage', () => {
  it('shows the standings, the scoring rule and links to the published events', async () => {
    const { container } = renderPage({ body: DATA });
    expect(await screen.findByRole('heading', { level: 1, name: 'Vereinscup' })).toBeTruthy();
    expect(screen.getByText(/besten 2 Ränge/)).toBeTruthy();
    expect(screen.getByText(/Mindestens 2 gewertete Ergebnisse/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Race 1' }).getAttribute('href')).toBe(
      '/events/e1/results',
    );
    expect(screen.getByRole('rowheader', { name: 'Muster, Max' })).toBeTruthy();
    expect(screen.getByText('10:00,0 (1)')).toBeTruthy();
    expect(screen.getAllByText(/DNS \(nicht gestartet\)/).length).toBeGreaterThan(0);
    await expectNoA11yViolations(container);
  });

  it('answers a series without public events the same as an unknown one', async () => {
    renderPage({ status: 404, body: { error: 'not_found', message: 'Not found.' } });
    expect(await screen.findByText('Keine öffentliche Wertung')).toBeTruthy();
    expect(screen.getByText(/noch keine öffentliche Wertung verfügbar/)).toBeTruthy();
  });
});
