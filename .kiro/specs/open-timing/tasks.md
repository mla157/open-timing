# Implementation Plan: open-timing

## Overview

Implementation language: TypeScript (Node.js LTS), as chosen in the design. The plan builds a monorepo with a pure domain core first (time resolution, ranking, effective time, ingestion rules, age groups, start list, CSV/JSON), tests it with fast-check, then adds persistence, the Fastify API, the React PWA, and Docker packaging. Property tests use fast-check with at least 100 iterations and are tagged `Feature: open-timing, Property {n}: {text}`.

## Tasks

- [x] 1. Set up monorepo scaffolding
  - [x] 1.1 Create the workspace and tooling
    - Create npm workspaces with packages `packages/domain`, `packages/shared`, `apps/api`, `apps/web`
    - Configure TypeScript (strict), ESLint, Prettier, Vitest, and fast-check
    - Add root scripts for build, lint, and `vitest --run`
    - _Requirements: 14.3_
  - [x] 1.2 Define shared types and enums
    - In `packages/shared`, define types for Event, AgeGroup, Registration, TimeRecord, Result, Station, User, and enums (timeResolution, record type, participation status, source, roles)
    - Define shared JSON schemas for the registration form, used by both API and frontend
    - _Requirements: 2.1, 3.1, 4.2, 5.1, 19.1_

- [x] 2. Implement time resolution, ranking, and result calculation (domain core)
  - [x] 2.1 Implement time resolution functions
    - Implement `resolutionStepMs`, `elapsedMs`, `truncateMs`, and `formatElapsed` (locale-aware decimal separator, no rounding)
    - _Requirements: 5.6, 13.5, 19.3, 19.4, 19.8_
  - [x] 2.2 Write property test for truncation
    - **Property 11: Truncation toward zero to the event resolution**
    - **Validates: Requirements 19.3, 19.4, 19.9**
  - [x] 2.3 Write property test for elapsed-time formatting
    - **Property 28: Elapsed-time formatting matches the resolution**
    - **Validates: Requirements 13.5, 19.8**
  - [x] 2.4 Implement result calculation and ranking
    - Compute elapsed time from effective times, "incomplete" status, DNS/DNF/DSQ exclusion
    - Implement standard competition ranking over truncated times, overall and per age group
    - Ensure calculation never reads server receive time
    - _Requirements: 5.6, 5.7, 5.8, 5.11, 7.1, 7.2, 7.3, 7.10, 19.5, 19.6, 19.7_
  - [x] 2.5 Write property test for ranking
    - **Property 12: Standard competition ranking over truncated times**
    - **Validates: Requirements 7.2, 7.3, 7.10, 19.5, 19.6**
  - [x] 2.6 Write property test for elapsed time
    - **Property 8: Elapsed time is finish minus start**
    - **Validates: Requirements 5.6**
  - [x] 2.7 Write property test for incomplete classification
    - **Property 9: Incomplete classification**
    - **Validates: Requirements 5.7**
  - [x] 2.8 Write property test for non-finishing statuses
    - **Property 10: Non-finishing statuses are excluded from ranking**
    - **Validates: Requirements 5.8**
  - [x] 2.9 Write property test for resolution change
    - **Property 13: Changing resolution equals a fresh calculation**
    - **Validates: Requirements 19.3, 19.7**
  - [x] 2.10 Write property test for independence from server receive time
    - **Property 30: Results do not depend on server receive time**
    - **Validates: Requirements 5.10, 5.11**

