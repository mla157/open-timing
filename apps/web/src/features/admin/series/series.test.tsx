import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { SeriesDetail, SeriesSummary } from '../../../api';
import { expectNoA11yViolations } from '../../../test/axe';
import type { FakeHandler, FakeRequest } from '../../../test/fake-api';
import { makeEvent, renderAdmin } from '../lib/test-fixtures';

const SERIES: SeriesSummary = {
  id: 's1',
  ownerId: 'u1',
  name: 'Vereinscup',
  scoring: 'sum',
  minEvents: 1,
  eventCount: 1,
};

/** A fake server whose series gains events with the calls of the page. */
function setup() {
  const state = {
    events: [
      { id: 'e1', name: 'Zeitfahren Testhausen', date: '2027-05-15', location: 'Testhausen' },
    ],
  };
  const detail = (): SeriesDetail => ({
    series: { ...SERIES },
    events: state.events,
    ranking: {
      events: state.events.map((event) => ({
        eventId: event.id,
        eventName: event.name,
        eventDate: event.date,
      })),
      participantCount: 2,
      groups: [
        {
          ageGroupName: 'M 30-39',
          rows: [
            {
              key: 'max',
              firstName: 'Max',
              lastName: 'Muster',
              rank: 1,
              points: 3,
              scored: 2,
              cells: [
                {
                  eventId: 'e1',
                  eventName: 'Zeitfahren Testhausen',
                  eventDate: '2027-05-15',
                  status: 'ok',
                  rank: 1,
                  elapsedTruncatedMs: 10_000,
                  elapsed: '10,0 s',
                },
              ],
            },
            {
              key: 'erika',
              firstName: 'Erika',
              lastName: 'Beispiel',
              rank: 2,
              points: 4,
              scored: 1,
              cells: [
                {
                  eventId: 'e1',
                  eventName: 'Zeitfahren Testhausen',
                  eventDate: '2027-05-15',
                  status: 'DNS',
                },
              ],
            },
          ],
        },
        {
          rows: [
            {
              key: 'anna',
              firstName: 'Anna',
              lastName: 'Anders',
              points: 0,
              scored: 0,
              cells: [],
            },
          ],
        },
      ],
    },
  });
  const handlers: Record<string, FakeHandler> = {
    'GET /api/series': () => ({
      body: { series: [{ ...SERIES, eventCount: state.events.length }] },
    }),
    'POST /api/series': (request: FakeRequest) => ({
      body: { series: { id: 's1', ownerId: 'u1', minEvents: 1, ...(request.body as object) } },
    }),
    'GET /api/series/s1': () => ({ body: detail() }),
    'GET /api/events': {
      body: {
        events: [
          makeEvent({ id: 'e1', name: 'Zeitfahren Testhausen' }),
          makeEvent({ id: 'e2', name: 'Frühjahrsrennen' }),
        ],
      },
    },
    'POST /api/series/s1/events': (request: FakeRequest) => {
      const body = request.body as { eventId: string };
      if (body.eventId === 'e2') {
        state.events.push({
          id: 'e2',
          name: 'Frühjahrsrennen',
          date: '2027-04-01',
          location: 'Testhausen',
        });
      }
      return {};
    },
  };
  return { state, handlers };
}

describe('series pages', () => {
  it('lists the series and translates the scoring', async () => {
    const { handlers } = setup();
    renderAdmin('/admin/series', handlers);
    expect(await screen.findByRole('heading', { level: 1, name: 'Serien' })).toBeTruthy();
    expect(await screen.findByRole('link', { name: 'Vereinscup' })).toBeTruthy();
    expect(screen.getAllByText('Summe aller Ränge').length).toBeGreaterThan(0);
  });

  it('creates a series and opens it', async () => {
    const user = userEvent.setup();
    const { handlers } = setup();
    const { calls } = renderAdmin('/admin/series', handlers);
    await screen.findByRole('link', { name: 'Vereinscup' });
    await user.type(screen.getByRole('textbox', { name: /^Name/ }), 'Winterpokal');
    await user.click(screen.getByRole('button', { name: 'Serie anlegen' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Vereinscup' })).toBeTruthy();
    const created = calls.find((call) => call.method === 'POST' && call.path === '/api/series');
    expect((created?.body as { name: string }).name).toBe('Winterpokal');
  });

  it('shows the ranking per class with points and statuses', async () => {
    const { handlers } = setup();
    renderAdmin('/admin/series/s1', handlers);
    expect(await screen.findByRole('heading', { level: 1, name: 'Vereinscup' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'M 30-39' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: 'Ohne Altersklasse' })).toBeTruthy();
    expect(screen.getByRole('rowheader', { name: 'Muster, Max' })).toBeTruthy();
    expect(screen.getAllByText('10,0 s (1)').length).toBeGreaterThan(0);
    expect(screen.getAllByText('DNS').length).toBeGreaterThan(0);
    expect(
      screen.getByRole('link', { name: 'Öffentliche Wertung öffnen' }).getAttribute('href'),
    ).toBe('/series/s1');
  });

  it('adds an event to the series', async () => {
    const user = userEvent.setup();
    const { state, handlers } = setup();
    renderAdmin('/admin/series/s1', handlers);
    await screen.findByRole('heading', { level: 1, name: 'Vereinscup' });
    await user.selectOptions(
      screen.getByLabelText('Veranstaltung wählen'),
      screen.getByRole('option', { name: 'Frühjahrsrennen' }),
    );
    await user.click(screen.getByRole('button', { name: 'Hinzufügen' }));
    expect(await screen.findByText('Veranstaltung hinzugefügt.')).toBeTruthy();
    expect(state.events).toHaveLength(2);
  });

  it('is shown in English', async () => {
    const { handlers } = setup();
    renderAdmin('/admin/series', handlers, { locale: 'en' });
    expect(await screen.findByRole('heading', { level: 1, name: 'Series' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Vereinscup' })).toBeTruthy();
  });

  it('has no accessibility violations', async () => {
    const { handlers } = setup();
    const { container } = renderAdmin('/admin/series/s1', handlers);
    await screen.findByRole('heading', { level: 1, name: 'Vereinscup' });
    await expectNoA11yViolations(container);
  });
});
