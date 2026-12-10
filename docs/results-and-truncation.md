# Results, truncation and ranking

This page describes how open-timing turns recorded times into the times and ranks shown on the
results page, in exports and on certificates.

## The rule in short

1. Start and finish times are always recorded and stored to the millisecond.
2. The elapsed time of a participant is the finish time minus the start time, to the
   millisecond.
3. Each event has a **time resolution**: `seconds`, `tenths` (of a second), `hundredths` or
   `milliseconds`. New events use `milliseconds` unless the organizer chooses another one.
4. The elapsed time is **truncated toward zero** to that resolution. It is cut off, **never
   rounded**. For non-negative times this means the digits beyond the resolution are dropped.
5. Participants are ranked by the truncated time, from the smallest to the largest. This is
   **standard competition ranking**: participants with the same truncated time share a rank, and
   the next rank skips as many places as there were tied participants (1, 1, 3).
6. The same truncated time is used everywhere: results page, CSV and PDF exports, and
   certificates.

A time that has not reached the next step has not completed it. A finish at 12.349 seconds is
shown as 12.34 at hundredths, and not as 12.35.

| Resolution     | Step    | Fractional digits | Example     |
| -------------- | ------- | ----------------- | ----------- |
| `seconds`      | 1 s     | 0                 | `12:34`     |
| `tenths`       | 0.1 s   | 1                 | `12:34.5`   |
| `hundredths`   | 0.01 s  | 2                 | `12:34.56`  |
| `milliseconds` | 0.001 s | 3                 | `12:34.567` |

Times display as `mm:ss` with the fraction, and as `h:mm:ss` from one hour. The decimal
separator follows the language of the user: `12:34,567` in German, `12:34.567` in English.

## Examples of truncation

Elapsed time 12 minutes 34.567 seconds (754 567 ms):

| Resolution     | Shown       | Rounded value (not used) |
| -------------- | ----------- | ------------------------ |
| `seconds`      | `12:34`     | 12:35                    |
| `tenths`       | `12:34.5`   | 12:34.6                  |
| `hundredths`   | `12:34.56`  | 12:34.57                 |
| `milliseconds` | `12:34.567` | 12:34.567                |

Elapsed time 59.999 seconds at `seconds` resolution is `00:59`, not `01:00`.

## Examples of ranking

Five participants with these elapsed times (full resolution):

| Participant | Elapsed (s) |
| ----------- | ----------- |
| A           | 10.299      |
| B           | 10.250      |
| C           | 10.301      |
| D           | 10.350      |
| E           | 10.401      |

**At `milliseconds`**, all times differ, so nobody ties:

| Rank | Participant | Shown       |
| ---- | ----------- | ----------- |
| 1    | B           | `00:10.250` |
| 2    | A           | `00:10.299` |
| 3    | C           | `00:10.301` |
| 4    | D           | `00:10.350` |
| 5    | E           | `00:10.401` |

**At `tenths`**, the times are truncated first (10.299 and 10.250 become 10.2, 10.301 and
10.350 become 10.3, 10.401 becomes 10.4) and the ranking uses the truncated values:

| Rank | Participant | Shown     |
| ---- | ----------- | --------- |
| 1    | A and B     | `00:10.2` |
| 3    | C and D     | `00:10.3` |
| 5    | E           | `00:10.4` |

There is no rank 2 and no rank 4, because two participants share the ranks 1 and 3.

At `hundredths`, 12.341 and 12.349 are both `12.34` and tie. At `milliseconds` they do not tie,
because only identical times tie there.

Changing the resolution of an event changes which times tie. Choose the resolution of your
timing equipment before the event, and tell participants which one you use.

## Where ranks apply

- The **overall rank** is computed over all ranked participants of the event.
- The **age group rank** is computed in the same way inside each age group.
- Participants with the status `DNS`, `DNF` or `DSQ` get no time and no rank. They stay in the
  results with their status.
- A participant with a finish time but no start time is marked **incomplete** and gets no
  time or rank, until a start record is added or assigned.
- A finish time **earlier than the start time** is treated the same way: the pair is
  inconsistent (for example after a wrong assignment or a clock jump), so the participant is
  **incomplete** and gets no time or rank until the records are corrected. A negative time is
  never shown or ranked.

## What changes the results

The results are calculated from the stored millisecond records. They are recalculated when a
time record is added, changed, deleted or assigned to another participant, when a status
changes, and when the organizer changes the time resolution of the event. Recalculating after a
change of resolution gives the same result as calculating fresh at the new resolution, so you
can switch back and forth without losing precision.

The time of a record from a timekeeping device is the device time at the tap, plus the clock
offset that the device measured against the server. The time at which the upload reached the
server is stored for the audit trail only and has no effect on results.
