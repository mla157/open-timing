# Configuration

open-timing reads all of its configuration from environment variables when it starts. No
variable is required. Every optional variable has the default shown below.

The list comes from the configuration loader, `apps/api/src/config.ts`. When a setting is added or changed there, update this page too.

If a value is invalid, the server logs a message that names the setting and exits with code 1.
Whitespace around a value is removed, and an empty value counts as not set.

## Docker

With Docker Compose, put the variables in a `.env` file next to `docker-compose.yml` (start from
`.env.example`). The compose file passes these variables on to the container: `PUBLIC_URL`,
`TRUST_PROXY`, `LOG_LEVEL`, `SESSION_TIMEOUT_MINUTES`, `SESSION_ABSOLUTE_TIMEOUT_MINUTES`,
`DEMO_MODE`, `BACKUP_GENERATIONS`,
`RATE_LIMIT_STORE`, `DATABASE_URL`, the `SMTP_*` variables and the `LEGAL_*` variables.
Compose also reads a few variables for itself and does not pass them on: `OPEN_TIMING_PORT`
(host port), `OPEN_TIMING_IMAGE` and the `POSTGRES_*` values of the optional PostgreSQL service.

The image sets `HOST=0.0.0.0`, `PORT=3000`, `DATA_DIR=/data` and
`WEB_DIST_DIR=/app/apps/web/dist`, and the `/data` directory is a volume. The compose file does
not pass these four variables on. Change the host port with `OPEN_TIMING_PORT`. If you run the
image another way (`docker run -e ...`), you can set any variable below.

## Server

| Variable                           | Type                     | Default                 | Meaning                                                                                                                                                                                                                                                                     |
| ---------------------------------- | ------------------------ | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HOST`                             | string                   | `0.0.0.0`               | Network address the server binds to. Use `127.0.0.1` to accept only local connections, for example behind a reverse proxy on the same machine.                                                                                                                              |
| `PORT`                             | integer, 0 to 65535      | `3000`                  | TCP port the server listens on.                                                                                                                                                                                                                                             |
| `PUBLIC_URL`                       | URL, `http:` or `https:` | `http://localhost:3000` | The address users open in the browser. It is used for the links in emails (password reset). When it starts with `https:`, the session and results access cookies get the `Secure` flag. Trailing slashes are removed. Set it to your real `https://` address in production. |
| `TRUST_PROXY`                      | boolean                  | `false`                 | Set to `true` when a reverse proxy is in front of the server, so the client address is read from `X-Forwarded-For`. See [reverse-proxy.md](reverse-proxy.md) before you set it.                                                                                             |
| `SESSION_TIMEOUT_MINUTES`          | integer, 1 to 525600     | `60`                    | Inactivity period after which a login session expires, in minutes.                                                                                                                                                                                                          |
| `SESSION_ABSOLUTE_TIMEOUT_MINUTES` | integer, 1 to 525600     | `10080` (7 days)        | Absolute session lifetime from the login, in minutes. An actively used session also ends here, so a copied token cannot be kept alive indefinitely.                                                                                                                         |
| `LOG_LEVEL`                        | string                   | `info`                  | One of `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent`. Case does not matter.                                                                                                                                                                                  |
| `WEB_DIST_DIR`                     | path                     | not set                 | Directory with the built web app. When not set, the server uses `apps/web/dist` next to the API. If the directory does not exist, the server runs as an API only.                                                                                                           |

Boolean values accept `true`, `1`, `yes`, `false`, `0` and `no`, in any letter case.

## Data storage

| Variable       | Type         | Default  | Meaning                                                                                                                                                                                                                                                                                                                                                    |
| -------------- | ------------ | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATA_DIR`     | path         | `./data` | Directory for persistent data. Relative paths are resolved against the working directory of the process. With the default database it holds the SQLite file `open-timing.db` (and its `-wal` and `-shm` files). The server creates the directory when it is missing. In Docker, mount a volume here.                                                       |
| `DATABASE_URL` | database URL | not set  | Selects the database. Not set: SQLite file `open-timing.db` in `DATA_DIR`. `postgres://…` or `postgresql://…`: PostgreSQL. `sqlite:<file>`: SQLite in that file (relative paths are resolved against the working directory). `sqlite::memory:` keeps the data in memory and loses it on exit, which is only useful for tests. Any other value is an error. |

The database schema is migrated automatically on start. See
[backup-restore.md](backup-restore.md) for backups.

## Backups and rate limits

