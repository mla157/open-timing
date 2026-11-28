# open-timing: execution status

Updated after the second session. Nothing is running.

## Done and verified (tasks 1 to 15, 16.1 to 16.5, 17.1 to 17.4)

From the repo root, `typecheck`, `lint`, `format:check`, `build` and `npm test` are green: 80 test files, 1260 tests pass, 111 skipped (PostgreSQL, see risks). Node is not on PATH in the Kiro shell; run `$env:Path = "C:\Program Files\nodejs;" + $env:Path` first.

- 15.2 finished: type error in `LoginPage.test.tsx` fixed, all admin routes confirmed, tests added for age groups, users, start list, timekeepers, results and certificates. Bugs fixed on the way: start-list field errors, silent failure of the timekeeper candidate load, password label and focus on the results page, placeholder insertion on an unfocused certificate text field.
- 16.5 timekeeping UI in `features/timekeeping` (TimekeepingPage, TimekeepingView, SyncStatus, record feed over SSE, device settings).
- 17.1 `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `.env.example`. 17.2 `.github/workflows/ci.yml`. 17.4 `.github/workflows/release.yml`, `release-please-config.json`, `.release-please-manifest.json`. 17.3 `LICENSE` (MIT), `README.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `docs/`.
- `engines.node` in `package.json` is now `>=22` (better-sqlite3 13 requires it).

## Remaining

- 16.6 accessibility and responsive tests (axe, 360 px no horizontal scroll, keyboard traversal, outdoor contrast). jsdom has no layout, so 44 px targets and 360 px fit are only checked against the CSS source so far. A real-browser check (for example Playwright) would settle this; decide whether to add it.
- 18 final checkpoint.

## Placeholders to fill in

- `CODE_OF_CONDUCT.md`: `[INSERT CONTACT METHOD]`.
- `README.md`, `CONTRIBUTING.md`: `<repository-url>`, `<dockerhub-user>`. License holder is "open-timing contributors".
- GitHub repo settings: allow Actions to create pull requests; secrets `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`; optional `RELEASE_PLEASE_TOKEN`.

## Decisions to review

- No Drizzle ORM: the schema is defined once as data and DDL is generated for SQLite and PostgreSQL (`apps/api/src/db/schema.ts`).
- PDF generation uses `pdf-lib` (pure JS), not headless HTML-to-PDF.
- Registration gender is `male | female`; contact is one free-text field.
- Age-group min/max are ages under both age bases.
- Role matrix: organizers can do everything except manage users; timekeepers only record and view on granted events.
- Vite 5 (pinned by vitest 2). Bump vitest and Vite together later.
- Service worker updates wait for the user, so an update never reloads a timekeeping view mid-event.
- Timekeeping page loads the event and start list from the network and does not cache them, so participant names stay off the device. The page cannot be opened while offline; once open, going offline works. Say if a cache is wanted.
- Timekeeping start number lookup uses `GET /start-list` because timekeepers lack `registration.manage`.
- Both timekeeping sounds are off by default.
- Docker image: `node:24-bookworm-slim`, no native compilation (prebuilt binaries of `@node-rs/argon2` and `better-sqlite3`).
- release-please runs as one root component; the whole release flow is in one workflow because a release made with `GITHUB_TOKEN` does not trigger other workflows.

## Open risks

- Not run anywhere yet: the Docker build (including arm64 under QEMU), `docker compose config`, named-volume permissions, the HEALTHCHECK, and all GitHub workflows (no `actionlint` run). Docker is not installed on this machine. The first CI run is the real test.
- PostgreSQL paths are reviewed by reading only. 111 tests are skipped without `TEST_POSTGRES_URL`; the CI job `test-postgres` should run them.
- Behind a reverse proxy without `TRUST_PROXY=true`, all visitors share one IP, so the results-password lockout can lock everyone out. Documented in `docs/reverse-proxy.md`.
- Public certificate endpoint has no rate limit. Access password minimum length is 4. The access cookie has no server-side expiry. Rate-limit counters are in memory. All listed in the README.
- `npm audit` reports dev-time issues in the Vite 5 / vitest / workbox-build chain; production dependencies are clean.
- Small gaps noticed during audits: after an administrator removes their own administrator role the session roles are not refreshed until the next request; a template applied to an event with registrations returns `reassigned` but the page does not show it; the certificate preview cannot show whether the stored image is a logo or a background (needs an `api.certificates.imageKind()` reading `X-Certificate-Image-Kind`).
- No git commit exists yet (`main` has no commits). release-please needs Conventional Commit history.

## Dispatch notes

- The `spec-task-execution` agent is not registered, so work runs through `general-task-execution`. Parent task boxes in `tasks.md` are updated by script.
