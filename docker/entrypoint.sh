#!/bin/sh
# Fix permissions on mounted volumes
chmod 777 /app/uploads /app/appdata 2>/dev/null || true

# Load secrets from persistent appdata .env (never commit secrets to git)
if [ -f /app/appdata/.env ]; then
  echo "[entrypoint] Loading /app/appdata/.env"
  set -a
  . /app/appdata/.env
  set +a
fi

# Run database migrations before starting the app.
#
# Prisma owns the schema (v2-1). `migrate deploy` only applies migrations that
# have not been applied yet and never generates or edits one, which is what
# makes it safe to run unattended on every container start.
#
echo "[entrypoint] Running database migrations..."
node /app/node_modules/prisma/build/index.js migrate deploy \
  && echo "[entrypoint] Migrations complete." \
  || echo "[entrypoint] WARNING: Migration failed - check logs."

# Reference data and the root tenant, for a brand-new database only.
#
# Seeding and bootstrapping are NOT safe to run unconditionally: seed.js would
# rewrite app_config rows an operator has since edited through the admin UI, and
# bootstrap.js resets the root tenant's domain from APP_URL every time it runs
# (which is how stage came up unresolvable on the v2-4 deploy). deploy-provision
# gates each on a first-install check -- no cities, no tenants -- so a
# deployment that is already set up performs no writes at all.
#
# Opt-in, and off unless AUTO_PROVISION=true is set in the environment. It never
# exits non-zero: the app starts either way, and an unbootstrapped database
# already answers 503 TENANT_NOT_CONFIGURED with a specific reason, which is a
# far better failure than a restart loop.
echo "[entrypoint] Checking provisioning..."
node /app/dist/deploy-provision.js || true

# Migrations run as root and may create new upload subdirectories (e.g. category
# folders) — reopen permissions afterward so the unprivileged nestjs user (which
# the app itself runs as, below) can still write into them.
#
# Directories only, and only ones that are not already open. `chmod -R 777`
# wrote to every file on every boot, which on Unraid's FUSE share is about
# five files a second: 1,281 uploads took five minutes during which the
# container served 502 and looked for all the world like a crash loop (Rob,
# 2026-12-06 — "I think its crashing"). It never was. What the comment above
# actually describes is *directories* a migration created, so that is all this
# needs to touch, and the `! -perm` guard means a tree that is already correct
# costs one stat pass instead of a write per file. Same reasoning as the
# `find ! -user nestjs` chown below, which had it and this did not.
# `-maxdepth 1` because every upload directory is a direct child of
# /app/uploads -- locations, branding, custom-icons, reports, feedback,
# profiles, restaurants, avatars. Without it `-type d` must stat all 1,290
# files to learn they are not directories, which over shfs measured 32.6s
# on every boot to find nothing. With it: 0.41s. If uploads ever nest a
# level deeper this stops creating those directories' permissions, and the
# symptom is a write failure into the new subdirectory.
find /app/uploads -maxdepth 1 -type d ! -perm 0777 -exec chmod 777 {} + 2>/dev/null || true

# robots.txt, written at start rather than baked into the image.
#
# One image serves both stage and production, so a checked-in static file would
# be identical on both and wrong on one of them: stage must not be indexed (it
# is a public host serving test data, and stage outranking production on
# duplicate content is a well-earned classic), while production's marketing
# front door exists to be found.
#
# Deployment-wide, and deliberately not per-tenant. A private community almost
# certainly wants noindex and the demo tenant definitely does, but robots.txt is
# per-host and one file cannot answer for several tenants — that needs the API
# to serve it per resolved tenant, which is v2-28 along with the description and
# Open Graph metadata. This only settles the stage/production question, which is
# the half that is wrong right now.
#
# Without this the file does not exist at all: nginx's `try_files` falls through
# to index.html, so /robots.txt answers 200 with the SPA's HTML.
if [ "$IS_STAGE" = "true" ]; then
  echo "[entrypoint] Stage deployment — telling crawlers to stay out."
  printf 'User-agent: *\nDisallow: /\n' > /usr/share/nginx/html/robots.txt
else
  printf 'User-agent: *\nAllow: /\n' > /usr/share/nginx/html/robots.txt
fi

