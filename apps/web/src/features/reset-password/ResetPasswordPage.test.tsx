import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '../../test/axe';
import { createFakeApi, type FakeHandler } from '../../test/fake-api';
import { renderWithProviders } from '../../test/render';
import ResetPasswordPage from './ResetPasswordPage';

function renderPage(route: string, handlers: Record<string, FakeHandler>, locale = 'de') {
  const fake = createFakeApi(handlers);
  const view = renderWithProviders(
    <Routes>
      <Route path="/reset-password" element={<ResetPasswordPage />} />
    </Routes>,
    { api: fake.api, route, locale },
  );
  return { ...view, calls: fake.calls };
}

describe('ResetPasswordPage: request (Req 10.9)', () => {
  const handlers = {
    'POST /api/auth/password-reset/request': {
      status: 202,
      body: { message: 'If the account exists, an email has been sent.' },
    },
  };

  it('requires an email address', async () => {
    const { calls } = renderPage('/reset-password', handlers);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Link senden' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'E-Mail-Adresse: Bitte füllen Sie dieses Feld aus.',
    );
    expect(calls).toHaveLength(0);
  });

  it('sends the request and answers the same for every address (Req 10.4)', async () => {
    const user = userEvent.setup();
    const { calls } = renderPage('/reset-password', handlers);
    await user.type(screen.getByLabelText(/E-Mail-Adresse/), 'someone@example.org');
    await user.click(screen.getByRole('button', { name: 'Link senden' }));
    const status = await screen.findByRole('status');
    expect(status.textContent).toContain('Wenn zu dieser Adresse ein Konto besteht');
    expect(status.textContent).toContain('60 Minuten');
    expect(calls[0]?.body).toEqual({ email: 'someone@example.org' });
    expect(screen.getByRole('link', { name: 'Zurück zur Anmeldung' }).getAttribute('href')).toBe(
      '/login',
    );
  });

  it('reports a network failure', async () => {
    const user = userEvent.setup();
    renderPage('/reset-password', {});
    await user.type(screen.getByLabelText(/E-Mail-Adresse/), 'someone@example.org');
    await user.click(screen.getByRole('button', { name: 'Link senden' }));
    // The fake server answers 404 for the missing route; the page still words it for the visitor.
    expect(await screen.findByRole('alert')).toBeTruthy();
  });

  it('has no accessibility violations', async () => {
    const { container } = renderPage('/reset-password', handlers);
    await expectNoA11yViolations(container);
  });
});

describe('ResetPasswordPage: new password (Req 10.9)', () => {
  const confirm = {
    'POST /api/auth/password-reset/confirm': { status: 204 },
  };

  async function enter(password: string, again: string) {
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/^Neues Passwort(?! wiederholen)/), password);
    await user.type(screen.getByLabelText(/Neues Passwort wiederholen/), again);
    await user.click(screen.getByRole('button', { name: 'Passwort speichern' }));
  }

  it('checks length and repetition before it sends anything', async () => {
    const { calls } = renderPage('/reset-password?token=abc', confirm);
    await enter('short', 'other');
    const summary = await screen.findByRole('alert');
    expect(within(summary).getAllByRole('link')).toHaveLength(2);
    expect(calls).toHaveLength(0);
  });

  it('saves the password with the token of the link and points to the login', async () => {
    const { calls } = renderPage('/reset-password?token=abc', confirm);
    expect(screen.getByRole('heading', { level: 1, name: 'Passwort zurücksetzen' })).toBeTruthy();
    await enter('a long enough password', 'a long enough password');
    expect((await screen.findByRole('status')).textContent).toContain(
      'Ihr neues Passwort ist gespeichert.',
    );
    expect(calls[0]?.body).toEqual({ token: 'abc', password: 'a long enough password' });
    expect(screen.getByRole('link', { name: 'Zur Anmeldung' }).getAttribute('href')).toBe('/login');
  });

  it('says that an expired or used link is invalid and offers a new one', async () => {
    renderPage('/reset-password?token=old', {
      'POST /api/auth/password-reset/confirm': {
        status: 400,
        body: { error: 'invalid_or_expired_token', message: 'The reset link is invalid.' },
      },
    });
    await enter('a long enough password', 'a long enough password');
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Der Link ist ungültig oder abgelaufen.',
    );
    expect(screen.getByRole('link', { name: 'Neuen Link anfordern' }).getAttribute('href')).toBe(
      '/reset-password',
    );
  });

  it('is available in English and has no accessibility violations', async () => {
    const { container } = renderPage('/reset-password?token=abc', confirm, 'en');
    expect(screen.getByRole('heading', { level: 1, name: 'Reset password' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save password' })).toBeTruthy();
    await expectNoA11yViolations(container);
  });
});
