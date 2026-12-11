# Extensions and integrations

open-timing has no plugin loader: the server never loads code from a club or an event. Every
extension is an external program or page that talks to the instance through stable interfaces -
the HTTP API, the import/export formats, the live stream and the public pages. That keeps an
instance auditable and makes an integration usable from any language and from a laptop next to
the finish line.

This page lists the interfaces an integration can rely on and how they fit together.

## 1. Authentication

Every protected endpoint uses the same session as the web app:

- `POST /api/auth/login` with `{ "email": ..., "password": ... }` sets the session cookie
  `open_timing_session` (HttpOnly, SameSite=Strict).
- Alternatively send the session token as `Authorization: Bearer <token>`. The cookie value and
  the bearer token are the same secret.
- Roles: `administrator`, `organizer`, `timekeeper`. A timekeeper additionally needs a grant for
  the event (`event_grants`), which an administrator or the event owner hands out in the app.
- `GET /api/auth/me` says who the session belongs to.
- Mutating requests from a browser must come from the instance's own origin: a request whose
  `Origin` header is a foreign origin is answered 403 (`invalid_origin`). Non-browser clients
  send no `Origin` and are unaffected.

Never store a club's administrator password in a script. Create a dedicated account with the
smallest role that works (a timekeeper with a grant for one event, for example).

## 2. The HTTP API

The API is documented by the running server itself:

```sh
curl -s http://localhost:3000/api/openapi.json > openapi.json
```

Every endpoint carries a tag, a summary and its request/response schemas. The document is
generated from the routes that are actually registered, so it always matches the build.

- Paths under `/api` are stable within a major version. A breaking change only happens in a
  major release and is listed in `CHANGELOG.md`.
- Errors are JSON: `{ "error": "code", "message": "...", "fields": { ... } }`. The `error` code is
  the part to branch on; the message is for humans and may change.
- Timestamps are epoch milliseconds; event dates are `YYYY-MM-DD` and have no time zone; elapsed
  times are truncated at the event's resolution (see
  [results-and-truncation.md](results-and-truncation.md)).

## 3. Feeding time records (timer hardware, RFID readers)

`POST /api/events/:eventId/time-records` takes a batch of records:

```json
{
  "records": [
    {
      "recordIdentifier": "finish-2026-06-14T10:31:12.345",
      "type": "finish",
      "source": "online",
      "deviceTapMs": 1781512272345,
      "appliedOffsetMs": 0,
      "startNumber": 42
    }
  ]
}
```

- `recordIdentifier` is chosen by the client and unique per event: a resent batch is not stored
  twice (idempotent), so a flaky connection can simply retry.
- `deviceTapMs` is the tap on the device clock; `appliedOffsetMs` is the correction measured with
  `POST /api/events/:eventId/clock-offset` (or the device's own sync). Without a correction the
  record is stored as uncorrected.
- `startNumber` or `transponderCode` assigns the record; without it the record is stored
  unassigned for the triage in the app.
- The answer reports `stored`, `duplicates` and `discarded` per record.

A ready-made listener for timer boxes and RFID readers is described in
[timer-listener.md](timer-listener.md).

## 4. Live data (Server-Sent Events)

`GET /api/events/:eventId/stream` is a `text/event-stream` with the events
`record.created`, `record.updated`, `record.deleted` and `results.updated`, plus heartbeat
comments. `EventSource` sends the session cookie by itself; a non-browser client reconnects with
`Last-Event-ID` semantics in mind - messages are not replayed, so reload the state after a
reconnect.

```js
const source = new EventSource('/api/events/e1/stream');
source.addEventListener('results.updated', () => refreshResults());
```

## 5. Import and export

| What                  | Where                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------ |
| Registrations as CSV  | `GET /api/events/:eventId/registrations/export`, import with `POST …/registrations/import` |
| A whole event as JSON | `GET /api/events/:eventId/export`, import with `POST /api/events/import`                   |
| Results as CSV or PDF | `GET /api/events/:eventId/results.csv` and `…/results.pdf` (organizer)                     |
| Certificates as PDF   | `POST /api/public/events/:eventId/certificates/:registrationId`                            |
| Backups               | The `DATA_DIR/backups` files, see [backup-restore.md](backup-restore.md)                   |

The event JSON file is the format the app's own import dialog accepts: settings, age groups,
registrations and time records (the results access password is not exported). It is the simplest
way to copy an event between instances.

## 6. Public pages

These URLs need no login and are meant to be shared (they are shown with a copy button on the
event settings page):

- `/events/:eventId` - the event page with links to everything below
- `/events/:eventId/register` - self-registration
- `/events/:eventId/start-list` - start list
- `/events/:eventId/results` - results

The same data is available as JSON under `/api/public/events/:eventId…` (see the OpenAPI
document). An event can protect its results and start list with an access password; a client
enters it with `POST /api/public/events/:eventId/access` and keeps the cookie.

Participants' contact data and birth dates are never part of a public answer.

## 7. Deployment hooks

An integration can also live next to the app instead of inside it:

- All settings are environment variables - see [configuration.md](configuration.md).
- Put static pages or a club's own results page behind the same reverse proxy (see
  [reverse-proxy.md](reverse-proxy.md)); a path outside `/api` is served by the proxy.
- SMTP is the only outbound channel the app uses (password reset and registration
  confirmations).
- Reading the database directly (SQLite file or PostgreSQL) is possible for reports, but the
  schema is internal and changes with migrations. Prefer the API or an export.

## Example: a start-list printer

A script that logs in, downloads the start list of an event and prints it:

```sh
BASE=http://localhost:3000
EVENT=e1
curl -s -c cookies.txt -H 'content-type: application/json' \
  -d '{"email":"timekeeper@example.org","password":"…"}' \
  "$BASE/api/auth/login"
curl -s -b cookies.txt "$BASE/api/events/$EVENT/start-list" | jq -r \
  '.startList[] | "\(.startNumber)\t\(.lastName), \(.firstName)\t\(.startTime)"'
```

## What is intentionally not extensible

- No server-side plugins: no code from an event or club is ever loaded into the process.
- No custom themes or templates compiled at runtime; the UI is built from the repository.
- No direct access to another user's session; every integration authenticates as its own account.