- [x] 3. Implement effective time and time-record ingestion rules (domain core)
  - [x] 3.1 Implement effective time and clock offset functions
    - Compute `effectiveTimeMs = deviceTapMs + appliedOffsetMs`, clock offset and uncertainty from a round trip, sync-warning evaluation against the threshold, and the "uncorrected" rule (offset 0 when no measurement)
    - _Requirements: 5.1, 5.2, 6.6, 18.4, 18.5, 18.6, 18.7, 18.8, 18.9, 18.10, 18.14_
  - [x] 3.2 Write property test for effective time
    - **Property 21: Effective time equals device tap time plus applied offset**
    - **Validates: Requirements 5.1, 5.2, 6.6, 18.5, 18.6**
  - [x] 3.3 Write property test for the uncorrected flag
    - **Property 31: Uncorrected flag reflects missing synchronization**
    - **Validates: Requirements 18.14**
  - [x] 3.4 Implement ingestion rules
    - Idempotent batch ingestion by `recordIdentifier`, max-records-per-number flagging (default 1 for time trials), transponder linking with unassigned fallback, and transponder read-interval de-duplication
    - _Requirements: 16.5, 16.6, 16.7, 17.12, 17.13, 17.14, 18.11, 18.12, 18.13_
  - [x] 3.5 Write property test for idempotent upload
    - **Property 22: Upload is idempotent by record identifier**
    - **Validates: Requirements 18.11, 18.12, 18.13**
  - [x] 3.6 Write property test for maximum records flagging
    - **Property 17: Records exceeding the maximum are stored and flagged**
    - **Validates: Requirements 16.6**
  - [x] 3.7 Write property test for transponder linkage
    - **Property 19: Transponder linkage with unassigned fallback**
    - **Validates: Requirements 17.12, 17.13**
  - [x] 3.8 Write property test for transponder de-duplication
    - **Property 20: Transponder de-duplication within the interval**
    - **Validates: Requirements 17.14**

- [x] 4. Implement registration, age group, and start list logic (domain core)
  - [x] 4.1 Implement age computation and age group logic
    - Age from event date or event year, age group assignment (including "unassigned"), min/max validation, overlap detection
    - _Requirements: 1.4, 1.5, 3.2, 3.3, 3.6, 3.7_
  - [x] 4.2 Write property test for age group assignment
    - **Property 1: Age-group assignment matches participant data**
    - **Validates: Requirements 1.4, 1.5, 3.7**
  - [x] 4.3 Write property test for range validation
    - **Property 3: Age-group range validation**
    - **Validates: Requirements 3.2**
  - [x] 4.4 Write property test for overlap detection
    - **Property 4: Age-group overlap detection**
    - **Validates: Requirements 3.3**
  - [x] 4.5 Write property test for age basis
    - **Property 5: Age computation follows the configured basis**
    - **Validates: Requirements 3.6, 3.7**
  - [x] 4.6 Implement duplicate detection and event defaults
    - Duplicate check on first name, last name, birth date; default time resolution `milliseconds` on event creation; transponder code uniqueness check
    - _Requirements: 1.7, 17.10, 19.1, 19.2_
  - [x] 4.7 Write property test for duplicate rejection
    - **Property 2: Duplicate registrations are rejected**
    - **Validates: Requirements 1.7**
  - [x] 4.8 Write property test for default resolution
    - **Property 29: Default resolution is milliseconds**
    - **Validates: Requirements 19.1, 19.2**
  - [x] 4.9 Implement start list generation and regeneration
    - Unique start numbers and interval-spaced start times in random, registration-time, or manual order; regeneration assigns only unassigned registrations
    - _Requirements: 2.6, 4.4, 4.8, 4.9_
  - [x] 4.10 Write property test for start list assignment
    - **Property 6: Start-list assignment is unique and interval-spaced**
    - **Validates: Requirements 2.6, 4.4**
  - [x] 4.11 Write property test for regeneration
    - **Property 7: Regeneration preserves existing assignments**
    - **Validates: Requirements 4.8, 4.9**

- [x] 5. Implement CSV and JSON serialization (domain core)
  - [x] 5.1 Implement Registration CSV parser and printer
    - Documented column specification including transponder code; reject invalid encoding and unknown headers; per-row error report
    - _Requirements: 4.5, 4.6, 15.1, 15.2, 15.3, 17.16_
  - [x] 5.2 Write property test for CSV round-trip
    - **Property 14: Registration CSV round-trip**
    - **Validates: Requirements 15.2, 15.4, 17.16**
  - [x] 5.3 Write property test for invalid CSV rejection
    - **Property 15: Invalid CSV is rejected**
    - **Validates: Requirements 15.3**
  - [x] 5.4 Implement Event JSON export and import
    - Include settings, age groups, registrations, and time records
    - _Requirements: 15.5, 15.6_
  - [x] 5.5 Write property test for Event JSON round-trip
    - **Property 16: Event JSON round-trip**
    - **Validates: Requirements 15.5, 15.6**

