# AGENTS.md

Guidance for coding agents (and humans) working in this repository. The project is **open-timing**,
a self-hosted web application for sports timekeeping, built first for individual bike time trials.
One Node.js process serves a Fastify API and a React PWA; SQLite by default, PostgreSQL optional.

## Where the ground truth lives

| File                        | Contents                                                                |
| --------------------------- | ----------------------------------------------------------------------- |
| `docs/spec/requirements.md` | Numbered requirements (`Req 1.1`, `Req 5.6`, ...), the product contract |
| `docs/spec/design.md`       | Architecture and the reasoning behind the technology choices            |
| `docs/spec/tasks.md`        | The original implementation plan (all tasks are done; historical)       |
| `docs/spec/status.md`       | Current verified state and open items — start here for new work         |
| `README.md`                 | Operator-facing features, quick start, known limitations                |
| `CONTRIBUTING.md`           | Development setup, test and commit conventions                          |

Notes:

- Source code comments cite requirements as `Req N.N`. Keep these numbers stable: they refer to
  sections of `docs/spec/requirements.md`, which must not be renumbered.
- `ref/` may hold the TriaZeit manual that the requirements were reviewed against. It is local and
  untracked; do not rely on it being present.
- `docs/spec/design.md` predates parts of the implementation. Two deviations are intentional:
  there is **no ORM** — the schema is defined once as data in `apps/api/src/db/schema.ts` and DDL is
  generated for both dialects — and PDFs are produced with **pdf-lib**, not headless HTML-to-PDF.
  Trust the code and `CONTRIBUTING.md` where they disagree with the design document.

## Commands

Run everything from the repository root. Node.js **22 or newer** is required (`better-sqlite3` 13).

```sh
npm ci                 # install exactly what the lockfile pins
npm run build          # shared -> domain -> api, web (later workspaces need earlier dist)
npm run typecheck      # tsc --noEmit over the whole repository
npm run lint           # eslint
npm run format:check   # prettier (files use LF; see .gitattributes)
npm test               # vitest --run over all workspaces
npm run test:e2e       # playwright (needs npm run build and `npx playwright install chromium` once)
```

- API tests marked for PostgreSQL are skipped unless `TEST_POSTGRES_URL` is set
  (`apps/api/src/test-helpers.ts`); each test creates and drops its own schema.
- Web tests run in jsdom. The a11y suite in `apps/web/src/a11y` can only check what jsdom can; the
  gaps are listed under "Browser checks" in `apps/web/README.md`.
- The API serves the built web app from `apps/web/dist`; `apps/api/dist` and the package `dist`
  folders are build output and never committed.

## Testing conventions

- Tests live next to the code as `*.test.ts` / `*.test.tsx`. API tests build the Fastify app with
  `buildApp` from `apps/api/src/app.ts` and call it with `app.inject` (see `app.test.ts` and
  `test-helpers.ts`).
- Pure domain logic is tested with unit tests and fast-check property tests. Property tests run at
  least 100 iterations and are tagged `Feature: open-timing, Property {n}: {text}`; keep that
  tagging when you add property tests.
- Frontend tests use Testing Library; asynchronous assertions (for example `document.title`) are
  wrapped in `waitFor`. Offline queue tests use `fake-indexeddb`.

## Code conventions

- TypeScript strict mode, ESLint (`typescript-eslint`) and Prettier (single quotes, trailing
  commas, print width 100, LF endings). No `console.log` in application code.
- The API is ESM: relative imports use explicit `.js` suffixes even in `.ts` files.
- Keep calculations pure and put them in `packages/domain` (no I/O there), so that a result is the
  same wherever it is computed. The API and the web app call these functions.
- The database layer supports SQLite and PostgreSQL through one schema definition
  (`apps/api/src/db/schema.ts`). To change the schema: update the table/column specs, add a
  migration in `apps/api/src/db/migrations.ts` (new columns must be nullable and declare
  `addedIn`), and make sure both dialects work. SQL uses `?` placeholders, which are rewritten for
  PostgreSQL — statements must not contain a literal `?` inside strings.
- SQLite runs on one serialized connection (`BEGIN IMMEDIATE` for transactions); only use the `tx`
  handle inside `db.transaction`, never the outer database, or the query will not join the
  transaction.
- Everything user-facing is bilingual (German and English). New UI text needs entries in both
  locales under `apps/web/src/i18n/locales/`.

## Commits and releases

- Conventional Commits. `release-please` watches `main` and opens a release pull request that bumps
  the version and `CHANGELOG.md`; merging it tags the release, publishes multi-arch Docker images
  and attaches a source archive.
- `docs:`/`ci:`/`chore:` commits do not create a release. `fix:` and `feat:` do.
- The Docker Hub image page is generated from `docs/docker-hub.md` by the `Docker Hub overview`
  workflow; edit that file, not the Hub page directly.

## Current open items

See `docs/spec/status.md` for the maintained list. Highlights at the time of writing: browser-level
a11y/Playwright checks, release PRs that still need manual approval (`RELEASE_PLEASE_TOKEN`), and
the Vite/vitest toolchain bump.
