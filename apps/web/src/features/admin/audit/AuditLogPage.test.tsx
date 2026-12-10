import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ApiProvider } from '../../../api';
import { I18nProvider } from '../../../i18n';
import { createFakeApi } from '../../../test/fake-api';
import AuditLogPage from './AuditLogPage';

const entries = [
  {
    id: 'a1',
    entity: 'user',
    entityId: 'u1',
    action: 'login.success',
    userId: 'u1',
    changedAt: 1_700_000_000_000,
    details: { reason: 'ok' },
  },
  {
    id: 'a2',
    entity: 'event',
    entityId: 'e1',
    action: 'event.update',
    userId: 'u1',
    changedAt: 1_700_000_100_000,
    previousValue: { name: 'Old name' },
  },
];

function renderPage() {
  const fake = createFakeApi({
    'GET /api/users': {
      body: {
        users: [
          {
            id: 'u1',
            email: 'olivia@example.org',
            displayName: 'Olivia',
            roles: ['administrator'],
            active: true,
            failedLoginCount: 0,
            createdAt: 0,
          },
        ],
      },
    },
    'GET /api/audit-log': { body: { entries } },
  });
  render(
    <I18nProvider initialLocale="en">
      <ApiProvider api={fake.api}>
        <AuditLogPage />
      </ApiProvider>
    </I18nProvider>,
  );
  return fake;
}

describe('AuditLogPage', () => {
  it('shows the log with resolved user names and action codes', async () => {
    renderPage();
    const table = await screen.findByRole('table', { name: 'Audit log' });
    expect(await within(table).findAllByText('Olivia')).toHaveLength(2);
    expect(within(table).getByText('login.success')).toBeTruthy();
    expect(within(table).getByText('event.update')).toBeTruthy();
  });

  it('sends the filters to the API and shows the full details of an entry', async () => {
    const fake = renderPage();
    await screen.findByRole('table', { name: 'Audit log' });
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Action'), 'login.success');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => {
      expect(fake.calls.at(-1)?.query.get('action')).toBe('login.success');
    });

    await user.click(await screen.findByRole('button', { name: 'View login.success entry' }));
    const dialog = await screen.findByRole('dialog', { name: 'Audit entry' });
    expect(within(dialog).getByText(/"reason": "ok"/)).toBeTruthy();
    expect(within(dialog).getByText('No value stored.', { exact: false })).toBeTruthy();
  });
});
