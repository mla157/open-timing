<p align="center">
  <img src="apps/web/public/favicon.svg" width="96" height="96" alt="The open-timing stopwatch mark">
</p>

<h1 align="center">open-timing</h1>

<p align="center">
  <strong>Your race day, on any phone with a browser.</strong><br>
  A self-hosted timekeeping app for sports events - built first for individual bike time trials,
  free and open source, with no vendor lock-in and no subscriptions.
</p>

<p align="center">
  <a href="https://github.com/mla157/open-timing/releases"><img src="https://img.shields.io/github/v/release/mla157/open-timing?label=release&logo=github" alt="Latest release"></a>
  <a href="https://hub.docker.com/r/mla157/open-timing"><img src="https://img.shields.io/docker/v/mla157/open-timing?label=docker&logo=docker&logoColor=white" alt="Docker image"></a>
  <a href="https://github.com/mla157/open-timing/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/mla157/open-timing/ci.yml?branch=main&label=CI&logo=githubactions&logoColor=white" alt="CI status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/mla157/open-timing" alt="License: MIT"></a>
</p>

---

## What it does

Organize a race in a few evenings, not a procurement project. open-timing runs on your own
server - a single Docker container with its own database is enough - and covers a whole day of
timekeeping:

1. **Before the race.** Publish a sign-up page where riders register themselves. You assign start
   numbers and start times with a click, print the start list, and hand out jobs.
2. **On race day.** Your helpers open the timekeeping view on their phones - no app install, it
   is a PWA. Every start and finish is one tap, and it works even when the network does not:
   times are recorded on the device and synced when it reconnects. Several people can timekeep
   the same event and see each other's times live.
3. **After the finish.** Rankings appear automatically, overall and per age group. Publish them
   with a link, print certificates, export everything as CSV for your club's records.

Your data stays yours: results and registrations live in your database, exports are plain files,
and deleting a registration removes the personal data.

