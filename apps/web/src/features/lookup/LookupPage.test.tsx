import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Routes, Route } from 'react-router';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '../../test/axe';
import { createFakeApi, type FakeHandler } from '../../test/fake-api';
import { renderWithProviders } from '../../test/render';
import LookupPage from './LookupPage';

const FOUND = {
  registrationId: 'r1',
  startNumber: 12,
  name: 'Anna Muster',
  rank: 3,
  ageGroup: 'W 30-39',
  ageGroupRank: 1,
  status: 'ok',
  time: '24:31,0',
  certificateAvailable: true,
};

function renderPage(handlers: Record<string, FakeHandler>, route = '/events/e1/lookup') {
  const { api } = createFakeApi(handlers);
  return renderWithProviders(
    <main>
      <Routes>
        <Route path="/events/:eventId/lookup" element={<LookupPage />} />
      </Routes>
    </main>,
    { api, route },
  );
}

describe('LookupPage', () => {
  it('asks for the start number and the birth year and shows the result', async () => {
    const user = userEvent.setup();
    const handlers: Record<string, FakeHandler> = {
      'GET /api/public/events/e1/lookup': (request) => {
        expect(request.query.get('startNumber')).toBe('12');
        expect(request.query.get('birthYear')).toBe('1990');
        return { body: FOUND };
      },
    };
    renderPage(handlers);
    await user.type(screen.getByRole('textbox', { name: 'Startnummer' }), '12');
    await user.type(screen.getByRole('textbox', { name: 'Geburtsjahr' }), '1990');
    await user.click(screen.getByRole('button', { name: 'Abrufen' }));
    expect(await screen.findByRole('heading', { name: 'Anna Muster' })).toBeTruthy();
    expect(screen.getByText('24:31,0')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Urkunde herunterladen (PDF)' })).toBeTruthy();
    await expectNoA11yViolations(document.body);
  });

  it('fills the start number from the QR link (roadmap 1.5)', async () => {
    const user = userEvent.setup();
    renderPage(
      {
        'GET /api/public/events/e1/lookup': { body: FOUND },
      },
      '/events/e1/lookup?startNumber=12',
    );
    expect((screen.getByRole('textbox', { name: 'Startnummer' }) as HTMLInputElement).value).toBe(
      '12',
    );
    await user.type(screen.getByRole('textbox', { name: 'Geburtsjahr' }), '1990');
    await user.click(screen.getByRole('button', { name: 'Abrufen' }));
    expect(await screen.findByRole('heading', { name: 'Anna Muster' })).toBeTruthy();
  });

  it('answers a wrong year, an unknown number or unpublished results the same', async () => {
    const user = userEvent.setup();
    renderPage({
      'GET /api/public/events/e1/lookup': {
        status: 404,
        body: { error: 'not_found', message: 'x' },
      },
    });
    await user.type(screen.getByRole('textbox', { name: 'Startnummer' }), '12');
    await user.type(screen.getByRole('textbox', { name: 'Geburtsjahr' }), '1991');
    await user.click(screen.getByRole('button', { name: 'Abrufen' }));
    expect(await screen.findByText(/kein Ergebnis gefunden/)).toBeTruthy();
  });

  it('asks for the access password of a protected event and retries afterwards', async () => {
    const user = userEvent.setup();
    let granted = false;
    const handlers: Record<string, FakeHandler> = {
      'GET /api/public/events/e1/lookup': () =>
        granted
          ? { body: FOUND }
          : { status: 401, body: { error: 'access_password_required', message: 'x' } },
      'POST /api/public/events/e1/access': () => {
        granted = true;
        return { status: 204 };
      },
    };
    renderPage(handlers);
    await user.type(screen.getByRole('textbox', { name: 'Startnummer' }), '12');
    await user.type(screen.getByRole('textbox', { name: 'Geburtsjahr' }), '1990');
    await user.click(screen.getByRole('button', { name: 'Abrufen' }));
    const field = await screen.findByLabelText('Passwort');
    await user.type(field, 'secret-pw');
    await user.click(screen.getByRole('button', { name: 'Ergebnisse anzeigen' }));
    await waitFor(() => {
      expect(screen.queryByLabelText('Passwort')).toBeNull();
    });
    await user.click(screen.getByRole('button', { name: 'Abrufen' }));
    expect(await screen.findByRole('heading', { name: 'Anna Muster' })).toBeTruthy();
  });
});