| Variable             | Type                   | Default  | Meaning                                                                                                                                                                                                                             |
| -------------------- | ---------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BACKUP_GENERATIONS` | integer, 0 to 100      | `5`      | Before a migration changes the schema, the server writes a backup to `DATA_DIR/backups` and keeps this many generations (oldest removed). `0` turns automatic backups off. The backups are listed and downloadable at `/admin/ops`. |
| `RATE_LIMIT_STORE`   | `memory` or `database` | `memory` | Where the counters of failed logins, registration submissions and results access passwords live. `memory` resets them on restart. `database` stores them in the database, so a lockout survives a restart.                          |

## Email (optional)

Email is used for password reset links and for registration confirmations of events that enable
them. When `SMTP_HOST` is not set, no email is sent, and the server writes the text of the email
to its log instead — those log lines contain working password-reset links, so treat the log as
credential-equivalent and protect access to it (or configure SMTP).

| Variable        | Type                | Default | Meaning                                                                                                                                                                      |
| --------------- | ------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SMTP_HOST`     | string              | not set | Host name of the SMTP server. Setting it turns on email sending.                                                                                                             |
| `SMTP_FROM`     | string              | not set | Sender address of the emails. Required when `SMTP_HOST` is set.                                                                                                              |
| `SMTP_PORT`     | integer, 1 to 65535 | `587`   | Port of the SMTP server.                                                                                                                                                     |
| `SMTP_SECURE`   | boolean             | `false` | `true` uses TLS from the start of the connection (typically port 465). `false` uses plain connection, upgraded with STARTTLS when the server offers it (typically port 587). |
| `SMTP_USER`     | string              | not set | User name for SMTP authentication. Must be set together with `SMTP_PASSWORD`.                                                                                                |
| `SMTP_PASSWORD` | string              | not set | Password for SMTP authentication. Must be set together with `SMTP_USER`. Never commit it.                                                                                    |

## Demo mode

Turns the instance into a shared sandbox, for example for a public demo server. On start it
seeds two demo accounts and a sample event with age groups, registrations, a start list, time
records and published results. The page `/demo` offers one-click sign-in as a demo account and a
reset that deletes every row of the database and seeds it again.

| Variable    | Type    | Default | Meaning                                                           |
| ----------- | ------- | ------- | ----------------------------------------------------------------- |
| `DEMO_MODE` | boolean | `false` | Enables the demo sandbox with sample data and a reset at `/demo`. |

> **Warning:** a demo instance is public and disposable. The reset wipes all data, and every
> visitor can sign in and change things. Never enable `DEMO_MODE` on an instance that holds real
> events or accounts. As a safety net, starting with `DEMO_MODE=true` refuses (and exits) when
> the database contains accounts other than the demo ones, instead of wiping them; delete the
> sandbox database to reseed a demo instance whose demo accounts were removed.

## Legal notice (Impressum)

The page `/impressum` shows the operator details required by § 5 DDG and § 18 (2) MStV. All
`LEGAL_*` variables are optional as a group: when none is set, the page says that the notice is
not configured. As soon as one is set, `LEGAL_PROVIDER_NAME`, `LEGAL_STREET`,
`LEGAL_POSTAL_CODE`, `LEGAL_CITY` and `LEGAL_EMAIL` are required, so a half-configured notice
cannot go live. The values are public: every visitor of the page can read them.

| Variable                      | Type   | Default       | Meaning                                                                                                                           |
| ----------------------------- | ------ | ------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `LEGAL_PROVIDER_NAME`         | string | not set       | Name of the operator, for a club or company with its legal form (for example `Radsportverein Musterstadt e.V.`).                  |
| `LEGAL_REPRESENTED_BY`        | string | not set       | Person(s) authorized to represent the operator (for example `Vorstand: Max Mustermann`).                                          |
| `LEGAL_STREET`                | string | not set       | Street and house number of the operator.                                                                                          |
| `LEGAL_POSTAL_CODE`           | string | not set       | Postal code.                                                                                                                      |
| `LEGAL_CITY`                  | string | not set       | City.                                                                                                                             |
| `LEGAL_COUNTRY`               | string | `Deutschland` | Country.                                                                                                                          |
| `LEGAL_EMAIL`                 | email  | not set       | Email address for quick electronic contact.                                                                                       |
| `LEGAL_PHONE`                 | string | not set       | Phone number for immediate contact.                                                                                               |
| `LEGAL_REGISTER_COURT`        | string | not set       | Register court, when the operator is entered in a register (for example `Amtsgericht Musterstadt`).                               |
| `LEGAL_REGISTER_NUMBER`       | string | not set       | Register number (for example `VR 1234`).                                                                                          |
| `LEGAL_VAT_ID`                | string | not set       | VAT identification number according to § 27 a UStG.                                                                               |
| `LEGAL_RESPONSIBLE_PERSON`    | string | not set       | Person responsible for journalistic-editorial content according to § 18 (2) MStV. Without it the provider name is shown.          |
| `LEGAL_SUPERVISORY_AUTHORITY` | string | not set       | Supervisory authority, when the operator's activity is subject to one.                                                            |
| `LEGAL_DISPUTE_STATEMENT`     | string | not set       | Statement about consumer dispute resolution (VSBG), for example whether the operator is willing to take part in such a procedure. |

Example:

```sh
LEGAL_PROVIDER_NAME="Radsportverein Musterstadt e.V."
LEGAL_REPRESENTED_BY="Vorstand: Max Mustermann"
LEGAL_STREET="Musterstraße 1"
LEGAL_POSTAL_CODE=12345
LEGAL_CITY=Musterstadt
LEGAL_EMAIL=info@example.org
LEGAL_REGISTER_COURT=Amtsgericht Musterstadt
LEGAL_REGISTER_NUMBER="VR 1234"
LEGAL_RESPONSIBLE_PERSON="Max Mustermann"
```

## Example

```sh
PUBLIC_URL=https://timing.example.org
TRUST_PROXY=true
HOST=127.0.0.1
DATA_DIR=/var/lib/open-timing
SMTP_HOST=smtp.example.org
SMTP_FROM="open-timing <noreply@example.org>"
SMTP_USER=noreply@example.org
SMTP_PASSWORD=change-me
```
