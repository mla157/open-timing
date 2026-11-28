import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { ApiProvider, type Api } from '../api';
import { AuthProvider } from '../auth/AuthProvider';
import { I18nProvider } from '../i18n';
import { createFakeApi } from './fake-api';

export interface RenderOptions {
  /** Language of the test. Default `de`. */
  locale?: string;
  /** Path the router starts at. Default `/`. */
  route?: string;
  /** The API the page talks to. Default: a fake server that answers 404 to everything. */
  api?: Api;
  /** Also render the `AuthProvider` (asks the fake API who is signed in). */
  withAuth?: boolean;
}

/** Renders `ui` inside the providers of the app (language, API, router, optionally login). */
export function renderWithProviders(
  ui: ReactElement,
  { locale = 'de', route = '/', api, withAuth = false }: RenderOptions = {},
): RenderResult {
  const fake = api ?? createFakeApi({}).api;
  const wrap = ({ children }: { children: ReactNode }) => (
    <I18nProvider initialLocale={locale}>
      <ApiProvider api={fake}>
        <MemoryRouter initialEntries={[route]}>
          {withAuth ? <AuthProvider>{children}</AuthProvider> : children}
        </MemoryRouter>
      </ApiProvider>
    </I18nProvider>
  );
  return render(ui, { wrapper: wrap });
}