**Try it before you host it.** A public demo instance runs at
[open-timing.de](https://open-timing.de). On its [demo page](https://open-timing.de/demo) you sign
in with one click as an organizer or timekeeper (password `demo`) and get an event with a start
list, time records and published results. Visitors can reset the sandbox data; it is also wiped on
every server start - do not store anything you care about.

## Features

- **Self-registration.** A public form per event with a configurable privacy notice, explicit
  consent, duplicate detection, rate limiting per client address, and an optional confirmation
  email.
- **Events and age groups.** Organizers create events, define age groups (or start from a
  template), choose whether age counts on the event date or the event year, and open or close
  registration.
- **Registrations and start list.** Searchable registration table, CSV import and export with a
  column mapping for club database exports and a dry-run preview before anything is written,
  start numbers and start times at a fixed interval, regeneration that keeps existing assignments,
  and a print view.
- **Timekeeping.** A mobile-friendly view for start and finish times. Keyboard and hardware
  input, start-number checks while typing, transponder codes with presets for common RFID
  systems, several stations per event, and a clock offset measurement against the server.
  Records are created on the device, queued while offline and uploaded in recording order.
  Uploads are idempotent. Other timekeepers see new records live (Server-Sent Events). An
  outdoor display mode improves readability in sunlight.
- **Results.** Ranking overall and per age group, DNS/DNF/DSQ statuses, configurable time
  resolution (seconds, tenths, hundredths, milliseconds), publication on a public results page
  with an optional access password, a participant lookup by start number and birth year, a
  full-screen live scoreboard for a venue display, and CSV and PDF export. See
  [docs/results-and-truncation.md](docs/results-and-truncation.md) for how times are truncated
  and ranked.
- **Championship series.** Aggregate several events into one ranking per age group (sum of
  placings or the best N), with public standings that include only published events.
- **Certificates.** Certificate (Urkunde) PDFs for single participants or all of them, with an
  optional background image. Certificates and printable start-number cards carry a QR code to the
  participant lookup.
- **Users and roles.** Administrator, Organizer and Timekeeper, with per-event grants for
  timekeepers, login lockout after repeated failures, password reset by email, an account page to
  change your own name and password and to manage your sessions, and an audit log of
  authentication events and administrative changes.
- **Privacy.** Deleting a registration deletes the personal data. Anonymizing an event replaces
  names and contact data and keeps the results.
- **Data exchange.** Registration CSV and Event JSON export and import, Excel (`.xlsx`) files,
  and a timer-box listener that takes lines from finish-line hardware and RFID readers
  ([docs/timer-listener.md](docs/timer-listener.md)).
- **Operations.** Health endpoint at `/health`, OpenAPI document at `/api/openapi.json`,
  automatic database migration on start, SQLite by default and PostgreSQL optionally.
- **Legal notice.** An `/impressum` page with the operator details from the `LEGAL_*`
  environment variables (§ 5 DDG, § 18 (2) MStV), linked in the footer.
- **Languages.** German and English. See [Languages](#languages).

## Branding

The visual identity is implemented once in the web app and follows from a single set of design
tokens:

- **Mark and name.** The brand mark is a stopwatch, drawn as an inline SVG in
  `apps/web/src/components/Logo.tsx`; the wordmark next to it carries the name. The favicon and
  the PWA icons (`apps/web/public/favicon.svg`, `apps/web/public/icons/`) are derived from it.
- **Colour.** The primary colour is indigo (`#4338ca`); the palette lives in
  `apps/web/src/styles/theme.css` as CSS variables. Components never use fixed colours or sizes,
  only these tokens, which also guarantees the contrast levels checked in `theme.test.ts`.
- **Light and dark.** Dark mode follows the operating system (`prefers-color-scheme`).
- **Outdoor mode.** The timekeeping view can switch to a high-contrast black-on-white scheme with
  larger type and targets for screens in direct sunlight.
- **Landing page and footer.** The home page (`/`) presents the product with a race-day
  infographic to anonymous visitors. The footer shows the running version, commit and repository
  link from `GET /api/meta`.

## Quick start with Docker

The repository contains a `Dockerfile`, a `docker-compose.yml` and an `.env.example`. You need
Docker with Compose 2.20 or newer.

```sh
git clone https://github.com/mla157/open-timing open-timing
cd open-timing
cp .env.example .env      # then edit .env, at least PUBLIC_URL
docker compose up -d      # builds the image from this repository on the first run
```

Open `http://localhost:3000` (the host port is `OPEN_TIMING_PORT` in `.env`, default 3000) and
continue with [First-run setup](#first-run-administrator-setup).

By default the container stores everything in a SQLite database in the named volume
`open-timing-data` (mounted at `/data`). Do not delete that volume. See
[docs/backup-restore.md](docs/backup-restore.md). Every setting is an environment variable,
described in [docs/configuration.md](docs/configuration.md).

To use PostgreSQL, start the optional `postgres` service with `docker compose --profile postgres up -d`
and set `DATABASE_URL` in `.env` as described in `.env.example`. To run a published image instead of building
one, set `OPEN_TIMING_IMAGE` in `.env`, for example `mla157/open-timing:latest`.
Check that the instance runs:

```sh
curl http://localhost:3000/health
# {"status":"ok","api":"ok","database":"ok"}
```

For real use put a reverse proxy with TLS in front and set `PUBLIC_URL` and `TRUST_PROXY`. See
[docs/reverse-proxy.md](docs/reverse-proxy.md).

Released versions are also published as multi-architecture images (linux/amd64 and linux/arm64)
on Docker Hub, tagged with the full version, the major.minor version and `latest`. Each GitHub
Release also has a `.tar.gz` archive of the built API and web app with a SHA-256 checksum file.
Check the archive with `sha256sum --check open-timing-<version>.tar.gz.sha256`.

## Quick start with Node.js

You need Node.js 22 or newer and npm. (The SQLite driver requires Node 22.)

```sh
npm ci
npm run build
node apps/api/dist/main.js
```

The server listens on `http://localhost:3000`. It serves the built web app from
`apps/web/dist` and stores data in `./data` (a SQLite file `open-timing.db`). Configure it with
environment variables, for example:

```sh
# PowerShell
$env:PORT = "8080"; $env:DATA_DIR = "C:\open-timing-data"; node apps/api/dist/main.js

# sh
PORT=8080 DATA_DIR=/var/lib/open-timing node apps/api/dist/main.js
```

If a setting is invalid, the process prints a message naming the setting and exits with code 1.

## First-run administrator setup

A new instance has no users. Open the web app and go to `/setup` (the app opens it when no user
exists), then enter the email address, display name and password of the first administrator.
The password needs at least 10 characters. The setup works exactly once: after the first
administrator exists, the page and the endpoint (`POST /api/setup/admin`) refuse further
requests. Whoever reaches a new instance first can create that administrator, so complete the
setup before you expose the instance to others.

Then sign in at `/login`. The administrator creates organizer and timekeeper accounts. An
organizer creates an event, its age groups and the registration form, and publishes the results.
Password reset by email needs SMTP settings (`SMTP_HOST`, `SMTP_FROM`, see
[docs/configuration.md](docs/configuration.md)). Without SMTP the server writes the email text
to its log instead of sending it.

## Languages

The web app is available in German (`de`) and English (`en`). It picks the first language of the
browser preference list that it offers and falls back to German. The language switcher in the
page header overrides this choice. A new language is one new file in
`apps/web/src/i18n/locales/`, described in [apps/web/README.md](apps/web/README.md).

## Known limitations

This is an early version. Be aware of these points:

- The public certificate endpoint (`POST /api/public/events/{eventId}/certificates/{registrationId}`)
  has no rate limit.
- The minimum length of the results access password is 4 characters. Passwords of user accounts
  need at least 10.
- The results access cookie lives until the browser session ends. The server has no expiry for
  it. It becomes invalid when the access password of the event changes or is removed.
- Behind a reverse proxy without `TRUST_PROXY=true`, all visitors share one IP address, so the
  lockout of the results access password and the registration rate limit apply to everyone
  together. See [docs/reverse-proxy.md](docs/reverse-proxy.md).
- The Docker image and the PostgreSQL support have not been run on the development machine
  (Docker is not installed there). They are verified in CI only, so treat the first deployment
  with care and keep backups.
- Rate limit and lockout counters are kept in memory by default and reset when the server
  restarts. `RATE_LIMIT_STORE=database` keeps them across restarts.
- Registration data has two genders (`male`, `female`) and one free-text contact field.

## Documentation

- [docs/configuration.md](docs/configuration.md): environment variables
- [docs/docker-hub.md](docs/docker-hub.md): the overview shown on the Docker Hub image page
- [docs/reverse-proxy.md](docs/reverse-proxy.md): TLS, headers, `TRUST_PROXY`, SSE buffering
- [docs/backup-restore.md](docs/backup-restore.md): backup and restore
- [docs/results-and-truncation.md](docs/results-and-truncation.md): how results are computed
- [docs/extensions.md](docs/extensions.md): API, live stream and formats for your own tooling
- [docs/timer-listener.md](docs/timer-listener.md): feeding finish-line hardware and RFID readers
- [CONTRIBUTING.md](CONTRIBUTING.md): development setup, tests, commits, releases
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

## License

[MIT](LICENSE)
