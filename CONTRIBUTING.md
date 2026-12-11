# Contributing to open-timing

Thank you for helping. This guide explains how to set up the project, how to run the checks, how
to write commit messages, and how releases are made. Everyone who takes part follows the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Development setup

You need Node.js 22 or newer and npm. The SQLite driver (`better-sqlite3` 13) requires Node 22,
and CI tests Node 22 and 24. (The `engines` field in the root `package.json` still says 20.)
Docker is optional. You need it only to run a local PostgreSQL for the PostgreSQL tests or to
build the image.

```sh
git clone https://github.com/mla157/open-timing open-timing
cd open-timing
npm ci
npm run build
```

Run `npm run build` once after cloning, and again after you change `packages/shared` or
`packages/domain`. The other packages import the built output (`dist/`) of these two.

To run the application from source:

```sh
npm run build
node apps/api/dist/main.js                # API and built web app on http://localhost:3000
```

To work on the web app with hot reload, keep the API running and start the dev server in a second
terminal:

```sh
npm run dev -w @open-timing/web           # http://localhost:5173, forwards /api and /health to :3000
```

The dev server forwards to `http://localhost:3000`. Set `OPEN_TIMING_API_URL` to use another
address. Settings of the API are environment variables, see
[docs/configuration.md](docs/configuration.md). `DATA_DIR` defaults to `./data`, which is
ignored by git.

On Windows with PowerShell, set a variable with `$env:PORT = "8080"` before the command.

## Scripts

Run these from the repository root.

| Command                     | What it does                                                           |
| --------------------------- | ---------------------------------------------------------------------- |
| `npm run build`             | Builds `shared`, then `domain`, then the API and the web app.          |
| `npm run typecheck`         | Type-checks all packages without writing files.                        |
| `npm run lint`              | Runs ESLint (includes accessibility rules for the web app).            |
| `npm run format`            | Formats all files with Prettier.                                       |
| `npm run format:check`      | Checks the formatting without changing files. CI uses this.            |
| `npm test`                  | Runs all tests once (Vitest).                                          |
| `npm run test:web`          | Runs only the frontend tests (Vitest project `web`, jsdom).            |
| `npm run test:coverage:web` | Frontend tests with a coverage report and thresholds (`coverage/web`). |
| `npm run test:e2e`          | Runs the browser end-to-end tests (Playwright, Chromium).              |

A pull request must pass `build`, `lint`, `typecheck`, `format:check`, `test` and `test:e2e`. Run
them before you push.

The browser tests need the built app and a Chromium download once:

```sh
npm run build
npx playwright install chromium
npm run test:e2e
```

## Project layout

```
apps/
  api/            Fastify server: routes, auth, services, database access, PDF, email
  web/            React PWA (see apps/web/README.md for conventions and how to add a view)
packages/
  shared/         Types, enums and JSON schemas used by the API and the web app
  domain/         Pure logic without I/O: results and ranking, age groups, start list,
                  CSV and Event JSON, clock sync, attempt limiter, authorization, privacy
docs/             Operator documentation
docs/spec/        Requirements, design and task list of the project
AGENTS.md         Guidance for coding agents
```

Keep calculations in `packages/domain` as pure functions. The API and the web app call them, so
that a result is the same wherever it is computed. Read `docs/spec/requirements.md`
and `design.md` for the reasons behind the design.

The database layer supports SQLite and PostgreSQL through one schema definition
(`apps/api/src/db/schema.ts`) that generates the SQL for both. Change the schema and the
migrations (`apps/api/src/db/migrations.ts`) together, and make sure both databases work.

## Tests

Tests are Vitest files next to the code (`*.test.ts`, `*.test.tsx`). Web tests run in jsdom, all
others in Node. Add or update tests with every change of behavior.

```sh
npm test                                   # everything, once
npm run test:web                           # only the frontend tests
npm run test:coverage:web                  # frontend tests with coverage (see below)
npx vitest --run packages/domain           # one folder
npx vitest --run apps/api/src/results.test.ts
npx vitest packages/domain                 # watch mode
```

The frontend suite is Vitest with React Testing Library in jsdom (component and integration
tests through the providers and a fake API) plus the Playwright browser tests in `e2e/` for what
jsdom cannot check. There is deliberately no second runner (Jest/Cypress): one Vitest project per
environment is the convention of this repository (see `AGENTS.md`). `npm run test:coverage:web`
prints per-file coverage of `apps/web/src` (without test helpers, fixtures and translation data)
and fails below the thresholds in `vitest.config.ts`, so new code needs new tests rather than
dragging the numbers down.

### Property tests (fast-check)

