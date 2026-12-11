import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicResultLine } from '../../api';
import { expectNoA11yViolations } from '../../test/axe';
import { createFakeApi, type FakeHandler } from '../../test/fake-api';
import { renderWithProviders } from '../../test/render';
import { FakeEventSource, installFakeEventSource } from '../timekeeping/test-fixtures';
import ScoreboardPage from './ScoreboardPage';
import { SCOREBOARD_LIMIT } from './top-results';

const RESULTS = 'GET /api/public/events/e1/results';

const EVENT = {
  id: 'e1',
  name: 'City Time Trial',
  date: '2026-06-14',
  location: 'Bielefeld',
  timeResolution: 'milliseconds' as const,
  certificatesEnabled: true,
  abbreviateNames: false,
  hasAccessPassword: false,
};

function rankedLine(rank: number): PublicResultLine {
  return {
    registrationId: `r${rank}`,
    rank,
    ageGroupRank: rank,
    startNumber: rank,
    name: `Person ${rank}`,
    ageGroupId: 'ag-w',
    ageGroup: 'W30',
    status: 'ok',
    elapsed: `10:${String(rank).padStart(2, '0')},0`,
    certificateAvailable: true,
  };
}

const LINES: PublicResultLine[] = [
  ...Array.from({ length: 27 }, (_, i) => rankedLine(i + 1)),
  {
    registrationId: 'dnf',
    startNumber: 99,
    name: 'Did Not Finish',
    status: 'DNF',
    certificateAvailable: false,
  },
];

function published(results: PublicResultLine[] = LINES) {
  return {
    state: 'published',
    event: EVENT,
    locale: 'de',
    ageGroups: [{ id: 'ag-w', name: 'W30' }],
    results,
  };
}

function renderPage(handlers: Record<string, FakeHandler>, route = '/events/e1/scoreboard') {
  const fake = createFakeApi(handlers);
  const view = renderWithProviders(
    <main>
      <Routes>
        <Route path="/events/:eventId/scoreboard" element={<ScoreboardPage />} />
      </Routes>
    </main>,
    { api: fake.api, route },
  );
  const resultCalls = () =>
    fake.calls.filter((call) => call.path === '/api/public/events/e1/results').length;
  return { ...view, fake, resultCalls };
}

beforeEach(() => {
  installFakeEventSource();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ScoreboardPage (roadmap 2.6)', () => {
  it('shows the first ranked finishers large, with the event facts and the live state', async () => {
    const { resultCalls } = renderPage({ [RESULTS]: { body: published() } });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Live: City Time Trial' }),
    ).toBeTruthy();
    expect(screen.getByText('Bielefeld')).toBeTruthy();
    const table = screen.getByRole('table', { name: 'Live-Ergebnisliste City Time Trial' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(SCOREBOARD_LIMIT);
    expect(within(rows[0] as HTMLElement).getByRole('rowheader').textContent).toBe('Person 1');
    expect(screen.queryByText('Person 26')).toBeNull();
    expect(screen.queryByText('Did Not Finish')).toBeNull();
    expect(screen.getByText('und 2 weitere Platzierungen')).toBeTruthy();
    // No certificate buttons on a venue display.
    expect(screen.queryByRole('button', { name: /Urkunde/ })).toBeNull();

    // The open stream marks the board live; the reconnect reload is harmless.
    await FakeEventSource.last?.emit('open');
    expect(await screen.findByText('Live')).toBeTruthy();
    await waitFor(() => {
      expect(resultCalls()).toBeGreaterThanOrEqual(2);
    });
    await expectNoA11yViolations(document.body);
  });

  it('reloads the results when the stream reports a change', async () => {
    let current = published([{ ...rankedLine(1), name: 'Anna Berg', elapsed: '12:34,5' }]);
    renderPage({
      [RESULTS]: () => ({ body: current }),
    });
    expect(await screen.findByText('12:34,5')).toBeTruthy();

    current = published([{ ...rankedLine(1), name: 'Anna Berg', elapsed: '12:30,0' }]);
    await FakeEventSource.last?.emit('results.updated', { eventId: 'e1' });
    expect(await screen.findByText('12:30,0')).toBeTruthy();
  });

  it('explains unpublished results and the outdoor toggle follows the device setting', async () => {
    const user = userEvent.setup();
    const page = renderPage({
      [RESULTS]: { body: { state: 'not_published' } },
    });
    expect(await screen.findByText('Noch nicht veröffentlicht')).toBeTruthy();
    expect(screen.getByText(/Veröffentlichen Sie die Ergebnisse/)).toBeTruthy();

    await user.click(screen.getByRole('checkbox', { name: 'Outdoor-Modus' }));
    expect(document.documentElement.getAttribute('data-outdoor')).toBe('true');
    page.unmount();
    expect(document.documentElement.getAttribute('data-outdoor')).toBeNull();
  });

  it('offers the age group of the address and a fullscreen button', async () => {
    const user = userEvent.setup();
    renderPage(
      {
        [RESULTS]: (request) =>
          request.query.get('ageGroupId') === 'ag-w'
            ? { body: published(LINES.filter((line) => line.ageGroupId === 'ag-w').slice(0, 2)) }
            : { body: published() },
      },
      '/events/e1/scoreboard?ageGroup=ag-w',
    );
    expect(await screen.findByRole('heading', { name: 'W30' })).toBeTruthy();
    expect(screen.getByText('Person 2')).toBeTruthy();
    const fullscreen = screen.getByRole('button', { name: 'Vollbild' });
    expect(fullscreen.getAttribute('aria-pressed')).toBe('false');
    // jsdom has no fullscreen implementation; the click must simply not fail.
    await user.click(fullscreen);
  });
});
