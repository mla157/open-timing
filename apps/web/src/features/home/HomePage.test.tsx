import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ApiProvider } from '../../api';
import { AuthProvider } from '../../auth/AuthProvider';
import { I18nProvider } from '../../i18n';
import { createFakeApi } from '../../test/fake-api';
import HomePage from './HomePage';

const event = {
  id: 'e1',
  name: 'City Time Trial',
  date: '2026-12-20',
  location: 'Test track',
  resultsPublished: true,
};

function server(roles: string[]) {
  return createFakeApi({
    'GET /api/setup/status': { body: { setupRequired: false } },
    'GET /api/auth/me': {
      body: {
        user: {
          id: 'u1',
          email: 'olivia@example.org',
          displayName: 'Olivia',
          roles,
          active: true,
          failedLoginCount: 0,
          createdAt: 0,
        },
        eventGrants: roles.includes('timekeeper') ? ['e1'] : [],
      },
    },
    'GET /api/events': { body: { events: [event] } },
  });
}

function renderHome(roles: string[]) {
  const fake = server(roles);
  render(
    <I18nProvider initialLocale="en">
      <ApiProvider api={fake.api}>
        <MemoryRouter initialEntries={['/']}>
          <AuthProvider>
            <HomePage />
          </AuthProvider>
        </MemoryRouter>
      </ApiProvider>
    </I18nProvider>,
  );
  return fake;
}

describe('HomePage events (timekeeping entry point)', () => {
  it('lists an organizer’s event with timekeeping, results and management links', async () => {
    renderHome(['organizer']);
    expect(await screen.findByText('City Time Trial')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Timekeeping' }).getAttribute('href')).toBe(
      '/events/e1/timekeeping',
    );
    expect(screen.getByRole('link', { name: 'Results' }).getAttribute('href')).toBe(
      '/events/e1/results',
    );
    expect(screen.getByRole('link', { name: 'Manage' }).getAttribute('href')).toBe(
      '/admin/events/e1',
    );
    expect(screen.getByRole('link', { name: 'Go to administration' })).toBeTruthy();
  });

  it('gives a timekeeper straight links to timekeeping without the backend', async () => {
    renderHome(['timekeeper']);
    expect(await screen.findByText('City Time Trial')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Timekeeping' }).getAttribute('href')).toBe(
      '/events/e1/timekeeping',
    );
    expect(screen.queryByRole('link', { name: 'Go to administration' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Manage' })).toBeNull();
  });
});
