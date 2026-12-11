# ── Stage 1: Build Angular ─────────────────────────────────────────────────────
FROM node:22-alpine AS frontend-build
ARG ANGULAR_CONFIG=production
WORKDIR /app
COPY frontend/package*.json frontend/.npmrc ./
RUN --mount=type=cache,target=/root/.npm npm ci --fetch-timeout=120000
COPY frontend/ .
RUN npm run build -- --configuration $ANGULAR_CONFIG

# ── Stage 2: Build NestJS ──────────────────────────────────────────────────────
FROM node:20-alpine AS api-build
WORKDIR /app
COPY api/package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --fetch-timeout=120000
COPY api/ .
COPY docs/NEXT_RELEASE.md ./release-notes/_draft.md
# Generate the Prisma client. This cannot ride on npm install's postinstall
# hook: node_modules is installed from package*.json alone, before prisma/
# is copied in, so there is no schema to generate from at that point.
RUN npx prisma generate
RUN npm run build
RUN npm prune --omit=dev

# ── Stage 3: Production image ──────────────────────────────────────────────────
FROM node:20-alpine
ARG GIT_COMMIT=unknown
ENV GIT_COMMIT=$GIT_COMMIT
# Pull latest patched OS packages at build time — the base image tag doesn't
# always carry the newest security patches (e.g. openssl) for its Alpine release.
RUN apk update && apk upgrade --no-cache && apk add --no-cache nginx su-exec

# npm/npx/corepack are never invoked at runtime (entrypoint.sh runs `node dist/main.js`
# directly) — they just carry their own bundled dependencies (tar, sigstore, older
# glob/minimatch/cross-spawn) that show up as unpatched CVEs in image scans for no
# functional benefit. Stripping them removes that surface entirely.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack

# The nestjs uid is PINNED, and the build fails if it is not what we asked for.
#
# `adduser -S nestjs` without `-u` takes the next free system uid, which makes
# the uid a property of the base image rather than of this project. node:20-alpine
# moved a user in ahead of it and nestjs shifted from 101 to 102, at which point a
# `secret-encryption.key` written mode 600 by the old uid became unreadable by the
# process that wrote it -- and the app exits rather than start on a database whose
# secrets it cannot decrypt. Stage and production both crash-looped, from a commit
# that changed nothing but an import script (2026-12-01, 2a9630a).
#
# 10001 is deliberately well clear of Alpine's system range, so a base image
# adding users cannot reach it. The explicit `-u`/`-g` makes adduser FAIL rather
# than silently pick something else if it ever is taken, and the id check below
# says so in one line instead of leaving it to be read out of a crash loop. A
# deliberate base-image bump that collides here is meant to stop the build: that
# is the moment to decide, on a laptop, rather than at boot on two hosts.
RUN addgroup -S -g 10001 nestjs \
    && adduser -S -u 10001 nestjs -G nestjs \
    && if [ "$(id -u nestjs)" != "10001" ]; then \
         echo "FATAL: nestjs uid is $(id -u nestjs), expected 10001."; \
         echo "The base image user table moved. See docker/entrypoint.sh."; \
         exit 1; \
       fi

# NestJS API
WORKDIR /app
COPY --from=api-build /app/dist ./dist
COPY --from=api-build /app/node_modules ./node_modules
COPY --from=api-build /app/package.json ./package.json
# Prisma needs its schema, migration history and config at RUNTIME, not only
# at build time: the entrypoint runs `prisma migrate deploy` on every start.
# prisma.config.ts is excluded from the TypeScript build (including it would
# shift the dist/ layout), so it ships as source for the Prisma CLI to load.
COPY --from=api-build /app/prisma ./prisma
COPY --from=api-build /app/prisma.config.ts ./prisma.config.ts
COPY --from=api-build /app/release-notes ./release-notes

# Angular static files → nginx webroot
COPY --from=frontend-build /app/dist/dinnerbears/browser /usr/share/nginx/html

# Config
COPY docker/nginx/nginx-combined.conf /etc/nginx/http.d/default.conf
COPY docker/entrypoint.sh /entrypoint.sh

RUN mkdir -p /app/uploads /app/appdata /run/nginx \
    && chown -R nestjs:nestjs /app/uploads /app/appdata \
    && chmod +x /entrypoint.sh

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=10s --retries=3 \
  # 127.0.0.1, never `localhost` (v2-74). This image is Alpine, where
  # `localhost` resolves to ::1 first, and nginx listens IPv4-only -- a bare
  # `listen 8080;` in nginx-combined.conf with no `listen [::]:8080;` beside
  # it. So the probe connected to [::1]:8080, got nothing, and failed three
  # times in a row on every container that has ever run this image: `docker
  # ps` has read `(unhealthy)` since the first v2 build while the app was
  # fine. Naming the address is preferable to adding an IPv6 listener -- a
  # loopback probe has no reason to care which stack it crosses, and the
  # listener would be new surface added to make a diagnostic work.
  CMD wget -qO- http://127.0.0.1:8080/nginx-health || exit 1

CMD ["/entrypoint.sh"]
