# Reverse proxy and TLS

open-timing does not terminate TLS itself. Run it behind a reverse proxy that serves HTTPS and
forwards requests to the open-timing port (3000 by default). Timekeeping devices send login
cookies and personal data, so use HTTPS for every deployment that is reachable from the
internet.

This page covers four things you need to get right:

1. [`PUBLIC_URL`](#public_url)
2. [`TRUST_PROXY`](#trust_proxytrue-and-why)
3. [Streaming (Server-Sent Events) must not be buffered](#streaming-must-not-be-buffered)
4. [Keep the application port private](#keep-the-application-port-private)

## PUBLIC_URL

Set `PUBLIC_URL` to the address users see, for example `https://timing.example.org`.

- Links in emails (password reset) are built from it.
- When it starts with `https:`, the session cookie and the results access cookie are sent with
  the `Secure` flag. With the default `http://localhost:3000` the cookies are not marked
  `Secure`.

## TRUST_PROXY=true and why

Behind a reverse proxy, every request reaches open-timing from the proxy's address. Without
`TRUST_PROXY=true`, the server takes the connection address as the client address, so **all
visitors share one IP address**. Two features count failed or repeated requests per client
address:

- **Results access password.** More than 5 wrong passwords from one address within 10 minutes
  block that address for 10 minutes. If all visitors share one address, a few wrong guesses by
  anyone can lock out everyone who needs the password of a published event.
- **Self-registration.** More than 20 submissions from one address within 10 minutes block that
  address for 10 minutes. All participants behind the proxy would share this budget, which is a
  problem on the day registration closes.

With `TRUST_PROXY=true`, the server reads the client address from the `X-Forwarded-For` header,
and the limits apply per visitor.

`TRUST_PROXY=true` makes the server believe the header from any sender. This is safe only when:

- the proxy is the only way to reach the application (see
  [Keep the application port private](#keep-the-application-port-private)), and
- the proxy **replaces** `X-Forwarded-For` with the address it saw, and does not append to a
  value sent by the client. If a client could send its own `X-Forwarded-For`, it could pick a
  new address for every attempt and avoid the lockout. The examples below do this correctly.

Login lockout of user accounts counts attempts per email address, not per client address, so it
does not depend on this setting.

## Streaming must not be buffered

The timekeeping view receives new records live over Server-Sent Events from
`/api/events/{eventId}/stream`. The server sends a heartbeat comment every 15 seconds and the
header `X-Accel-Buffering: no`. A proxy that buffers the response delays the records, so that
other stations do not see them at the right time. Make sure the proxy:

- forwards the response as it arrives (no response buffering),
- uses HTTP/1.1 or newer to the application, and
- does not close an idle connection sooner than the heartbeat interval (use a read timeout of
  at least a few minutes).

Records are saved when they are recorded, whether or not the stream works. The stream only
affects how quickly other devices see them.

## Keep the application port private

Do not publish port 3000 to the internet. The project's `docker-compose.yml` publishes
`${OPEN_TIMING_PORT:-3000}:3000` on all host interfaces. When a proxy runs on the same host, change
that mapping to `127.0.0.1:3000:3000` by editing the file. When the proxy is a container, put it in the same Docker network, reach open-timing by
its service name and remove the `ports` entry. Set `HOST=127.0.0.1` when running without Docker on the proxy
machine.

## Request size limits

Some endpoints accept uploads: a certificate background image (up to 2 MiB), registration CSV
import (up to 5 MiB) and Event JSON import (up to 100 MiB). If your proxy has a smaller default
limit (nginx allows 1 MiB), raise it for the paths you use.

## Headers

Besides `X-Forwarded-For`, forward `Host` and `X-Forwarded-Proto`. The application sets
`X-Content-Type-Options: nosniff`, a same-origin `Content-Security-Policy` (with
`frame-ancestors 'none'`), `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` and a
`Permissions-Policy` disabling camera/microphone/geolocation on every response, plus
`Cache-Control: no-store` on API responses. When `PUBLIC_URL` starts with `https:` it also
sets `Strict-Transport-Security: max-age=31536000`. You can tighten or extend these in the
proxy, but never loosen the CSP framing rules for the timekeeping UI.

## Caddy

Caddy gets and renews certificates automatically. It replaces `X-Forwarded-For` from untrusted
clients by default.

```caddyfile
timing.example.org {
	encode zstd gzip

	reverse_proxy 127.0.0.1:3000 {
		# Send data to the client as soon as it arrives (Server-Sent Events).
		flush_interval -1
	}
}
```

If Caddy runs in Docker next to the application, use the service name instead of
`127.0.0.1`, for example `reverse_proxy open-timing:3000`.

## nginx

The certificate files here come from your certificate tool, for example certbot.

```nginx
server {
    listen 443 ssl;
    http2 on;
    server_name timing.example.org;

    ssl_certificate     /etc/letsencrypt/live/timing.example.org/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/timing.example.org/privkey.pem;

    client_max_body_size 100m;   # Event JSON import; lower it if you do not need that

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        # Replace the header. Do not use $proxy_add_x_forwarded_for, it keeps a client-sent value.
        proxy_set_header X-Forwarded-For   $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection        "";
    }

    # Live stream: no buffering, long read timeout.
    location ~ ^/api/events/[^/]+/stream$ {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Forwarded-For   $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Connection        "";
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 1h;
    }
}

server {
    listen 80;
    server_name timing.example.org;
    return 301 https://$host$request_uri;
}
```

`http2 on;` needs nginx 1.25.1 or newer. On older versions write `listen 443 ssl http2;`.

## Traefik

Traefik v3 with the Docker provider. The labels go on the open-timing service in your compose
file. Traefik replaces `X-Forwarded-*` headers from untrusted clients by default. The entry point
names and the certificate resolver (`websecure`, `letsencrypt`) must match your Traefik
configuration.

```yaml
services:
  open-timing:
    # ... image, volumes and environment as in the project's docker-compose.yml
    environment:
      PUBLIC_URL: https://timing.example.org
      TRUST_PROXY: 'true'
    labels:
      - traefik.enable=true
      - traefik.http.routers.open-timing.rule=Host(`timing.example.org`)
      - traefik.http.routers.open-timing.entrypoints=websecure
      - traefik.http.routers.open-timing.tls.certresolver=letsencrypt
      - traefik.http.services.open-timing.loadbalancer.server.port=3000
      # Flush streamed responses immediately (Server-Sent Events).
      - traefik.http.services.open-timing.loadbalancer.responseforwarding.flushinterval=100ms
    networks:
      - traefik
```

Traefik does not buffer responses by default, and it streams `text/event-stream` responses. The
flush interval label makes this explicit.

## Check the setup

1. Open `https://<your host>/health`. It returns `{"status":"ok","api":"ok","database":"ok"}`.
2. Sign in and check in the browser's developer tools that the session cookie has the `Secure`
   flag.
3. Open the timekeeping view of an event on two devices and record a time on one. It must show
   up on the other within a few seconds. If it appears late or only in bursts, the proxy
   buffers the stream.
4. To check `TRUST_PROXY`, open the results page of a password-protected event from two
   different networks, and enter a wrong password six times from one. The other must still be
   able to try.
