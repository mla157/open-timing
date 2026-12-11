import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '../test/axe';
import { I18nProvider } from '../i18n';
import { RouteError } from './RouteError';

function Boom(): never {
  throw new Error('chunk load failed');
}

/** Renders the error boundary the way `routes.tsx` mounts it: above a page that throws. */
function renderCrashingPage() {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        errorElement: <RouteError />,
        children: [{ index: true, element: <Boom /> }],
      },
    ],
    { initialEntries: ['/'] },
  );
  return render(
    <I18nProvider initialLocale="de">
      <RouterProvider router={router} />
    </I18nProvider>,
  );
}

describe('RouteError (the boundary of routes.tsx)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('explains the failure, sets the page title and offers a way home', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const view = renderCrashingPage();

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Etwas ist schiefgelaufen' })).toBeTruthy();
    expect(screen.getByText(/Die Seite konnte nicht angezeigt werden/)).toBeTruthy();
    await waitFor(() => expect(document.title).toBe('Etwas ist schiefgelaufen – open-timing'));

    const home = screen.getByRole('link', { name: 'Start' });
    expect(home.getAttribute('href')).toBe('/');
    await expectNoA11yViolations(view.container);
    view.unmount();
  });

  it('reloads the page when the user asks for it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const reload = vi.fn();
    const original = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: { ...original, reload },
    });
    try {
      renderCrashingPage();
      await userEvent.setup().click(await screen.findByRole('button', { name: 'Seite neu laden' }));
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        writable: true,
        value: original,
      });
    }
  });
});
