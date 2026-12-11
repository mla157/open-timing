# open-timing

Self-hosted web application for sports timekeeping. It is built first for individual bike time
trials, where participants start at fixed intervals and finish at a line. One container serves the
API and the web app (a PWA); the default setup needs no external database.

## Quick start with Docker Compose

```sh
git clone https://github.com/mla157/open-timing open-timing
cd open-timing
cp .env.example .env      # then edit .env, at least PUBLIC_URL
docker compose up -d      # builds the image from this repository on the first run
```

Open `http://localhost:3000` (the host port is `OPEN_TIMING_PORT` in `.env`, default 3000) and
continue with the first-run setup: the app opens `/setup`, where the first administrator is created.
After that, sign in at `/login`.

To run the published image from Docker Hub instead of building one, set `OPEN_TIMING_IMAGE` in
`.env`:

```dotenv
OPEN_TIMING_IMAGE=mla157/open-timing:latest
```

Or without cloning the repository, use this minimal `compose.yml`:

```yaml
services:
  open-timing:
    image: mla157/open-timing:latest
    restart: unless-stopped
    ports:
      - '3000:3000'
    environment:
      # Public base URL, used in links of emails. Must be http:// or https://.
      PUBLIC_URL: http://localhost:3000
    volumes:
      - open-timing-data:/data

volumes:
  open-timing-data:
```

Or a single container without Compose:

```sh
docker run -d --name open-timing -p 3000:3000 \
  -v open-timing-data:/data \
  -e PUBLIC_URL=http://localhost:3000 \
  mla157/open-timing:latest
```

Check that the instance runs:

```sh
curl http://localhost:3000/health
# {"status":"ok","api":"ok","database":"ok"}
```

## Data and database

By default everything is stored in a SQLite database in the named volume `open-timing-data`
(mounted at `/data`). Do not delete that volume. For PostgreSQL, start the optional service and set
the connection URL in `.env`:

```sh
docker compose --profile postgres up -d
```

```dotenv
DATABASE_URL=postgresql://open-timing:<password>@postgres:5432/open-timing
```

The `POSTGRES_USER`, `POSTGRES_PASSWORD` and `POSTGRES_DB` values in `.env` must match the URL.

## Image tags

Every tag is a multi-architecture image (`linux/amd64` and `linux/arm64`).

| Tag      | Meaning                                    |
| -------- | ------------------------------------------ |
| `latest` | The most recent release                    |
| `1.2`    | The newest patch release of the 1.2 series |
| `1.2.3`  | Exactly this release                       |

## Behind a reverse proxy

For real use, put a reverse proxy with TLS in front and set `PUBLIC_URL` and `TRUST_PROXY=true` in
`.env`, so that the server sees the real client addresses (used by the rate limits).

## Configuration

Every setting is an environment variable; see
[docs/configuration.md](https://github.com/mla157/open-timing/blob/main/docs/configuration.md)
in the repository. Further documentation: reverse proxy setup, backup and restore, and how results
are computed — see the
[repository](https://github.com/mla157/open-timing).

The web app is available in German and English.
