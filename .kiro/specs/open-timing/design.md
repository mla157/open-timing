# Design Document

## Overview

open-timing is a self-hosted web application for sports timekeeping, built first for individual bike time trials where participants start at fixed intervals and finish at a line. This document describes the architecture that satisfies the requirements in `requirements.md`: participant self-registration, event and age group administration, start/finish timekeeping with a mobile and offline-capable view, result publishing, certificate (Urkunde) generation, user management, and a single-container deployment model.

The design optimizes for three forces that recur across the requirements:

1. **Easy self-hosting** (Req 11, 14). A single container image, environment-variable configuration, an embedded file-based database by default, and automatic schema migration. These push toward one process that serves both the API and the frontend, with a storage layer that works without an external database.
2. **Accurate, reconcilable timing across devices** (Req 5, 6, 17, 18, 19). Multiple stations record times concurrently, sometimes offline, and the results must be comparable to a known uncertainty. This pushes toward a client-generated record identity, explicit clock-offset handling, and idempotent uploads.
3. **Correct, auditable results** (Req 7, 12, 19). Ranking, tie handling, and truncation must be deterministic and reproducible, and personal data must be deletable and anonymizable without corrupting results.

### Technology choices

| Concern | Choice | Rationale |
|---|---|---|
| Runtime | Node.js (LTS), TypeScript | One language across API and frontend; strong PDF, CSV, and PBT ecosystem. |
| API framework | Fastify | Low overhead, first-class JSON schema validation that doubles as the OpenAPI source (Req 12.2, 14.4). |
| Frontend | React + Vite, built as a PWA | Mature offline tooling (service worker, IndexedDB), i18n libraries, accessible component patterns (Req 6, 13). |
| ORM / storage | Drizzle ORM | Single schema definition that targets both embedded SQLite and external PostgreSQL, with a migration runner ([Drizzle SQLite/PostgreSQL support](https://orm.drizzle.team/docs/get-started/sqlite-new)). |
| Default database | SQLite in WAL mode | File-based, no external service (Req 11.5); WAL allows concurrent reads during a write, which suits many timekeepers reading while one writes ([WAL concurrency](https://oneuptime.com/blog/post/2026-03-02-how-to-set-up-sqlite-with-wal-mode-on-ubuntu/view)). |
| Optional database | PostgreSQL | Same Drizzle schema; selected by connection string for larger instances. |
| Real-time updates | Server-Sent Events (SSE) | One-way server-to-client fan-out fits the "show new records to other timekeepers" need (Req 5.9) and survives proxies better than raw WebSockets. |
| Password hashing | Argon2id | OWASP-recommended; minimum 19 MiB memory, 2 iterations, parallelism 1 ([OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)). |
| PDF generation | Server-side HTML-to-PDF (headless rendering) | Lets certificate and result templates reuse the same styling and i18n as the web UI (Req 9). |
| Property-based testing | fast-check | De-facto PBT library for TypeScript; integrates with the unit test runner. |

*Content was rephrased for compliance with licensing restrictions.*

## Architecture

### Container and process model

The container runs one Node.js process that serves the Fastify API and the static PWA assets from the same origin, so the frontend and API share a host and no CORS configuration is needed (Req 11.1). TLS is terminated by an external reverse proxy, which the deployment docs describe (Req 12.1).

```mermaid
flowchart TB
  subgraph Browser["Browser (PWA)"]
    UI[React UI]
    SW[Service Worker + IndexedDB queue]
  end
  subgraph Proxy["Reverse proxy (operator-provided TLS)"]
  end
  subgraph Container["open-timing container (non-root)"]
    API[Fastify API]
    Static[Static asset server]
    Jobs[PDF / email / recalculation workers]
    Mig[Migration runner on startup]
  end
  Store[(SQLite file OR PostgreSQL)]
  SMTP[(SMTP server, optional)]

  UI -->|HTTPS| Proxy --> API
  UI --> Static
  SW -. offline queue .-> API
  API --> Store
  Mig --> Store
  Jobs --> Store
  Jobs --> SMTP
  API -. SSE .-> UI
```

### Layering

The backend separates a **pure domain core** from the **I/O shell**, because the requirements concentrate the testable correctness in pure computations (ranking, truncation, age-group matching, CSV/JSON round-trips) while the risky parts (DB, email, clock) are side effects.

- **Domain core** (pure functions, no I/O): age-group assignment, start-list assignment, elapsed-time computation, truncation, ranking with ties, CSV parse/print, event JSON import/export, offset application, duplicate detection. This layer is the primary target for property-based tests.
- **Application services**: orchestrate domain functions with repositories, transactions, authorization, and events (SSE, email, recalculation).
- **Adapters**: Drizzle repositories, SMTP sender, PDF renderer, clock, rate limiter, session store.

Isolating the domain core lets the same ranking and truncation logic run identically whether triggered by an online record, an offline sync, or a resolution change (Req 7.1, 19.4, 19.7).

### Request authorization

Every backend function requires authentication except the public surfaces: the self-registration form, published results pages, and certificate generation (the latter two gated by an optional access password). Authorization is role-based (Administrator, Organizer, Timekeeper) with per-event grants for timekeepers (Req 10.8). A single authorization middleware resolves the session, loads the user's roles and event grants, and rejects unpermitted calls with HTTP 403 (Req 10.11).

### Real-time propagation

When a time record is committed, the owning event's SSE channel emits a compact event (record identifier, type, start number, timestamp). Connected timekeeping views apply it to their local view, giving the "visible to other timekeepers within 2 seconds" behavior (Req 5.9) without each client polling.

## Components and Interfaces

### Backend modules

| Module | Responsibility | Key requirements |
|---|---|---|
| `auth` | Sessions, login lockout, password reset, first-run admin setup, role checks | 10 |
| `users` | User CRUD, roles, event grants, deactivation | 10 |
| `events` | Event CRUD, registration open/close, time resolution, config (max records per number, sync threshold, transponder interval) | 2, 16, 18, 19 |
| `ageGroups` | Age-group CRUD, templates, overlap warnings, age-basis config | 3 |
| `registrations` | Registration CRUD, self-registration, duplicate detection, CSV import/export, transponder codes | 1, 4, 15, 17 |
| `startList` | Start-number and start-time assignment, regeneration, print view | 2.6, 4.4, 4.8, 4.9 |
| `timekeeping` | Time-record ingestion (online/offline/transponder), idempotency, audit, assignment, DNS/DNF/DSQ | 5, 6, 16, 17, 18 |
| `results` | Recalculation, ranking, ties, truncation, publish/unpublish, exports | 7, 19 |
| `access` | Results-page access-password check and rate limiting | 8 |
| `certificates` | Single and combined PDF generation from templates | 9 |
| `clockSync` | Offset measurement endpoint, threshold evaluation | 18 |
| `privacy` | Registration deletion, event anonymization, privacy notice/consent | 12 |
| `platform` | Health check, config loading/validation, migrations, backup docs, OpenAPI document | 11, 14 |

### Key API endpoints (illustrative)

- `POST /api/events/{eventId}/registrations` — self-registration; validated by the shared registration schema (Req 1, 4.2, 12.2).
- `POST /api/events/{eventId}/start-list:generate` and `:regenerate` — start-list assignment (Req 4.4, 4.8).
- `POST /api/events/{eventId}/time-records` — accepts a batch; each item carries a `recordIdentifier` for idempotency (Req 18.11-18.13).
- `GET /api/events/{eventId}/stream` — SSE channel for live records (Req 5.9).
- `POST /api/events/{eventId}/clock-offset` — returns server receive/send timestamps for offset and uncertainty computation (Req 18.4).
- `GET /api/public/events/{eventId}/results` — results page data; requires access password when set (Req 7.6, 8.1).
- `POST /api/public/events/{eventId}/certificates/{registrationId}` — certificate PDF (Req 9.2).
- `GET /health` — reports API and database reachability (Req 11.6).

The Fastify route schemas are the single source of the OpenAPI document served at `/api/openapi.json` (Req 14.4).

### Frontend views

- **Self-registration form**: public, i18n, WCAG 2.1 AA, privacy notice and explicit consent (Req 1, 12.3, 13.4).
- **Organizer backend**: event, age-group, and registration management; searchable/sortable registration table; CSV import/export; start-list print view (Req 2, 3, 4).
- **Timekeeping view**: the most input-dense view. Holds the start-number input, record-type switch, live record list, clock-sync indicator, outdoor-mode toggle, and offline indicator. Keyboard-first, with the recording key and transponder mode (Req 5, 6, 16, 17, 18, 20).
- **Results page**: public, filterable by age group, abbreviated-name option, certificate actions (Req 7, 8, 9).

### Offline and sync (timekeeping view)

```mermaid
sequenceDiagram
  participant TK as Timekeeper
  participant SW as Service Worker / IndexedDB
  participant API as Backend API
  TK->>SW: tap/Enter/key records time
  SW->>SW: create record (recordIdentifier, device tap time, last clock offset)
  alt online
    SW->>API: POST time-records [record]
    API-->>SW: stored (idempotent by recordIdentifier)
  else offline
    SW->>SW: enqueue; show offline indicator
    Note over SW: on reconnect, flush queue in recording order
    SW->>API: POST time-records [queued...]
    API-->>SW: stored (duplicates ignored)
  end
  API-->>TK: SSE record event to all stations
```

Each record gets a client-generated `recordIdentifier` at the moment of recording (Req 18.11). Uploads are idempotent on that identifier (Req 18.12-18.13), so replays after a flaky reconnect do not create duplicates.

## Data Models

Representative entities (fields abbreviated). All time fields are integers in milliseconds: absolute timestamps (`serverReceivedAt`, `effectiveTimeMs`, `deviceTapMs`, scheduled `startTime`) as milliseconds since the Unix epoch, and durations and offsets (`elapsedMsFull`, `elapsedTruncatedMs`, `appliedOffsetMs`, `offsetUncertaintyMs`, `startInterval`, `transponderIntervalMs`, `syncThresholdMs`) as millisecond counts. Integers avoid timezone, floating-point, and precision ambiguity. Time_Records are always stored at the full 1 ms resolution, independent of the event's Time_Resolution (Req 5.1, 5.2, 19.3). Display formatting is applied per locale and per event resolution (Req 13.5, 19).

```mermaid
erDiagram
  USER ||--o{ EVENT_GRANT : has
  EVENT ||--o{ AGE_GROUP : defines
  EVENT ||--o{ REGISTRATION : contains
  EVENT ||--o{ TIME_RECORD : contains
  AGE_GROUP ||--o{ REGISTRATION : classifies
  REGISTRATION ||--o{ TIME_RECORD : linked
  REGISTRATION ||--o| RESULT : has
  EVENT ||--o{ STATION : used_by
```

- **User**: id, email, displayName, passwordHash (Argon2id), roles[], active, failedLoginCount, lockedUntil.
- **EventGrant**: userId, eventId (timekeeper per-event access, Req 10.8).
- **Event**: id, ownerId, name, date, location, registrationDeadline, participantLimit?, registrationOpen, type (`individual_time_trial`), startInterval?, ageBasis (`event_date` | `event_year`), timeResolution (`seconds` | `tenths` | `hundredths` | `milliseconds`, default `milliseconds`), maxRecordsPerNumber?, syncThresholdMs (default 100), transponderIntervalMs?, accessPasswordHash?, certificatesEnabled, certificateTemplate?, resultsPublished, emailConfirmationEnabled, privacyNotice.
- **AgeGroup**: id, eventId, name, genderFilter (`male` | `female` | `any`), minValue, maxValue (ages or birth years per ageBasis).
- **Registration**: id, eventId, firstName, lastName, birthDate, gender, contact, consentAt, ageGroupId?, assignmentStatus (`assigned` | `unassigned`), startNumber?, startTime?, transponderCode?, participationStatus (`ok` | `DNS` | `DNF` | `DSQ`), anonymized.
- **TimeRecord**: id, eventId, registrationId?, recordIdentifier (unique per event), type (`start` | `finish`), stationId?, serverReceivedAt, effectiveTimeMs, source (`online` | `offline` | `transponder`), deviceTapMs?, appliedOffsetMs?, offsetUncertaintyMs?, uncorrected (true when no Clock_Offset measurement had succeeded at recording time and an offset of 0 was applied, Req 18.14), transponderCode?, flaggedForReview, deleted, auditTrail[]. `serverReceivedAt` is audit-only and never used for results. `effectiveTimeMs = deviceTapMs + appliedOffsetMs`.
- **Result** (derived, cached): registrationId, elapsedMsFull, elapsedTruncatedMs, overallRank?, ageGroupRank?, status.
- **Station**: id, eventId, name.
- **AuditEntry**: entity, entityId, previousValue, userId, changedAt (Req 5.5, 12.7).

### Time resolution, truncation, ranking, and display

Each `timeResolution` value maps to a step size `r` in milliseconds:

| `timeResolution` | Step `r` (ms) | Fractional digits shown | Example display |
|---|---|---|---|
| `seconds` | 1000 | 0 | `12:34` |
| `tenths` | 100 | 1 | `12:34.5` |
| `hundredths` | 10 | 2 | `12:34.56` |
| `milliseconds` (default) | 1 | 3 | `12:34.567` |

An event created without a selected resolution gets `milliseconds` (Req 19.1, 19.2).

The domain core exposes these pure functions:

- `resolutionStepMs(resolution) -> r`: the mapping above.
- `elapsedMs(startMs, finishMs) -> t`: `finishMs - startMs` at full 1 ms resolution (Req 5.6, 19.4).
- `truncateMs(t, r) -> t - (t mod r)` for `t >= 0`: truncation toward zero to the step. It satisfies `truncateMs(t, r) <= t` and `truncateMs(t, r) > t - r`. For `r = 1` it is the identity, so at the default resolution the ranked and displayed time equals the stored elapsed time (Req 19.4, 19.9).
- `rank(results) -> ranks`: standard competition ranking (1, 1, 3) by ascending `elapsedTruncatedMs`, computed overall and per age group. Ties are decided on the truncated value, so two times that differ only below the step (for example 12.341 s and 12.349 s at `hundredths`) are tied, while at `milliseconds` only identical stored elapsed times tie (Req 7.2, 7.3, 7.10, 19.5, 19.6).
- `formatElapsed(truncatedMs, resolution, locale) -> string`: renders hours/minutes/seconds plus exactly the number of fractional digits for the resolution, using the locale's decimal separator (for example `12:34,567` in German). It never rounds, because its input is already truncated (Req 13.5, 19.8).

`elapsedMsFull` is the source of truth. `elapsedTruncatedMs` and ranks are derived and recomputed whenever Time_Records or the resolution change (Req 7.1, 19.7). The Results_Page, result exports, and Certificates all call `formatElapsed` on `elapsedTruncatedMs`, so every output shows the same value (Req 19.8). The user documentation describes the truncation rule (Req 19.10).

### Effective time and clock-offset correction

A single field `effectiveTimeMs` defines the competition time of every device-recorded Time_Record and is the only time used for ranking and display (Req 5.1, 5.2, 5.11). It is computed uniformly for all sources (online, offline, keyboard, transponder):

- `effectiveTimeMs = deviceTapMs + appliedOffsetMs`, where `deviceTapMs` is the device timestamp captured at the moment of the tap, key press, or transponder read, and `appliedOffsetMs` is the most recently measured Clock_Offset (Req 5.1, 5.2, 6.6, 18.5).
- The Web_Frontend sends `deviceTapMs`, `appliedOffsetMs`, and `offsetUncertaintyMs` with the record; the Backend_API stores all three raw values next to `effectiveTimeMs` (Req 18.6). Network latency of the upload therefore never affects the recorded time, whether the record is uploaded immediately or after an offline period.
- `serverReceivedAt` is stored for every record as **audit data only** (Req 5.10). No ranking, elapsed-time, display, export, or certificate code reads it (Req 5.11).
- **No successful offset measurement yet** (Req 18.14): the Web_Frontend applies `appliedOffsetMs = 0` and marks the record `uncorrected = true`. Such records are still recorded and used for results, and the Organizer can identify them in the record list. For all other records `uncorrected = false`.

The result is one definition of record time across all paths, accurate to the stored `offsetUncertaintyMs`, which is the purpose of the clock synchronization in Req 18.

### Database portability

A single Drizzle schema targets SQLite and PostgreSQL. Integer-millisecond timestamps and text enums keep types portable. On startup the migration runner applies pending migrations and keeps existing data (Req 11.7). SQLite runs in WAL mode with a busy timeout to reduce "database is locked" contention from concurrent timekeepers ([lock contention](https://openillumi.com/en/en-fix-sqlite-database-locked-error/)). Writes that must be atomic (start-list generation, time-record batch, anonymization) run in a transaction.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

These properties target the pure domain core. Each is implemented by a single property-based test (fast-check) running at least 100 iterations, tagged **Feature: open-timing, Property {n}: {text}**.

### Property 1: Age-group assignment matches participant data

*For any* participant data and *any* set of age groups, the assigned age group is one whose gender filter and age/birth-year range contain the participant; if no age group matches, the registration is created with status "unassigned".

**Validates: Requirements 1.4, 1.5, 3.7**

### Property 2: Duplicate registrations are rejected

*For any* event and *any* registration already present, submitting a registration with the same first name, last name, and birth date is rejected, while a registration differing in any of those fields is accepted.

**Validates: Requirements 1.7**

### Property 3: Age-group range validation

*For any* minimum and maximum pair, the age group is rejected when the minimum exceeds the maximum and accepted otherwise.

**Validates: Requirements 3.2**

### Property 4: Age-group overlap detection

*For any* set of age groups sharing a gender filter, the system raises an overlap warning if and only if two of their inclusive ranges overlap.

**Validates: Requirements 3.3**

### Property 5: Age computation follows the configured basis

*For any* birth date and event, the computed age equals the age derived from the event date or the event year according to the event's configured age basis.

**Validates: Requirements 3.6, 3.7**

### Property 6: Start-list assignment is unique and interval-spaced

*For any* registration set and start interval, start-list generation assigns a unique start number to every registration and assigns start times that increase by the interval in the selected order.

**Validates: Requirements 2.6, 4.4**

### Property 7: Regeneration preserves existing assignments

*For any* start list in which some registrations already have a start number and start time, regeneration leaves every previously assigned number and time unchanged and assigns a unique number and time only to the previously unassigned registrations.

**Validates: Requirements 4.8, 4.9**

### Property 8: Elapsed time is finish minus start

*For any* registration with a start record and a finish record, the full-resolution elapsed time equals the finish time minus the start time.

**Validates: Requirements 5.6**

### Property 9: Incomplete classification

*For any* registration, its result is marked "incomplete" if and only if it has a finish record but no start record.

**Validates: Requirements 5.7**

### Property 10: Non-finishing statuses are excluded from ranking

*For any* result set, every registration with status DNS, DNF, or DSQ receives no rank while its status is retained in the results.

**Validates: Requirements 5.8**

### Property 11: Truncation toward zero to the event resolution

*For any* non-negative integer elapsed time t in milliseconds and *any* resolution step r in {1000, 100, 10, 1}, the truncated elapsed time is a multiple of r, is less than or equal to t, and is strictly greater than t minus r; for r equal to 1 millisecond the truncated elapsed time equals t.

**Validates: Requirements 19.3, 19.4, 19.9**

### Property 12: Standard competition ranking over truncated times

*For any* set of full-resolution elapsed times and *any* resolution, ranks are assigned in ascending order of truncated elapsed time, registrations with equal truncated times receive the same rank, and the registration following a tied group of size k receives a rank increased by k (for example 1, 1, 3), both overall and within each age group. At the millisecond resolution, two registrations tie exactly when their full-resolution elapsed times are equal.

**Validates: Requirements 7.2, 7.3, 7.10, 19.5, 19.6**

### Property 13: Changing resolution equals a fresh calculation

*For any* set of full-resolution time records, recalculating results after changing the event resolution produces the same results and rankings as computing them fresh at the new resolution from the stored full-resolution records.

**Validates: Requirements 19.3, 19.7**

### Property 14: Registration CSV round-trip

*For any* valid registration set, parsing the output of the registration CSV printer and then printing it again produces an equivalent registration set, including the transponder-code column.

**Validates: Requirements 15.2, 15.4, 17.16**

### Property 15: Invalid CSV is rejected

*For any* CSV input with an unknown column header or an invalid encoding, the parser rejects the file with a descriptive error rather than producing registrations.

**Validates: Requirements 15.3**

### Property 16: Event JSON round-trip

*For any* valid event, importing the JSON export of the event and exporting it again produces an equivalent JSON document.

**Validates: Requirements 15.5, 15.6**

### Property 17: Records exceeding the maximum are stored and flagged

*For any* event with a configured maximum records per number, recording a time record that exceeds the maximum for a start number stores the record and flags it for review, while records within the maximum are stored without the flag.

**Validates: Requirements 16.6**

### Property 18: Recording links or leaves unassigned by input state

*For any* start-number-input state and *any* recording trigger (Enter or the recording key), the created record is linked to the entered start number and the input is cleared when the input holds a number, and the record is created unassigned when the input is empty.

**Validates: Requirements 17.2, 17.3, 17.5, 17.6**

### Property 19: Transponder linkage with unassigned fallback

*For any* incoming transponder code, the time record is linked to the registration of the event holding that code; if no registration holds it, the record is stored unassigned with the transponder code retained.

**Validates: Requirements 17.12, 17.13**

### Property 20: Transponder de-duplication within the interval

*For any* stream of transponder reads with a configured read interval, a repeated read of the same code for the same record type within the interval is discarded and the first record is kept.

**Validates: Requirements 17.14**

### Property 21: Effective time equals device tap time plus applied offset

*For any* device tap time, *any* measured clock offset and uncertainty, and *any* record source (online, offline, keyboard, transponder), the stored effective time equals the device tap time plus the applied offset at 1 ms resolution, and the raw device timestamp, applied offset, and offset uncertainty are retained unchanged.

**Validates: Requirements 5.1, 5.2, 6.6, 18.5, 18.6**

### Property 30: Results do not depend on server receive time

*For any* set of time records and *any* two assignments of server receive times to those records, the computed elapsed times, ranks, and statuses are identical.

**Validates: Requirements 5.10, 5.11**

### Property 31: Uncorrected flag reflects missing synchronization

*For any* record created on a device, if no clock offset measurement has succeeded the applied offset is 0 ms and the record is flagged "uncorrected"; if a measurement has succeeded the most recent offset is applied and the record is not flagged.

**Validates: Requirements 18.14**

### Property 22: Upload is idempotent by record identifier

*For any* set of time records, uploading the set twice results in the same stored records as uploading it once, including when a batch contains repeated record identifiers.

**Validates: Requirements 18.11, 18.12, 18.13**

### Property 23: Offline records upload in recording order

*For any* sequence of records created while offline, reconnecting uploads them to the backend in the order they were recorded.

**Validates: Requirements 6.4, 6.5**

### Property 24: Login and access lockout after repeated failures

*For any* timeline of failed authentication attempts from one account or client address, attempts are blocked for 10 minutes once more than 5 failures fall within a 10-minute window, and are permitted otherwise.

**Validates: Requirements 8.4, 10.5**

### Property 25: Role authorization matrix

*For any* role and backend action, the API permits the action when the role grants it and rejects it with HTTP 403 otherwise, including per-event timekeeper grants.

**Validates: Requirements 10.8, 10.11**

### Property 26: Anonymization keeps results and linkage

*For any* event, anonymizing it clears participant names and contact data while keeping each result's elapsed time, overall rank, age-group rank, and status unchanged, and keeps every result linked to the anonymized identifier of its participant.

**Validates: Requirements 12.5, 12.8, 12.9**

### Property 27: Deleting a registration removes personal data

*For any* registration, deleting it removes the participant's personal data from the store.

**Validates: Requirements 12.4, 4.3**

### Property 28: Elapsed-time formatting matches the resolution

*For any* truncated elapsed time, resolution, and supported locale, the formatted string shows exactly 0, 1, 2, or 3 fractional digits for seconds, tenths, hundredths, or milliseconds respectively, and parsing the formatted string back yields the same truncated elapsed time in milliseconds.

**Validates: Requirements 13.5, 19.8**

### Property 29: Default resolution is milliseconds

*For any* valid event creation input without a selected Time_Resolution, the created event has the Time_Resolution milliseconds, and for any input with a selected Time_Resolution the stored value equals the selection.

**Validates: Requirements 19.1, 19.2**

## Error Handling

### Validation errors (client-correctable)

- Input is validated at the API boundary against the shared JSON schemas (Req 12.2). Failures return HTTP 400 with a machine-readable list naming each invalid field (Req 1.3). The self-registration form and the organizer registration editor use the same schema so client and server rules agree (Req 4.2).
- Age-group min/max and overlap issues return a validation error or a non-blocking warning respectively (Req 3.2, 3.3).
- Duplicate registrations and conflicting transponder-code assignments return 409 Conflict naming the conflicting registration (Req 1.7, 17.10).

### Authentication and authorization errors

- Invalid credentials and incorrect access passwords return generic messages that do not reveal account existence or the correct password (Req 10.4, 8.3).
- Exceeding attempt thresholds returns 429 with a retry-after hint; the lockout is enforced server-side regardless of the message (Req 8.4, 10.5).
- Unpermitted actions return 403 (Req 10.11).

### Timekeeping and sync errors

- Records that exceed the configured maximum are **not rejected**; they are stored and flagged for organizer review, so timing is never lost at the line (Req 16.6).
- Transponder reads matching no registration are stored as unassigned with the code retained, rather than dropped (Req 17.13).
- Duplicate uploads (same record identifier) succeed idempotently with a success response and no second record (Req 18.12).
- Offline capture never blocks on the network: failures enqueue locally and surface an offline indicator; the queue flushes in order on reconnect (Req 6.4, 6.5).
- Clock offset or uncertainty beyond the sync threshold, or no successful measurement yet, shows a non-blocking synchronization warning but still allows recording (Req 18.7-18.9).

### Email and background-job errors

- A confirmation-email failure never invalidates a registration; the registration stays valid and the failure is logged with the registration identifier and reason (Req 1.9, 1.10).
- PDF and recalculation jobs are retried with backoff; persistent failures are logged and surfaced in the organizer UI.

### Startup and infrastructure errors

- Missing or invalid required configuration stops startup with a message naming the affected setting (Req 11.3).
- Migrations run in a transaction; a failed migration aborts startup without partial schema changes, preserving existing data (Req 11.7).
- The health endpoint reports degraded status when the database is unreachable (Req 11.6).

## Testing Strategy

The feature mixes pure domain logic (highly suited to property-based testing) with infrastructure, UI, and configuration concerns (not suited to PBT). The strategy applies each technique where it adds value.

### Property-based tests (domain core)

- Implemented with **fast-check**, minimum **100 iterations** per property.
- One property-based test per correctness property (Properties 1-31), each tagged **Feature: open-timing, Property {n}: {text}**.
- Generators cover boundary-prone inputs: age-range endpoints, equal elapsed times (ties), whitespace-only names, empty start-number input, duplicate record identifiers within a batch, non-matching transponder codes, invalid CSV encodings and unknown headers, and resolution boundaries for truncation. Time generators produce integer milliseconds (including values not divisible by 10, such as 12 341 ms) and cover all four resolutions, including the 1 ms identity case and elapsed times that differ only below the step (ties at coarser resolutions, distinct at milliseconds).
- Parser/serializer round-trips (Properties 14, 16) are mandatory per the parser round-trip guidance, since CSV and JSON serializers are the most error-prone pure code here.
- Time-dependent properties (lockout, transponder de-duplication, idempotent upload) use an injected clock and in-memory repositories so 100+ iterations run fast and deterministically, isolating logic from real I/O.

### Unit and example tests

- Specific values and messages: default maximum of 1 record per type for time trials (Req 16.7), example displays per resolution and locale (for example `12:34.567` in English and `12:34,567` in German at milliseconds) (Req 13.5, 19.8), generic error wording (Req 8.3, 10.4), countdown display (Req 6.7), sync-warning display states (Req 18.7-18.10).
- Password storage: assert stored values are Argon2id hashes that verify against the plaintext and that no plaintext is persisted (Req 8.5, 10.6, 12 password rules). Argon2id is configured to OWASP minimums (19 MiB, 2 iterations, parallelism 1) ([OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)).

### Integration tests

- Multi-station concurrency: concurrent time-record batches for one event, asserting all are stored with station identifiers and no duplicates under replay (Req 18.1-18.3, 18.12).
- Real-time propagation: a record committed on one connection appears on another station's SSE stream within 2 seconds (Req 5.9).
- Database portability: the full domain and repository suite runs against both SQLite (WAL) and PostgreSQL to catch dialect differences.
- Migration: start a new image against a database populated by the previous schema and assert data is preserved (Req 11.7).
- Access-password gating and session-scoped access (Req 8.1, 8.2).

### Smoke and infrastructure tests

- Container starts with `docker run` / `docker compose up` using defaults (embedded SQLite), the health endpoint reports healthy, and first-run admin setup is reachable (Req 11.1, 11.5, 11.6, 10.10).
- Missing required configuration aborts startup with a naming message (Req 11.3).
- Multi-arch images build for linux/amd64 and linux/arm64 in CI (Req 11.8); the process runs as non-root (Req 11.11).
- OpenAPI document is generated and validates (Req 14.4).

### UI, accessibility, and visual tests

- Accessibility: automated axe checks plus keyboard-only traversal for the self-registration form, results page, and the full timekeeping view, targeting WCAG 2.1 AA (Req 13.4, 17.8).
- Responsive layout: no horizontal scroll at 360 px for the timekeeping view, results page, and outdoor mode; touch targets at least 44x44 px (Req 6.1, 6.2, 7.8, 20.4).
- Visual/snapshot tests: outdoor mode contrast and scaling (Req 20.2, 20.3) and certificate template rendering with logo/background and placeholder substitution (Req 9.4, 9.5).
- Performance checks: finish-tap feedback within 200 ms and start-number lookup within 200 ms per keystroke, asserted in component tests with a stubbed backend (Req 6.3, 16.1).

### Why PBT is scoped to the domain core

Infrastructure wiring (Docker, health, migrations, multi-arch), UI rendering and layout (outdoor mode, responsive breakpoints, certificate templates), one-time configuration (first-run setup, required-config validation), and external behavior (SMTP delivery, SSE transport) do not vary meaningfully with generated input and are better served by smoke, integration, snapshot, and accessibility tests. Property-based testing is reserved for the pure functions where "for all inputs X, property P(X) holds" is both meaningful and cheap to run hundreds of times.
