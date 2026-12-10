# @open-timing/web

The React PWA of open-timing: registration form, results page, organizer backend and timekeeping
view. React 19, TypeScript, Vite, react-router 7. The API serves the built files from
`apps/web/dist` (`WEB_DIST_DIR`) with an `index.html` fallback for client-side routes.

```
npm run dev -w @open-timing/web      # http://localhost:5173, forwards /api and /health to
                                     # http://localhost:3000 (OPEN_TIMING_API_URL changes it)
npm run build -w @open-timing/web    # type check + production build + service worker
npm test                             # from the repository root; web tests run in jsdom
```

## Layout

```
src/
  main.tsx            providers and router
  routes.tsx          the route table (the one shared file a feature edits)
  features/<name>/    one folder per view: index.ts, XPage.tsx, messages.ts, its own CSS and tests
  components/         base components (WCAG-minded), one file per component, CSS beside it
  api/                typed API client, one file per endpoint group
  auth/               AuthProvider (useAuth), RequireRole, post-login redirect
  i18n/               translations, language detection, formatting
  hooks/              usePageTitle, useOnlineStatus
  pwa/                service worker options and registration, UpdatePrompt
  styles/             theme.css (tokens), base.css
  theme/              outdoor mode attribute
  test/               test helpers: renderWithProviders, createFakeApi, expectNoA11yViolations
```

## Adding a view

1. Create `src/features/<name>/` with a page component as the default export of `index.ts`.
2. Add one line to `src/routes.tsx`, for example
   `{ path: 'events/:eventId/results', lazy: page(() => import('./features/results')) }`.
   Put the route below `<RequireRole roles={[…]} />` if it needs a login. A view with several
   pages (the backend) is mounted once as `admin/*` and declares its own `<Routes>` inside.
3. Call `usePageTitle(...)` once with the text of the page's `<h1>`.
4. Prefix the CSS classes of the feature with its name (`results-table`), and use only the
   variables of `styles/theme.css`, so outdoor mode (`<html data-outdoor="true">`) applies.

## Texts (i18n)

Every visible text comes from a translation file (Req 13.3). Nothing lists the files: they are
found when the app is built.

- Core texts (`common`, `layout`, `errors`, `enums`, `components`, …) are in
  `src/i18n/locales/<lang>.ts`. `de.ts` is the source of truth and the fallback; the other files
  must have exactly its keys. **A new language is a new file `locales/<lang>.ts`** with
  `languageName` and `messages`. It appears in the language switcher by itself. Texts that a
  feature has not translated are shown in German.
- A feature adds its texts in `src/features/<name>/messages.ts` (namespace `<name>`, camel case:
  `not-found` gives `notFound`). It exports `de` and `en` and registers the namespace for the
  type checker, so `t('<name>.key')` is checked:

  ```ts
  import type { Translation } from '../../i18n/types';
  export const de = {
    title: 'Ergebnisse',
    count_one: '{count} Platz',
    count_other: '{count} Plätze',
  };
  export const en: Translation<typeof de> = {
    title: 'Results',
    count_one: '{count} place',
    count_other: '{count} places',
  };
  declare module '../../i18n/types' {
    interface FeatureMessages {
      results: typeof de;
    }
  }
  ```

- In components: `const { t, format } = useI18n()`. `t('x.key', { name })` replaces `{name}`;
  `t('x.count', { count: 3 })` picks `count_one` / `count_other`. `format.number`, `format.isoDate`
  (event dates, no time zone), `format.dateTime`, `format.elapsed(ms, resolution)` use the
  active language. `describeError(t, error)` gives the text for any failed API call; field
  errors (`error.fieldMessages`) are worded by the form.
- `src/i18n/messages.test.ts` fails when a language lacks keys or placeholders of German.

## API calls