- [x] 6. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 7. Implement security and privacy domain logic
  - [x] 7.1 Implement attempt limiter and authorization matrix
    - Sliding-window lockout (more than 5 failures in 10 minutes blocks for 10 minutes) with injected clock; role/action matrix with per-event timekeeper grants
    - _Requirements: 8.4, 10.5, 10.8, 10.11_
  - [x] 7.2 Write property test for lockout
    - **Property 24: Login and access lockout after repeated failures**
    - **Validates: Requirements 8.4, 10.5**
  - [x] 7.3 Write property test for authorization
    - **Property 25: Role authorization matrix**
    - **Validates: Requirements 10.8, 10.11**
  - [x] 7.4 Implement anonymization and registration deletion logic
    - Anonymize names and contact data while keeping results and the link to the anonymized participant identifier; delete removes personal data
    - _Requirements: 4.3, 12.4, 12.5, 12.8, 12.9_
  - [x] 7.5 Write property test for anonymization
    - **Property 26: Anonymization keeps results and linkage**
    - **Validates: Requirements 12.5, 12.8, 12.9**
  - [x] 7.6 Write property test for registration deletion
    - **Property 27: Deleting a registration removes personal data**
    - **Validates: Requirements 12.4, 4.3**

- [x] 8. Implement configuration and persistence
  - [x] 8.1 Implement configuration loading
    - Read environment variables with documented defaults; stop at startup with a message naming the invalid setting
    - _Requirements: 11.2, 11.3, 11.4, 11.10_
  - [x] 8.2 Define the Drizzle schema and migrations
    - One schema for SQLite (WAL, busy timeout) and PostgreSQL; automatic migration on startup in a transaction; audit entries and station tables
    - _Requirements: 5.5, 5.10, 11.5, 11.7, 12.7, 18.2_
  - [x] 8.3 Implement repositories
    - Transactional repositories for all entities, using integer-millisecond fields
    - _Requirements: 5.1, 11.4, 19.3_
  - [x] 8.4 Write unit tests for configuration and migrations
    - Missing and invalid settings, migration preserving existing data
    - _Requirements: 11.3, 11.7_

- [x] 9. Implement API server, authentication, and users
  - [x] 9.1 Bootstrap the Fastify server
    - Route schema validation, OpenAPI document at `/api/openapi.json`, `/health` endpoint, static PWA serving, structured logging
    - _Requirements: 11.1, 11.6, 12.2, 14.4_
  - [x] 9.2 Implement auth and user management
    - Argon2id hashing, sessions with inactivity expiry, generic login errors, lockout, deactivation, password reset (single-use, 60 minutes), first-run administrator setup, authorization middleware returning 403, audit log of auth and admin events
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 10.11, 12.7_
  - [x] 9.3 Write unit tests for password hashing and sessions
    - Verify Argon2id hashes, no plaintext storage, generic error wording
    - _Requirements: 10.4, 10.6_

- [x] 10. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 11. Implement event, registration, and start list API
  - [x] 11.1 Implement events and age groups endpoints
    - Event CRUD with ownership and grants, registration open/close, delete confirmation payload, age group CRUD with templates and overlap warning, reassignment on change
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 19.1, 19.2_
  - [x] 11.2 Implement self-registration and registration management
    - Public registration endpoint with deadline and limit checks, consent, rate limiting, optional confirmation email with failure logging, organizer CRUD, transponder code assignment
    - _Requirements: 1.1, 1.2, 1.3, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10, 4.1, 4.2, 4.3, 12.3, 12.6, 17.9, 17.10_
  - [x] 11.3 Implement start list and CSV/JSON endpoints
    - Generate and regenerate start list, CSV import report and export, Event JSON import and export
    - _Requirements: 4.4, 4.5, 4.6, 4.8, 4.9, 15.1, 15.2, 15.5_
  - [x] 11.4 Write integration tests for event and registration flows
    - Run against SQLite and PostgreSQL
    - _Requirements: 1.2, 2.2, 4.5_