# Take ownership of the bind-mounted volumes, as root, before dropping to
# nestjs.
#
# The Dockerfile chowns these at BUILD time, which cannot work: both are bind
# mounts, so the host's ownership replaces whatever the image had the moment
# they are mounted. That chown has only ever applied to the empty directories
# underneath the mounts.
#
# It matters because `adduser -S nestjs` takes the next free system uid rather
# than a pinned one, so the uid is a property of the base image, not of this
# project. `node:20-alpine` moved a user in ahead of it and nestjs shifted from
# 101 to 102, at which point a `secret-encryption.key` written mode 600 by the
# old uid became unreadable -- and the app exits, because a database holding
# secrets under a key it cannot read is not something to start up and guess at.
# Both stage and production crash-looped on this after a routine rebuild, from
# a commit that changed nothing but an import script.
#
# Pinning the uid was considered and rejected when this was first written, on
# the grounds that a pinned uid would still disagree with files already on disk
# and would have to be kept in step with every host that had run the image. The
# second half was wrong: there are two deployments, stage and production, and
# the marker below converts each of them once, unattended. The uid is pinned
# now (Dockerfile), and the build fails rather than the container, which is the
# whole point -- a uid that moves is caught in front of us at build time
# instead of at 3 AM as a crash loop.
#
# This block stays anyway, because pinning alone does not help a tree already
# written by the old uid. It is what carries 102 to 10001.
#
# Gated on a marker naming the uid it was last done for, so the steady state
# is one `cat` rather than a walk.
#
# `find ! -user nestjs` was cheaper than a blind recursive chown but still had
# to stat every file to ask the question: 1,290 uploads over shfs measured
# 37.9s on every boot, with user and sys time at 0.00s -- pure I/O wait,
# finding nothing to change. It was insurance against a uid shift, and a uid
# shift happens on a base-image change, not on a restart. The uid is pinned
# now and the build fails if it moves (see Dockerfile), so paying that on
# every boot buys nothing.
#
# The marker holds the uid rather than a timestamp, so it invalidates itself:
# pin a different uid and the next boot does the work once and rewrites it.
# That makes this its own migration -- the 102-owned trees on stage and
# production are brought to 10001 by the first boot after this ships, with no
# manual step on either host.
#
# Written only after a successful chown, which is the point of a marker over
# stat'ing the key file directly: a chown interrupted half way leaves no marker
# and is retried, where a probe file that happened to be converted already
# would report success over a half-converted tree.
#
# `/app/uploads` is also reachable at `/app/appdata/upload` -- two bind mounts
# onto the same host directory and its parent -- so walking /app/appdata
# unpruned covers the whole uploads tree a second time. Hence the prune, and
# hence uploads still being listed separately rather than left to the parent.
OWNERSHIP_MARKER=/app/appdata/.ownership-uid
WANT_UID="$(id -u nestjs)"

if [ "$(cat "$OWNERSHIP_MARKER" 2>/dev/null)" = "$WANT_UID" ]; then
  echo "[entrypoint] Volume ownership already asserted for uid $WANT_UID."
else
  echo "[entrypoint] Taking ownership of volumes for uid $WANT_UID -- one-time, and slow over a FUSE share."
  ownership_ok=1
  for vol in /app/appdata /app/uploads; do
    [ -d "$vol" ] || continue
    find "$vol" -path /app/appdata/upload -prune -o ! -user nestjs -exec chown nestjs:nestjs {} + 2>/dev/null || ownership_ok=0
  done
  if [ "$ownership_ok" = 1 ]; then
    echo "$WANT_UID" > "$OWNERSHIP_MARKER" 2>/dev/null || true
    chown nestjs:nestjs "$OWNERSHIP_MARKER" 2>/dev/null || true
    echo "[entrypoint] Ownership set for uid $WANT_UID."
  else
    echo "[entrypoint] WARNING: could not take ownership -- if a secret cannot be read, this is why. Retrying next boot."
  fi
fi

# Run nginx and NestJS side by side (no process manager — supervisor pulled in
# python3/setuptools purely to run two commands, which kept surfacing unrelated
# CVEs in image scans). NestJS drops to the unprivileged nestjs user via su-exec.
nginx -g "daemon off;" &
NGINX_PID=$!

su-exec nestjs node /app/dist/main.js &
NODE_PID=$!

shutdown() {
  kill -TERM "$NGINX_PID" "$NODE_PID" 2>/dev/null
  wait
  exit 0
}
trap shutdown TERM INT

# If either process dies, tear down the other and exit non-zero so Docker's
# restart policy (restart: unless-stopped) restarts the whole container.
while kill -0 "$NGINX_PID" 2>/dev/null && kill -0 "$NODE_PID" 2>/dev/null; do
  sleep 2
done

echo "[entrypoint] nginx or nestjs exited unexpectedly — restarting container."
kill -TERM "$NGINX_PID" "$NODE_PID" 2>/dev/null
wait
exit 1
