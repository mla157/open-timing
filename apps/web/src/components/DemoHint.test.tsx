import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '../test/axe';
import { createFakeApi } from '../test/fake-api';
import { renderWithProviders } from '../test/render';
import { DemoHint } from './DemoHint';

const STATUS = 'GET /api/demo';

const ENABLED = {
  enabled: true,
  eventId: 'demo-event',
  accounts: [
    { role: 'administrator', email: 'admin@demo.open-timing.local', password: 'demo' },
    { role: 'timekeeper', email: 'zeitnahme@demo.open-timing.local', password: 'demo' },
  ],
};

function renderHint(body: unknown, route = '/') {
  const { api, calls } = createFakeApi({ [STATUS]: { body } });
  return { ...renderWithProviders(<DemoHint />, { api, route }), calls };
}

describe('DemoHint', () => {
  it('shows the demo credentials and a link to the demo page', async () => {
    const { container } = renderHint(ENABLED);
    expect(await screen.findByText('Demo-Instanz')).toBeTruthy();
    expect(
      screen.getByText('Administrator: admin@demo.open-timing.local (Passwort: demo)'),
    ).toBeTruthy();
    expect(
      screen.getByText('Zeitnehmer: zeitnahme@demo.open-timing.local (Passwort: demo)'),
    ).toBeTruthy();
    expect(
      screen
        .getByRole('link', { name: 'Zur Demo-Seite mit Ein-Klick-Anmeldung und Zurücksetzen' })
        .getAttribute('href'),
    ).toBe('/demo');
    await expectNoA11yViolations(container);
  });

  it('stays hidden when demo mode is off', async () => {
    const { calls } = renderHint({ enabled: false });
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(screen.queryByText('Demo-Instanz')).toBeNull();
    expect(screen.queryByText(/admin@demo\.open-timing\.local/)).toBeNull();
  });

  it('stays hidden on the demo page itself', () => {
    renderHint(ENABLED, '/demo');
    expect(screen.queryByText('Demo-Instanz')).toBeNull();
  });

  it('stays hidden when the status cannot be loaded', async () => {
    const { api, calls } = createFakeApi({});
    renderWithProviders(<DemoHint />, { api, route: '/' });
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(screen.queryByText('Demo-Instanz')).toBeNull();
  });
});
