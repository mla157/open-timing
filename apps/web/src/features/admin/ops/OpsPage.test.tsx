import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApiProvider } from '../../../api';
import { I18nProvider } from '../../../i18n';
import { createFakeApi } from '../../../test/fake-api';
import OpsPage from './OpsPage';

const status = {
  version: '1.2.3',
  uptimeSeconds: 3720,
  database: { dialect: 'sqlite', sizeBytes: 2 * 1024 * 1024 },
  counts: { users: 3, events: 2, registrations: 10, timeRecords: 42, auditEntries: 7 },
  stations: [
    {
      id: 's1',
      name: 'Finish',
      eventId: 'e1',
      eventName: 'Spring TT',
      lastUploadAt: 1_700_000_000_000,
    },
    { id: 's2', name: 'Start', eventId: 'e1', eventName: 'Spring TT' },
  ],
  sse: { subscribers: 2, byEvent: { e1: 2 } },
  backups: [
    {
      filename: 'open-timing-2026-12-10T22-00-00-000Z.sqlite',
      createdAt: 1_700_000_000_000,
      sizeBytes: 4096,
      format: 'sqlite',
    },
  ],
};

function renderPage() {
  const fake = createFakeApi({
    'GET /api/ops': { body: status },
  });
  render(
    <I18nProvider initialLocale="en">
      <ApiProvider api={fake.api}>
        <OpsPage />
      </ApiProvider>
    </I18nProvider>,
  );
  return fake;
}

describe('OpsPage', () => {
  it('shows version, uptime, database, counts, stations and live streams', async () => {
    renderPage();
    expect(await screen.findByText('1.2.3')).toBeTruthy();
    expect(screen.getByText('1 h 2 min')).toBeTruthy();
    expect(screen.getByText('SQLite · 2 MiB')).toBeTruthy();
    expect(screen.getByText('2 open SSE connections')).toBeTruthy();
    expect(screen.getByText('Event e1: 2')).toBeTruthy();
    expect(screen.getByText('42')).toBeTruthy();

    const stations = screen.getByRole('table', {
      name: 'Stations and their last upload',
    });
    expect(within(stations).getByText('Finish')).toBeTruthy();
    expect(within(stations).getByText('No data yet')).toBeTruthy();

    const backups = screen.getByRole('table', { name: 'Database backups to download' });
    expect(
      within(backups)
        .getByRole('link', {
          name: 'Download backup open-timing-2026-12-10T22-00-00-000Z.sqlite',
        })
        .getAttribute('href'),
    ).toBe('/api/backups/open-timing-2026-12-10T22-00-00-000Z.sqlite');
  });
});
