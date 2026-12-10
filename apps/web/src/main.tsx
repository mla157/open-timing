import './styles/theme.css';
import './styles/base.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { ApiProvider } from './api';
import { AuthProvider } from './auth/AuthProvider';
import { I18nProvider } from './i18n';
import { registerServiceWorker } from './pwa/register';
import { routes } from './routes';
import { applyTheme, loadTheme } from './theme/theme';

const root = document.getElementById('root');
if (root === null) throw new Error('index.html has no #root element');

// Before the first render, so the page never flashes the wrong scheme.
applyTheme(loadTheme());

const router = createBrowserRouter(routes);

createRoot(root).render(
  <StrictMode>
    <I18nProvider>
      <ApiProvider>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </ApiProvider>
    </I18nProvider>
  </StrictMode>,
);

// The service worker only exists in the production build (see vite.config.ts).
if (import.meta.env.PROD) registerServiceWorker();
