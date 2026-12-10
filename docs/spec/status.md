# open-timing: execution status

Updated 2026-12-09. Nothing is running. The specification migrated from `.kiro/` to `docs/spec/`;
coding agents should read `AGENTS.md` at the repository root.

## Done and verified

- All specification tasks (`tasks.md`, tasks 1 to 18) are implemented. From the repository root,
  `typecheck`, `lint`, `format:check`, `build`, `npm test` and `npm run test:e2e` are green: 89 test
  files, 1431 tests pass, 116 skipped (PostgreSQL cases without `TEST_POSTGRES_URL`), and 7
  Playwright tests in Chromium.
- Releases: v1.0.0, v1.0.1, v1.0.2 (2026-12-09). Multi-architecture Docker images (linux/amd64 and
  linux/arm64) are published on Docker Hub for 1.0.2 with tags `latest`, `1.0` and `1.0.2`; the
  source archive and checksum are attached to each GitHub release.
- The v1.0.0 and v1.0.1 image publishes failed deterministically: `npm ci` in the Docker build ran
  an implicit `node-gyp rebuild` for `better-sqlite3`, and the slim build image has no toolchain.
  Fixed with `npm ci --ignore-scripts` in the build stage (prebuilt binaries are used).
- CI now builds and smoke-tests the Docker image on every push to `main` (the multi-arch build
  stays on pull requests), so a broken Dockerfile no longer surfaces only at release time.
- The Docker Hub image page is generated from `docs/docker-hub.md` (workflow `Docker Hub overview`).
- The PostgreSQL last-administrator race is fixed (users table lock in the same transaction) and
  covered by a concurrent test; a finish before the start now counts as `incomplete` and is
  covered by unit and property tests; the OpenAPI document reports the `package.json` version.
  Repository, Docker Hub and conduct placeholders are filled in.
- Signed-in users have a `/account` page: change the display name and password (ending the other
  sessions), list their sessions and log out other devices or everywhere. Covered by API and
  component tests.
- The home page lists the events a signed-in user may work on with direct timekeeping, results and
  management links; the event header has an “Open timekeeping” shortcut; start list, registrations
  and results pages link to the next step in the workflow.
- Public registration and results URLs are shown on the event settings page and can be copied to
  the clipboard; the admin results page can copy its public URL as well.
- Administrators have an audit log viewer at `/admin/audit` with pagination.
- The timekeeping view has a back link and remembers the last start/finish type; an optional
  device setting keeps the typed start number after a record.
- Visual design pass: stopwatch logo in the header, indigo primary palette, dark scheme via
  `prefers-color-scheme` (outdoor mode still wins), elevation tokens and card/table/dialog
  shadows, pill tabs and status badges with dots, designed empty states, table skeletons, a
  polished timekeeping view (sticky record buttons on phones, start/finish icons with colour
  hints, mono clock digits, saved flash), a results page with rank chips and mono times, and an
  event-import drop zone. The offline-ready banner is remembered per device. The page footer
  shows the running version and, in Docker builds, a link to the exact commit, plus the GitHub
  repository.
- Timekeeping says why a record is flagged for review, the public results page refreshes itself
  every 20 s while published, events can be duplicated (settings and age groups, no
  registrations or times), and the start-list form previews how many registrations will receive
  a start number. The age-group templates include the German Cycling (BDR) road racing classes.
- The home page is a real landing page: hero with facts, feature cards, the three steps of an
  event, and a race-day infographic (start line, finish-time bars, rank chips) — in German and
  English. Signed-in visitors still see their events with direct timekeeping links first.
- Playwright browser tests (`e2e/`, `npm run test:e2e`) run in CI on Chromium: first-run setup,
  login/logout, the account page, event creation, public registration, start list, recording
  start/finish times, publishing results, the public results page and the 360 px layout.

## Open items

1. **Browser checks beyond the smoke test.** The Playwright suite covers the main happy path and
   360 px, but not rendered target sizes, focus rings, outdoor mode or axe `color-contrast` in a
   real browser. The manual checklist remains in `apps/web/README.md` ("Browser checks").
2. **Release PRs need manual approval.** The release pull requests are authored by
   `github-actions[bot]`, so their CI required approval that expired unapproved (v1.0.1 and v1.0.2).
   Setting the `RELEASE_PLEASE_TOKEN` secret makes the PR run CI without approval; consider also
   requiring status checks on `main`.
3. **Stale tag.** `0.1` is a leftover non-semver tag next to `v1.0.0`; delete it locally and on the
   remote.
4. **Toolchain.** vitest and Vite are pinned to each other (Vite 5); bump them together.
   `@types/node` is still 20 while the runtime requires Node 22 or newer.

Known limitations documented in `README.md` (rate-limit counters in memory, no rate limit on the
public certificate endpoint, access password minimum length 4, shared client address behind a
proxy without `TRUST_PROXY`, binary genders) remain as designed for now.

## Decisions to review (from the original build)

- No ORM: the schema is defined once as data and DDL is generated for SQLite and PostgreSQL
  (`apps/api/src/db/schema.ts`). `docs/spec/design.md` still names Drizzle ORM and headless
  HTML-to-PDF; both deviate from the shipped implementation (see `AGENTS.md`).
- PDF generation uses `pdf-lib` (pure JS).
- Registration gender is `male | female`; contact is one free-text field.
- Role matrix: organizers can do everything except manage users; timekeepers only record and view
  on granted events.
- Service worker updates wait for the user, so an update never reloads a timekeeping view
  mid-event.
- The timekeeping page loads the event and start list from the network and does not cache them;
  the page cannot be opened while offline. Once open, going offline works.
- Timekeeping start number lookup uses `GET /start-list` because timekeepers lack
  `registration.manage`.
- Docker image: `node:24-bookworm-slim`, no native compilation (prebuilt binaries of
  `@node-rs/argon2` and `better-sqlite3`).
- release-please runs as one root component; the whole release flow is in one workflow because a
  release made with the default `GITHUB_TOKEN` does not trigger other workflows.
