# open-timing: execution status

Updated 2026-12-11. Nothing is running. The specification migrated from `.kiro/` to `docs/spec/`;
coding agents should read `AGENTS.md` at the repository root.

## Done and verified

- All specification tasks (`tasks.md`, tasks 1 to 18) are implemented. From the repository root,
  `typecheck`, `lint`, `format:check`, `build`, `npm test` and `npm run test:e2e` are green: 127 test
  files, 1676 tests pass, 149 skipped (PostgreSQL cases without `TEST_POSTGRES_URL`), and 13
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
- Visual design pass: stopwatch logo in the header, indigo primary palette, a dark scheme (the
  display can be switched per device between light, dark and the system setting), elevation
  tokens and card/table/dialog shadows, pill tabs and status badges with dots, designed empty
  states, table skeletons, a polished timekeeping view (sticky record buttons on phones,
  start/finish icons with colour hints, mono clock digits, saved flash), a results page with rank
  chips and mono times, and an event-import drop zone. The offline-ready banner is remembered per
  device. The page footer shows the running version and, in Docker builds, a link to the exact
  commit, plus the GitHub repository.
- Timekeeping says why a record is flagged for review, stored records can be corrected in the
  list (time, type, review flag - audited), the public results page refreshes itself
  every 20 s while published, events can be duplicated (settings and age groups, no
  registrations or times), and the start-list form previews how many registrations will receive
  a start number. The age-group templates include the German Cycling (BDR) road racing classes.
- The organizer has a "Times" tab per event (`/admin/events/:id/records`): all time records with
  a filter (all / unassigned / flagged), the participant's name, assignment of unassigned times
  by start number and audited deletion.
- Phase 2, the 1.3.0 subset: an unassigned start record suggests the nearest scheduled participant
  and assigns with one tap; the registration table changes the participation status in bulk; a
  late entry pre-fills the next start number and start time (the organizer create endpoint takes
  both); the device settings test the sounds and offer vibration; one tap undoes the last record
  (a pending one is discarded from the queue, an uploaded one is deleted on the server, audited).
- The remaining Phase 1 items: the registration CSV/Excel import can be previewed with `?dryRun=true`
  (the same validation and conflict checks run, but nothing is written or audited), and a participant
  can look up their result by start number plus birth year at `/events/:id/lookup`. A wrong year,
  an unknown number and unpublished results all answer 404, and repeated wrong years block the
  client address. Certificates and the new printable start-number cards carry a QR code to that
  lookup page.
- The big-display scoreboard (roadmap 2.6) at `/events/:id/scoreboard`: the first 25 ranked
  finishers overall or in one age group, in large type, with a fullscreen button and the device
  outdoor setting. Publishing and unpublishing now emit `results.updated`, so a signed-in
  scoreboard reloads through SSE at once; the 20-second poll remains the fallback.
- Public series standings at `/series/:id`: the championship ranking reduced to published events
  the visitor may access (404 until one is public), with owner and identity data stripped and
  names abbreviated when any included event abbreviates them. The organizer series page links and
  copies the public address.
- The home page is a real landing page: hero with facts, feature cards, the three steps of an
  event, and a race-day infographic (start line, finish-time bars, rank chips) — in German and
  English. Signed-in visitors still see their events with direct timekeeping links first.
- Playwright browser tests (`e2e/`, `npm run test:e2e`) run in CI on Chromium: first-run setup,
  login/logout, the account page, event creation, public registration, start list, recording
  start/finish times, publishing results, the public results page and the 360 px layout. They also
  run axe in the browser (where colour contrast and rendered sizes exist) on the public and
  admin pages, in the dark scheme and in outdoor mode, check that the start/finish buttons and
  the type switch are at least 44 by 44 px at 360 px and at 200 % text size, and that every
  keyboard stop shows a focus ring.
- Roadmap phase 7 (product and community): every event has a public page (`/events/:id`) linking
  registration, the new public start list and results; the start list is served by
  `GET /api/public/events/:id/start-list` (abbreviated names, results access password, no contact
  data) and its URL is shown on the event settings page. The footer links to an in-app changelog
  page built from `CHANGELOG.md`. Demo mode (`DEMO_MODE=true`) seeds a sandbox event with demo
  accounts, one-click sign-in and a reset at `/demo`. `docs/extensions.md` documents the API, live
  stream, import/export formats and deployment hooks for club tooling.
- Roadmap phase 4 (administration and operations): the audit log filters by entity, action, user,
  day and free text and shows an entry's full details and previous value in a drawer; before a
  migration the server backs up the database into `DATA_DIR/backups`, keeps
  `BACKUP_GENERATIONS` generations and offers them for download on `/admin/ops`, which also shows
  version, database size, row counts, the last upload per station and open SSE streams; users can
  be imported from a CSV file and the users page has a role and grant overview;
  `RATE_LIMIT_STORE=database` keeps lockouts across restarts; and an event can be saved as a
  template (settings and age groups) that pre-fills the next event.
- Roadmap phase 3 (results and communication): championship series aggregate several events per
  age group (sum of ranks or the best N, with a minimum number of scored events; see
  `docs/spec/series-ranking.md`); the results page emails its public link to registered
  participants with an email contact; upcoming events with open registration are listed publicly
  and every event downloads as an iCalendar file; registrations import from Excel files and the
  registrations and results export as Excel too; and certificates print portrait or landscape as
  configured per event.
- Roadmap phase 6 (accessibility, i18n and platform): the browser suite checks accessibility with
  axe in the dark scheme and outdoor mode, plus touch-target sizes and focus rings; the interface
  is also available in French (a new language is one file under `apps/web/src/i18n/locales/`);
  the display can be switched per device between light, dark and the system setting; the public
  registration page works at a desk without connectivity (the last loaded event page is cached
  on the device and registrations are queued and sent when the connection returns); and the
  toolchain is Vite 8 with vitest 5 and `@types/node` 22, with the vitest config using one project
  per environment instead of the removed `environmentMatchGlobs`.

- Frontend test pass: the web suite now runs with coverage (`npm run test:coverage:web`, thresholds
  in `vitest.config.ts`; measured about 92 % statements / 84 % branches). New tests cover the route
  error boundary, the browser sync environment (timers, online source, wake events), service-worker
  registration, the theme switcher's system listener, every upload-error kind of `SyncStatus`, the
  series API endpoints, deleting an event template and the scoreboard stream hook; the Playwright
  suite also checks the participant lookup in the browser (wrong birth year reveals nothing).

- Quieter, sticky top bar: the current page is a soft tinted pill instead of a solid block,
  navigation links are muted with a visible hover wash, the language and theme selects are ghost
  pills with icons, signing in is a secondary pill button in the tools cluster, and the signed-in
  account link is an initials-avatar chip (its accessible name is “Account: <name>”) with a ghost
  logout button. On phones the header stacks into three planned rows and is not sticky.

## Open items

1. **Release PRs need manual approval.** The release pull requests are authored by
   `github-actions[bot]`, so their CI required approval that expired unapproved (v1.0.1 and v1.0.2).
   Setting the `RELEASE_PLEASE_TOKEN` secret makes the PR run CI without approval; consider also
   requiring status checks on `main`.
2. **Stale tag.** `0.1` is a leftover non-semver tag next to `v1.0.0`; delete it locally and on the
   remote.

Known limitations documented in `README.md` (rate-limit counters in memory by default, no rate
limit on the public certificate endpoint, access password minimum length 8, shared client address
behind a proxy without `TRUST_PROXY`, binary genders) remain as designed for now.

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
