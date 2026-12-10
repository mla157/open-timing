# Backup and restore

All persistent data of open-timing is in one place: the database. Users, events, registrations,
time records, results settings and audit entries are in it. Nothing else needs a backup,
except your own configuration (the `.env` file or the compose file, and the SMTP password in
it).

Which database you use decides the procedure:

- Default: a **SQLite** file in the data directory (`DATA_DIR`, `open-timing.db`).
- Optional: **PostgreSQL**, when `DATABASE_URL` starts with `postgres://` or `postgresql://`.

Make a backup before every upgrade and before every event. Store copies on another machine.
Test a restore on a spare instance at least once, before you need it.

## Automatic backups

Before a migration changes the schema, the server writes a backup to `DATA_DIR/backups` and
keeps the newest `BACKUP_GENERATIONS` generations (default 5; `0` turns it off, see
[configuration.md](configuration.md)). For SQLite the backup is a consistent copy of the
database file (taken with `VACUUM INTO`, so the WAL file is included); for PostgreSQL it is a
JSON snapshot of every table with the applied migrations. Administrators can list and download
them at `/admin/ops`.

These backups protect against a failed upgrade, not against a lost disk or a mistaken deletion:
the directory sits next to the database. Keep the copies described below on another machine.

## SQLite

SQLite runs in WAL mode. Next to `open-timing.db`, the data directory holds `open-timing.db-wal`
and `open-timing.db-shm` while the server runs. Recent writes can still be only in the `-wal`
file. Copying `open-timing.db` alone while the server runs can give you a file that misses
recent data or is inconsistent. Use one of the two methods below.

### Method 1: stop the server and copy the data directory (simplest)

1. Stop the application so that it closes the database cleanly:

   ```sh
   docker compose stop open-timing
   ```

   (`open-timing` is the service name in the project's `docker-compose.yml`.) On a clean shutdown, SQLite writes the
   `-wal` file back into the database.

2. Copy the whole data directory, including the `-wal` and `-shm` files when they exist.
   With a Docker volume, use a temporary container (replace `<volume>` with the name of the data
   volume. Compose prefixes the volume `open-timing-data` with the project name, which is the
   name of the directory by default, so it is usually `open-timing_open-timing-data`. Check with
   `docker volume ls`):

   ```sh
   docker run --rm -v <volume>:/data:ro -v "$PWD":/backup alpine \
     tar czf /backup/open-timing-data-$(date +%F).tar.gz -C /data .
   ```

   Without Docker, copy `DATA_DIR`, for example
   `tar czf open-timing-data.tar.gz -C /var/lib/open-timing .`

3. Start the application again:

   ```sh
   docker compose start open-timing
   ```

The downtime is the time it takes to copy a few megabytes.

### Method 2: online backup while the server runs

The `sqlite3` command line tool can create a consistent copy of a database in WAL mode while
other processes use it. Install `sqlite3` on the host (the application image does not need to
contain it), then run it against the data directory:

```sh
sqlite3 /path/to/data/open-timing.db ".backup '/path/to/backup/open-timing-2027-05-01.db'"
```

The result is a single, consistent file. This needs the data directory to be reachable from the
host, for example a bind mount, or a volume's mount point, and the `sqlite3` process must be
able to write the `-shm` file next to the database. Do not copy only `open-timing.db` with `cp`
or a file synchronization tool while the server runs.

### Restore (SQLite)

1. Stop the application.
2. Empty the data directory, or move it aside. Make sure no old `open-timing.db-wal` or
   `open-timing.db-shm` file stays next to the restored database: a stale `-wal` file can be
   replayed into the restored database.
3. Put the backup in place:
   - From a Method 1 archive: extract it into the data directory.
   - From a Method 2 file: copy it to `open-timing.db` in the data directory.

   For a Docker volume:

   ```sh
   docker run --rm -v <volume>:/data -v "$PWD":/backup alpine \
     sh -c "rm -rf /data/* && tar xzf /backup/open-timing-data-2027-05-01.tar.gz -C /data"
   ```

4. Make sure the files belong to the user the application runs as. The container runs as a
   non-root user, so a restore done as root can leave files that the application cannot write.
   The image runs as the `node` user (uid and gid 1000). Use `chown -R 1000:1000` on the restored files.
5. Start the application and open `/health`. The application migrates the schema on start if the
   backup is from an older version.

Restore into the same or a newer version of open-timing than the one that wrote the backup.
Do not start an older version on a database that a newer version has migrated.

## PostgreSQL

Back up with `pg_dump` in the custom format. It is consistent while the server runs.

```sh
pg_dump --format=custom --file=open-timing-2027-05-01.dump "$DATABASE_URL"
```

With the optional PostgreSQL service of the project's `docker-compose.yml` (profile `postgres`, user and database `open-timing` unless you changed `POSTGRES_USER` and `POSTGRES_DB`), for example:

```sh
docker compose exec -T postgres pg_dump -U open-timing -Fc open-timing > open-timing-2027-05-01.dump
```

### Restore (PostgreSQL)

1. Stop the application, so nothing writes during the restore.
2. Restore into an empty database, or let `pg_restore` replace the existing objects:

   ```sh
   pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" open-timing-2027-05-01.dump
   ```

   With Compose:

   ```sh
   docker compose exec -T postgres pg_restore -U open-timing -d open-timing --clean --if-exists --no-owner < open-timing-2027-05-01.dump
   ```

3. Start the application and open `/health`.

Back up the PostgreSQL server by your usual method as well (for example volume snapshots or
continuous archiving). The PostgreSQL support of open-timing is verified in CI only, so run a
test restore before you rely on it.

## Event JSON export (an extra, not a backup)

An organizer can export a single event as a JSON file with
`GET /api/events/{eventId}/export` (login as organizer or administrator; the file name is
`event-<id>.json`). It contains the event settings, age groups, registrations and time records
with their audit trail. It does not contain user accounts, the results access password (the
password hash is left out), or other events. Importing it with `POST /api/events/import`
creates a new event with new identifiers, and the results are unpublished.

Use it to archive or move a single event, or to keep a readable copy of the data after the
event. Do not use it as your only backup: it does not restore users, and it creates a copy
instead of restoring the original.

The registration list can also be exported as CSV (`GET /api/events/{eventId}/registrations/export`),
and the results as CSV or PDF.

Both exports contain personal data. Store and delete them as you would the database. See the
privacy features (deleting a registration, anonymizing an event) in the organizer backend.
