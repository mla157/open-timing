# Series and championship ranking

Design note for roadmap item 3.1 (Phase 3), written 2026-12-10 before implementation.

## Purpose

Several events of one club (or one championship) are often scored together: a "series". The
organizer picks the events, the system aggregates their results into one table per class and
applies a scoring rule.

## Model

- A series belongs to a user (organizer or administrator), like an event belongs to its owner.
- A series is a name, a scoring rule and an explicit set of events. Only events the caller may
  view can be added (organizers: their own; administrators: any).
- Nothing is cached: the ranking is computed from the events' cached results on every request.
  A changed result is therefore reflected immediately, and no recalculation hook is needed.
- Deleting an event removes it from every series (foreign key cascade).

## Identity across events

Registrations are event-local (different ids, start numbers, age groups). A person is matched
across events by the normalized triple **last name, first name, birth date**: NFC, trimmed,
collapsed whitespace and lowercased.

- Anonymized registrations are excluded. An anonymized person must not be re-identified by
  linking their events.
- Limitation: two people with the same name and birth date merge into one entry, and a typo
  splits one person into two. Manual linking is a possible follow-up.
- Start numbers are not used: they are not comparable across events.

## Scoring

Per event and participant the score is the **age-group rank** when present, otherwise the
overall rank (low points, lower is better).

- **Sum** (`sum`): the ranks of all scored events are added.
- **Best of N** (`best_of`): only the N lowest ranks count. N larger than the number of scored
  events counts all of them.
- A result scores only when its status is `ok` and it has a rank. DNS, DNF, DSQ and incomplete
  results appear in the participant's per-event cells but score nothing: they neither punish nor
  help. The rationale is that a series must not rank a person by how often they did not start;
  `minEvents` is the lever against too few results.
- **Minimum events** (`minEvents`, default 1): a participant needs at least this many scored
  results to be ranked at all. It keeps one lucky win from topping a series.
- Ties: equal points share a rank (standard competition ranking, "1224"). Rows are ordered by
  points, then by scored events, then by name.
- Classes: rows are grouped by the age-group name of the participant's latest registration that
  has an age group. Events of a series should share their age-group scheme; the system does not
  enforce it, because the names are free text.

## Resolution differences

Points come from ranks, never from times, so events with different time resolutions (milli-,
hundredth-, tenth-, second-based) can be combined safely. Times are shown per event at that
event's own resolution.

## Privacy and access

- Managing a series needs the `series.manage` action (organizers and administrators);
  timekeepers with an event grant do not see series.
- A series is visible to its owner and to administrators.
- The ranking shows full names: it is an organizer document like the results exports.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/series` | list the visible series |
| POST | `/api/series` | create (name, scoring, bestOf, minEvents) |
| GET | `/api/series/:seriesId` | series, its events and the computed ranking |
| PATCH | `/api/series/:seriesId` | rename, change the scoring rule |
| DELETE | `/api/series/:seriesId` | delete the series (events stay) |
| POST | `/api/series/:seriesId/events` | add an event |
| DELETE | `/api/series/:seriesId/events/:eventId` | remove an event |

The pure aggregation lives in `packages/domain/src/series.ts` so that the API and a future
public page compute the same table.

## Not in this version

- A public series results page (needs a publication flag and a stable URL).
- Manual person linking, team series, and a points table instead of rank sums.
- An Excel or PDF export of the series table.
