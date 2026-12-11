# Timer-box listener

Finish-line hardware and RFID readers write text lines: over a serial port (often bridged to
TCP) or as HTTP posts. The timer-box listener (`apps/api/src/listener/`) runs next to the
open-timing instance, receives those lines, parses them and posts them as time records to the
existing upload endpoint `POST /api/events/:eventId/time-records`. That endpoint is idempotent by
record identifier, so a retried batch never stores a record twice.

The listener is a small Node.js process in the API workspace, not part of the web app:

```sh
npm run build -w @open-timing/shared
npm run build -w @open-timing/domain
npm run build -w @open-timing/api
OPEN_TIMING_EVENT_ID=... OPEN_TIMING_EMAIL=... OPEN_TIMING_PASSWORD=... npm run listener -w @open-timing/api
```

## Configuration

All settings are environment variables.

| Variable                | Required     | Default                 | Meaning                                                                    |
| ----------------------- | ------------ | ----------------------- | -------------------------------------------------------------------------- |
| `OPEN_TIMING_API_URL`   | no           | `http://localhost:3000` | Base URL of the open-timing instance                                       |
| `OPEN_TIMING_EVENT_ID`  | yes          | –                       | Event that receives the records                                            |
| `OPEN_TIMING_EMAIL`     | yes          | –                       | Login of a timekeeper with a grant on the event, or its organizer          |
| `OPEN_TIMING_PASSWORD`  | yes          | –                       | Password of that account                                                   |
| `LISTENER_STATION_NAME` | no           | `Timer box`             | Station name shown in the timekeeping view                                 |
| `LISTENER_PROFILE`      | no           | `time-number`           | Line shape, see below                                                      |
| `LISTENER_PATTERN`      | for `custom` | –                       | Regular expression with named groups                                       |
| `LISTENER_TYPE`         | no           | `finish`                | Record type of lines that do not carry one (`start`/`finish`)              |
| `LISTENER_HTTP_PORT`    | no           | `8081`                  | HTTP port for posted lines; empty disables it                              |
| `LISTENER_TCP_PORT`     | no           | `8082`                  | TCP port for streamed lines; empty disables it                             |
| `LISTENER_HOST`         | no           | – (all interfaces)      | Interface both servers bind to, e.g. `127.0.0.1` or the timing-LAN address |
| `LISTENER_HTTP_SECRET`  | no           | –                       | Shared secret required in the `x-listener-secret` header for HTTP posts    |
| `LISTENER_BATCH_MS`     | no           | `1000`                  | How long lines are collected before they are uploaded                      |
| `LISTENER_DRY_RUN`      | no           | off                     | `1`/`true`: parse and log only, upload nothing                             |

## Line profiles

| Profile       | Example           | Result                                       |
| ------------- | ----------------- | -------------------------------------------- |
| `time`        | `12:34:56.789`    | Finish time, current record type             |
| `time-number` | `12:34:56.789 42` | Finish time for start number 42              |
| `number-time` | `42 12:34:56.789` | Same, number first                           |
| `number`      | `42`              | Start number, tap time is the listener clock |
| `code`        | `CHIP-1`          | Transponder code (source `transponder`)      |
| `custom`      | see below         | Whatever the pattern names                   |

A custom pattern can use the named groups `time`, `number`, `code` and `type`:

```
LISTENER_PROFILE=custom
LISTENER_PATTERN='^(?<type>start|finish)\s+(?<number>\d+)\s+(?<time>\d{2}:\d{2}:\d{2}\.\d{3})$'
```

A time of day is put on the calendar day nearest to the listener's clock (±12 hours), so a read
just after midnight still belongs to the previous day. The listener uses the local time zone of
the machine; set it (for example `TZ=Europe/Berlin`) to the venue's zone.

## Sending lines

HTTP: `POST` the text body, one or more lines, to any path of the HTTP port, for example

```sh
curl --data-binary $'12:34:56.789 42\n' http://localhost:8081/
```

With `LISTENER_HTTP_SECRET` set, the poster must send the secret in a header
(a long random value; anyone who can reach the port without it gets a 401):

```sh
curl -H "x-listener-secret: …" --data-binary $'12:34:56.789 42\n' http://localhost:8081/
```

TCP: connect to the TCP port and send lines terminated by `\n` or `\r\n` (telnet negotiation
bytes are stripped). This is the usual mode for a serial-to-TCP bridge or a reader that appears
as a network device.

## Notes and limits

- The queue lives in memory. If the process stops while the API is unreachable, unsent records
  are logged and lost; restart it and the hardware resend, or keep the API reachable.
- The time of the hardware is taken as the tap time (`appliedOffsetMs` 0) and marked
  `uncorrected`, because the box clock is not measured against the server. Set the box clock.
- Use a dedicated timekeeper account with a grant on this one event for the listener (never an
  administrator), and rotate its password like any other service credential.
- The TCP port has no authentication or TLS, and the HTTP port has none either unless
  `LISTENER_HTTP_SECRET` is set. Anyone who can reach a port can feed lines that are uploaded
  with the configured account. Bind the ports with `LISTENER_HOST` to the timing network (or
  `127.0.0.1`), set `LISTENER_HTTP_SECRET` for HTTP posters, and keep the ports off untrusted
  networks (for example participant Wi-Fi) behind a firewall. The listener itself logs in to
  the API.
- Repeated chip reads are discarded by the event's transponder read interval (Req 17.14).
