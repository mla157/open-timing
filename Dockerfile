# syntax=docker/dockerfile:1

# open-timing container image: one Node.js process serves the API and the built PWA.
# Builds for linux/amd64 and linux/arm64 (docker buildx build --platform linux/amd64,linux/arm64).
#
# Base image: Debian (bookworm-slim), not Alpine. The native dependencies work on both, because
# @node-rs/argon2 (Node-API) and better-sqlite3 (>= 13, Node-API) ship prebuilt binaries inside
# their npm packages for linux glibc and musl on x64 and arm64. Nothing is compiled or downloaded
# at install time, so no compiler toolchain is needed and builds under QEMU emulation stay fast.
# Debian was chosen because glibc is the most widely tested target for these prebuilt binaries.
# better-sqlite3 13 requires Node >= 22.
ARG NODE_VERSION=24

# ---- build: install all workspaces, compile shared, domain, api and the web app ----
FROM node:${NODE_VERSION}-bookworm-slim AS build
WORKDIR /app

# Manifests first, so the dependency layer is cached until a package.json or the lockfile changes.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/domain/package.json packages/domain/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
# --ignore-scripts: better-sqlite3 ships prebuilt binaries, but npm ci would otherwise run an
# implicit node-gyp rebuild that needs a toolchain this slim image does not have.
RUN --mount=type=cache,target=/root/.npm npm ci --ignore-scripts

COPY . .
RUN npm run build

# ---- prod-deps: production dependencies of the API and the packages it uses ----
# The web app is only served as static files, so its dependencies (React and others) are left out.
FROM node:${NODE_VERSION}-bookworm-slim AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/domain/package.json packages/domain/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --ignore-scripts \
      -w @open-timing/api -w @open-timing/domain -w @open-timing/shared

# ---- runtime ----
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ARG VERSION=dev
ARG REVISION=unknown
LABEL org.opencontainers.image.title="open-timing" \
      org.opencontainers.image.description="Self-hosted web application for sports timekeeping" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${REVISION}"

# The git revision of the build, shown in the page footer (/api/meta).
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/data \
    WEB_DIST_DIR=/app/apps/web/dist \
    REVISION=${REVISION}

WORKDIR /app

# The directory layout mirrors the repository: node_modules/@open-timing/* are symlinks to
# ../../packages/*, and the API finds the PWA at ../../web/dist relative to its dist folder.
COPY --from=prod-deps /app/node_modules ./node_modules
COPY package.json ./
COPY --from=build /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=build /app/packages/domain/package.json ./packages/domain/package.json
COPY --from=build /app/packages/domain/dist ./packages/domain/dist
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/web/dist ./apps/web/dist

# Persistent data (SQLite file by default). The directory is created owned by the non-root
# user, so a named volume mounted here is writable on first use. A bind mount must be made
# writable for uid 1000 (see docker-compose.yml).
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]

USER node
EXPOSE 3000

# /health answers 200 when the API and the database are reachable, 503 otherwise.
# The start period leaves room for the automatic schema migration on startup.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]

# Run node directly (not through npm) so that SIGTERM reaches the process for a clean shutdown.
CMD ["node", "apps/api/dist/main.js"]
