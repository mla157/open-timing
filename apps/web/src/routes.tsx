import type { ComponentType } from 'react';
import type { RouteObject } from 'react-router';
import { RequireRole } from './auth/RequireRole';
import { AppLayout } from './components/AppLayout';
import { Loading } from './components/Loading';
import { RouteError } from './components/RouteError';

/**
 * The route table of the app, and the only shared file a feature has to touch: one line per
 * page, pointing at `features/<name>` (a folder whose index has the page as default export).
 * Pages are loaded on demand, so the first load only carries the pages that are opened. The
 * service worker precaches all of them for offline use.
 *
 * A route below `RequireRole` needs a login; `roles` narrows it to those roles. The server
 * checks the same rules on every API call.
 */
function page(load: () => Promise<{ default: ComponentType }>): NonNullable<RouteObject['lazy']> {
  return async () => ({ Component: (await load()).default });
}

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppLayout />,
    errorElement: <RouteError />,
    hydrateFallbackElement: <Loading />,
    children: [
      { index: true, lazy: page(() => import('./features/home')) },

      // Account (task 15.2)
      { path: 'login', lazy: page(() => import('./features/login')) },
      { path: 'setup', lazy: page(() => import('./features/setup')) },
      { path: 'reset-password', lazy: page(() => import('./features/reset-password')) },

      // Public pages (tasks 15.3, 15.4)
      { path: 'events', lazy: page(() => import('./features/events')) },
      { path: 'series/:seriesId', lazy: page(() => import('./features/series')) },
      { path: 'events/:eventId/register', lazy: page(() => import('./features/registration')) },
      { path: 'events/:eventId/results', lazy: page(() => import('./features/results')) },
      { path: 'events/:eventId/start-list', lazy: page(() => import('./features/start-list')) },
      { path: 'events/:eventId/lookup', lazy: page(() => import('./features/lookup')) },
      { path: 'events/:eventId', lazy: page(() => import('./features/event')) },
      { path: 'changelog', lazy: page(() => import('./features/changelog')) },
      { path: 'impressum', lazy: page(() => import('./features/impressum')) },
      { path: 'demo', lazy: page(() => import('./features/demo')) },

      // Own account (any signed-in user)
      {
        element: <RequireRole />,
        children: [{ path: 'account', lazy: page(() => import('./features/account')) }],
      },

      // Big-display scoreboard (roadmap 2.6): opened from an organizer session on the venue
      // screen; the published results stay the public data source.
      {
        element: <RequireRole roles={['administrator', 'organizer', 'timekeeper']} />,
        children: [
          {
            path: 'events/:eventId/scoreboard',
            lazy: page(() => import('./features/scoreboard')),
          },
        ],
      },

      // Organizer backend (task 15.2): the feature owns every route below /admin
      {
        element: <RequireRole roles={['administrator', 'organizer']} />,
        children: [{ path: 'admin/*', lazy: page(() => import('./features/admin')) }],
      },

      // Timekeeping (task 16.5). The server also requires a grant for the event (Req 10.8).
      {
        element: <RequireRole roles={['administrator', 'organizer', 'timekeeper']} />,
        children: [
          {
            path: 'events/:eventId/timekeeping',
            lazy: page(() => import('./features/timekeeping')),
          },
        ],
      },

      { path: '*', lazy: page(() => import('./features/not-found')) },
    ],
  },
];