- [x] 12. Implement timekeeping API
  - [x] 12.1 Implement time-record ingestion endpoints
    - Batch upload with idempotency, effective time storage, server receive time as audit, station identifiers, correction and deletion with audit entry, assignment of unassigned records, DNS/DNF/DSQ marking, review flags
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.8, 5.10, 16.6, 17.12, 17.13, 17.14, 18.1, 18.2, 18.6, 18.12_
  - [x] 12.2 Implement SSE stream and clock offset endpoint
    - Per-event stream of new records; clock-offset endpoint returning server receive and send timestamps
    - _Requirements: 5.9, 18.4_
  - [x] 12.3 Wire results recalculation to time record changes
    - Recalculate results when records or resolution change
    - _Requirements: 7.1, 19.7_
  - [x] 12.4 Write integration tests for concurrency and propagation
    - Concurrent batches from several stations, replay, SSE delivery within 2 seconds
    - _Requirements: 5.9, 18.1, 18.12_

- [x] 13. Implement results, access control, certificates, and privacy API
  - [x] 13.1 Implement results publishing and exports
    - Publish and unpublish, public results data with age group filter and abbreviated names, CSV and PDF export at event resolution
    - _Requirements: 7.4, 7.5, 7.6, 7.7, 7.9, 8.7, 19.8_
  - [x] 13.2 Implement results access password
    - Salted-hash storage, session-scoped access, generic error, rate limiting, removal
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6_
  - [x] 13.3 Implement certificate generation
    - Single and combined PDF, template with logo or background, placeholder text, exclusion of DNS/DNF/DSQ/incomplete, disable option
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8_
  - [x] 13.4 Implement privacy endpoints
    - Registration deletion removing personal data, event anonymization, audit logging
    - _Requirements: 12.4, 12.5, 12.7, 12.8, 12.9_
  - [x] 13.5 Write integration tests for results and access
    - Password gating, unpublished state, certificate output
    - _Requirements: 8.1, 8.2, 8.7, 9.2_

- [x] 14. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 15. Implement the web frontend foundation and public views
  - [x] 15.1 Scaffold the React PWA
    - Vite, routing, typed API client, i18n with German and English translation files (browser language, German fallback), WCAG-minded base components
    - _Requirements: 13.1, 13.2, 13.3, 13.6_
  - [x] 15.2 Implement the organizer backend views
    - Login and first-run setup, user management, events, age groups, searchable and sortable registration table, CSV import/export, start list print view, results and certificate settings
    - _Requirements: 2.1, 3.1, 4.1, 4.5, 4.6, 4.7, 10.10_
  - [x] 15.3 Implement the self-registration form
    - Closed-state message, field errors, privacy notice with explicit consent
    - _Requirements: 1.1, 1.3, 1.6, 12.3, 13.4_
  - [x] 15.4 Implement the results page
    - Age group filter, not-yet-published state, password prompt, certificate action, 360 px layout
    - _Requirements: 7.6, 7.8, 8.2, 8.7, 9.1, 9.6, 9.7, 13.4_

- [ ] 16. Implement the timekeeping view
  - [x] 16.1 Implement offline queue and clock sync client
    - IndexedDB queue uploading in recording order, `recordIdentifier` generation, offset measurement every 60 seconds or less, station name prompt on first use
    - _Requirements: 6.4, 6.5, 6.6, 18.3, 18.4, 18.5, 18.11, 18.14_
  - [x] 16.2 Write property test for offline upload order
    - **Property 23: Offline records upload in recording order**
    - **Validates: Requirements 6.4, 6.5**
  - [x] 16.3 Implement recording input logic
    - Pure handler for Enter and recording key (configurable, default F5) linking by start number or leaving unassigned, clearing input, transponder mode
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 17.11_
  - [x] 16.4 Write property test for recording input logic
    - **Property 18: Recording links or leaves unassigned by input state**
    - **Validates: Requirements 17.2, 17.3, 17.5, 17.6**
  - [x] 16.5 Implement the timekeeping UI
    - Start and finish actions with 44 px targets, record type switch, live list via SSE, start number lookup within 200 ms with unknown-number and maximum warnings, acoustic options, sync and offline indicators, countdown mode, outdoor mode persisted on the device, full keyboard access
    - _Requirements: 5.9, 6.1, 6.2, 6.3, 6.7, 16.1, 16.2, 16.3, 16.4, 16.5, 17.8, 17.15, 18.7, 18.8, 18.9, 20.1, 20.2, 20.3, 20.4, 20.5, 20.6_
  - [~] 16.6 Write accessibility and responsive tests
    - axe checks, 360 px no horizontal scroll, keyboard traversal, outdoor contrast
    - _Requirements: 6.1, 13.4, 17.8, 20.2, 20.4_