The correctness rules of the domain logic (ranking, truncation, age groups, CSV round-trips,
clock offset, de-duplication, lockouts) are tested with property-based tests using
[fast-check](https://fast-check.dev). They are the files named `*.property.test.ts` in
`packages/domain/src` and some tests in other packages. The design document lists the
properties and their numbers. Each property test:

- runs at least 100 generated cases (`numRuns`),
- is named `Feature: open-timing, Property <n>: <text>`, with the number and text from
  `design.md`,
- tests one property of the pure functions, not the I/O around them.

When a property test fails, fast-check prints the seed and the smallest failing input. Turn
that input into a normal example test, then fix the code.

### PostgreSQL tests

The API tests run against SQLite by default. The tests for PostgreSQL are skipped unless the
environment variable `TEST_POSTGRES_URL` is set. Without it, more than 100 tests are skipped, and a
green local run says nothing about PostgreSQL. CI runs them against a PostgreSQL service.

To run them locally, start a PostgreSQL server and point the variable at an empty database:

```sh
docker run --rm -d --name ot-pg -e POSTGRES_PASSWORD=test -e POSTGRES_DB=open_timing_test -p 5432:5432 postgres:17
export TEST_POSTGRES_URL=postgres://postgres:test@localhost:5432/open_timing_test
npm test
docker stop ot-pg
```

In PowerShell: `$env:TEST_POSTGRES_URL = "postgres://postgres:test@localhost:5432/open_timing_test"`.

Every test creates its own schema (`ot_test_<random>`) in that database and drops it at the
end, so the database user needs the right to create schemas. Use a throwaway database, not one
with real data.

## Commits and pull requests

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/). The release
tool ([release-please](https://github.com/googleapis/release-please)) reads them to choose the
next version number and to write the changelog, so the format matters.

```
<type>(<optional scope>): <short description in the imperative>

<optional body>

<optional footer, for example "BREAKING CHANGE: ..." or "Closes #123">
```

| Type                                               | Use for                              | Version change before 1.0.0       |
| -------------------------------------------------- | ------------------------------------ | --------------------------------- |
| `feat`                                             | A new feature for users or operators | minor                             |
| `fix`                                              | A bug fix                            | patch                             |
| `perf`                                             | A performance improvement            | patch                             |
| `docs`, `test`, `refactor`, `build`, `ci`, `chore` | Changes without effect on users      | none (not a release on their own) |

A breaking change is marked with `!` after the type (`feat(api)!: rename the export path`) or with
a `BREAKING CHANGE:` footer. It raises the major version. While the version is below 1.0.0, a
breaking change raises the minor version instead, and `feat` raises the minor version too (see
`bump-minor-pre-major` in `release-please-config.json`). From 1.0.0 on, `feat` raises the minor
version and a breaking change the major version. The changelog lists the changes that
release-please considers releasable (`feat`, `fix`, `perf`), grouped by type.
Examples:

```
feat(results): add PDF export for age group results
fix(timekeeping): keep queued records in recording order after a reconnect
docs: describe the nginx settings for the live stream
feat(api)!: remove the legacy /api/v0 routes
```

Write the description for the changelog reader. Use one commit per logical change. If you
merge pull requests by squash, the title of the pull request becomes the commit message on
`main`, so the title must follow the same format.

Before you open a pull request:

1. Make sure `npm run build`, `lint`, `typecheck`, `format:check` and `test` pass.
2. Update the documentation when behavior or settings change. Environment variables are listed in
   `docs/configuration.md` and come from `apps/api/src/config.ts`.
3. For a user-visible text, add the German and the English text. The test
   `apps/web/src/i18n/messages.test.ts` fails when a language lacks keys.
4. Describe what changed and why in the pull request.

## Releases

Releases are automated. Maintainers do not edit version numbers or `CHANGELOG.md` by hand.

1. Commits in Conventional Commits format are merged into `main`.
2. release-please keeps a **release pull request** open. It contains the next semantic version
   and the generated changelog.
3. A maintainer merges the release pull request when the release is ready. This creates the Git
   tag and a GitHub Release.
4. The release workflow (`.github/workflows/release.yml`) then runs the publishing jobs. They
   run in the same workflow run as release-please, because a release made with the built-in
   token does not start other workflows:
   - The multi-architecture container image (linux/amd64 and linux/arm64) is built and pushed to
     Docker Hub with the tags `<major>.<minor>.<patch>`, `<major>.<minor>` and `latest`.
   - The API and the web app are built and packed into a `.tar.gz` archive. The archive and a
     SHA-256 checksum file are attached to the GitHub Release.

### Required repository secrets

The image is pushed to Docker Hub with credentials from the repository secrets. Credentials are
never stored in the repository or in the workflow files. A maintainer with admin rights adds these
in the repository settings under **Settings > Secrets and variables > Actions**:

| Secret               | Value                                                                                  |
| -------------------- | -------------------------------------------------------------------------------------- |
| `DOCKERHUB_USERNAME` | The Docker Hub user or organization that owns the image.                               |
| `DOCKERHUB_TOKEN`    | A Docker Hub access token with read and write rights. Do not use the account password. |

The image is pushed as `<DOCKERHUB_USERNAME>/open-timing`. Without these two secrets the image
publishing job fails. The GitHub Release, the tag and the archive do not depend on them. Rotate
the token in Docker Hub and update the secret when a maintainer leaves.

Optionally, the secret `RELEASE_PLEASE_TOKEN` can hold a personal access token. With it, CI runs
on the release pull request. Without it the workflow uses the built-in `GITHUB_TOKEN`, and the
repository setting **Settings > Actions > General > Allow GitHub Actions to create and approve
pull requests** must be on, so that release-please can open the release pull request.

## Reporting problems

Open an issue and describe what you did, what you expected and what happened. For security
problems, do not open a public issue. Contact the maintainers privately through the address
listed in the [Code of Conduct](CODE_OF_CONDUCT.md) until a security contact is published.