`const api = useApi()` (a fake one in tests: `createFakeApi({ 'GET /api/x': { body } })`).
Methods are grouped like the server routes: `api.events`, `api.registrations`, `api.public`, …
Every failure is an `ApiError` (`status`, `code` = the server's `error`, `message`, `fields`,
`detail(key)` for extras such as `registrationCount`). Network failures have status 0.
To add an endpoint, add a method to the group file in `src/api/` that owns the route and the
shape to `src/api/types.ts`. Downloads have `…Url()` helpers for `<a href download>`.

## Components

`Button`, `LinkButton`, `TextField`, `TextArea`, `Select`, `Checkbox`, `Fieldset`, `Alert`,
`ErrorSummary`, `Table`, `Dialog`, `ConfirmDialog`, `Loading`, `VisuallyHidden`, `SkipLink`
(barrel: `src/components`). Controls take `label`, `hint`, `error` and `required` and wire
`aria-describedby` and `aria-invalid`. A form shows an `ErrorSummary` after a failed submit and
the `error` at each field. Test each new component with `expectNoA11yViolations`.

## Accessibility and responsive tests

`src/a11y/` holds the suite for Req 6.1, 13.4, 17.8, 20.2 and 20.4. It runs in jsdom with the
rest of the tests, so it checks what jsdom can: the DOM with axe (`views.test.tsx`: the key views
in German and English, normal display and outdoor mode), keyboard use of the timekeeping view
(`keyboard.test.tsx`), the layout rules in the style sheets (`responsive.test.ts`, rules R1 to R7
in its header comment), and WCAG contrast ratios computed from the tokens of `styles/theme.css`
(`contrast.test.ts`, next to `styles/theme.test.ts`). A new style sheet is checked
automatically; a new raw `<table>` or a flex row without `flex-wrap` fails until it is justified
in `responsive.test.ts`.

## Browser checks

The Playwright suite in `e2e/` runs in a real Chromium against the built app (see
`CONTRIBUTING.md`): first-run setup, login and logout, the account page, event creation, public
registration, the start list, recording start and finish times, publishing results, the public
results page and the 360 px layout. It runs in CI on every pull request and push to `main`.

Everything else that jsdom cannot check is still worth a manual look before a release. Use a
360 px wide viewport, with and without outdoor mode (`html[data-outdoor="true"]`), in German and
English.

- **No horizontal scroll at 360 px** (Req 6.1, 20.4): `document.documentElement.scrollWidth`
  equals `clientWidth` on the timekeeping view with records, warnings and a long station name,
  on the results page, the registration form and the backend lists. Include outdoor mode with
  the largest clock text (`12:34:56.789`) and a seven digit start number, which are the widest
  content of the app.
- **Rendered target size** (Req 6.2): `getBoundingClientRect()` of the start and finish buttons
  and of both options of the type switch is at least 44 by 44 px, also at a browser text size
  of 200 %.
- **Contrast in sunlight** (Req 20.2): the ratios are computed from the tokens, but how a screen
  looks in direct sun depends on the device and its brightness. Check outdoor mode outdoors on a
  phone, and with axe `color-contrast` in a real browser, which jsdom cannot run.
- **Focus ring**: the ring is visible on every control, also on the radio button of the type
  switch (the ring is drawn on its option), the sort buttons of tables and inside dialogs.
- **Tab order and screen readers**: Tab order follows the visual order at 360 px (the cards of
  the results page, wrapped rows of the timekeeping view); VoiceOver, TalkBack and NVDA announce
  the live regions (last recorded time, check of the start number, new records).
- **Real keyboards and hardware**: the recording key (F5 is the reload key of browsers) and
  RFID or push-button devices that type keys.

## Offline

The production build registers a service worker that precaches the app shell and answers every
page navigation with `index.html` (`src/pwa/workbox-options.ts`). It never caches `/api` or
`/health`. A new version waits until the user clicks "Update now". `AuthProvider` keeps the last
session on the device, so the timekeeping view opens without a network.