- [x] 17. Package, automate, and document
  - [x] 17.1 Create the Docker image and compose file
    - Multi-stage build, non-root user, data volume, linux/amd64 and linux/arm64, default SQLite
    - _Requirements: 11.1, 11.5, 11.8, 11.11, 11.12_
  - [x] 17.2 Create the CI pipeline
    - Lint, build, tests on every pull request, multi-arch image build
    - _Requirements: 11.8, 14.3_
  - [x] 17.3 Add license and project documentation
    - OSI license, README quick start, contribution guide, code of conduct, environment variable reference, reverse proxy and backup/restore guides, truncation rule description
    - _Requirements: 11.2, 11.9, 12.1, 14.1, 14.2, 14.5, 19.10_
  - [x] 17.4 Create the release pipeline
    - release-please workflow (Conventional Commits, manifest config for the monorepo, changelog, release PR, tag and GitHub Release)
    - On release: build and push multi-arch image to Docker Hub (`DOCKERHUB_USERNAME` / `DOCKERHUB_TOKEN` secrets) with version, major.minor, and `latest` tags
    - On release: build the API and PWA, package them as a `.tar.gz` archive with a SHA-256 checksum, and upload both to the GitHub Release
    - Document the commit convention and the required secrets in the contribution guide
    - _Requirements: 11.8, 14.6, 14.7, 14.8, 14.9, 14.10_

- [~] 18. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP
- Each task references specific requirements for traceability
- Property tests validate the universal correctness properties 1-31 of the design
- Unit and integration tests validate examples, edge cases, and infrastructure behavior

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1", "3.1", "4.1", "7.1", "7.4"] },
    { "id": 3, "tasks": ["2.2", "2.3", "2.4", "3.2", "3.3", "3.4", "4.2", "4.3", "4.4", "4.5", "4.6", "4.9", "5.1", "5.4", "7.2", "7.3", "7.5", "7.6"] },
    { "id": 4, "tasks": ["2.5", "2.6", "2.7", "2.8", "2.9", "2.10", "3.5", "3.6", "3.7", "3.8", "4.7", "4.8", "4.10", "4.11", "5.2", "5.3", "5.5"] },
    { "id": 5, "tasks": ["6"] },
    { "id": 6, "tasks": ["8.1", "8.2"] },
    { "id": 7, "tasks": ["8.3", "9.1"] },
    { "id": 8, "tasks": ["8.4", "9.2"] },
    { "id": 9, "tasks": ["9.3"] },
    { "id": 10, "tasks": ["10"] },
    { "id": 11, "tasks": ["11.1", "12.1", "13.1"] },
    { "id": 12, "tasks": ["11.2", "12.2", "13.2"] },
    { "id": 13, "tasks": ["11.3", "12.3", "13.3", "13.4"] },
    { "id": 14, "tasks": ["11.4", "12.4", "13.5"] },
    { "id": 15, "tasks": ["14"] },
    { "id": 16, "tasks": ["15.1"] },
    { "id": 17, "tasks": ["15.2", "15.3", "15.4", "16.1", "16.3"] },
    { "id": 18, "tasks": ["16.2", "16.4", "16.5"] },
    { "id": 19, "tasks": ["16.6", "17.1", "17.2", "17.3"] },
    { "id": 20, "tasks": ["17.4"] },
    { "id": 21, "tasks": ["18"] }
  ]
}
```
