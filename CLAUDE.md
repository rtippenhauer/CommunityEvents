# CommunityEvents — Claude Code Project Context

Community dining platform organising recurring group dinners. This repo is the
**v2.0 rewrite** of DinnerBears, a separate GitHub repo from v1 (still deployed
from the sibling checkout `../DinnerBears`).

**Never build or push `rtippenhauer/community-events:stage` or `:latest`** —
those are the live v1 deployment. This repo publishes `:v2-stage`, built by
`scripts/publish-v2-stage.sh`, and `:v2-prod`, which is **never built** —
`scripts/promote-v2-prod.sh` retags the tested `:v2-stage` digest, so
production runs the bytes that passed stage.

**Before reading a file over 300 lines, grep or Read with offset/limit; never
load whole large files into context.**

**Detail lives elsewhere and is not restated here.** `V2_PHASES.md` — per-item
history, decisions, running order, status, deferred work. `docs/REQ-TENANT-01.md`
(foundational) and `docs/REQ-{VALIDATE,CMS,CITIES,IMPORT,JOURNAL,APPS}-01.md`.
`docs/CUTOVER_PLAN.md` — cutover, v1 drift, inbound mail. Also
`docs/SECRETS.md`, `docs/TENANT_ONBOARDING.md`, `docs/DATABASE_SCHEMA.md`.

## Product model

**One deployment, one database, tenant-scoped.** A tenant is a community and is
a database row, not a container or a database. **A city is a row inside a
tenant**, not a hostname and not a subdomain. Stage and prod are the only two
environments, each with its own database.

## Stack

Angular 22 (standalone components, no NgModules; Angular Material MDC; SCSS) ·
NestJS with **Prisma 7** and Passport, global prefix `/api/v1` · MySQL (the
Unraid server behind stage and prod runs 26.10.0; local dev 9.7) · JWT +
email/password plus per-tenant Google and Facebook OAuth ·
Brevo email with Resend overflow · Web Push + VAPID · Docker Compose behind
NGINX Proxy Manager, with no public ports on api or mysql.

**Testing is Vitest everywhere** (Jest, ts-jest, Karma and Jasmine are
uninstalled): `api/` has separate unit and e2e configs, the latter driving the
Supertest suites in `api/test/`; `frontend/` uses Angular's `unit-test`
builder; `e2e/` is Playwright at the repo root.

## Branching & release

v2 items run `/v2-start <N>` → `/v2-testing <N>` → `/v2-done <N>` (branch
`v2-<N>-<slug>`, tag `v2-<N>`; only `/v2-done` touches `main`). Ad hoc work
still needs a branch — the current item's, else `bugfix-`/`chore-<slug>` —
merged by PR with a real merge commit, **never squashed**. **`package.json` is
`2.0.0`** as of the cutover build — it tracked v1's version through the rewrite
so the two deployments stayed comparable, and v1 has since moved on to 1.6.4
independently. The displayed version comes from `api/package.json` by way of
`/health`; the other two are kept in step by hand.

**Ports: see `C:\Users\rtipp\source\repos\PORTS.md`** -- one list for every
project on this machine. CommunityEvents is project 02: stage web 20025, dev
database 3020, test database 3025. **Take a new port from that file, never
pick one here** -- ports chosen ad hoc collided silently, and the e2e suite
spent three runs against another project's MySQL at 13x the duration.

**Stage is `stage.communityeventsproject.com`, container
`CommunityEvents-v2-Stage`. Run `/stage` before shelling in, deploying or
diagnosing it** — the image is Alpine with no `bash`, and the entrypoint starts
the app even when a migration fails.

## Angular conventions (STRICT)

- Standalone components only; Reactive Forms only; Signals for local state;
  functional route guards (`CanActivateFn`); each feature a lazy route group;
  an Angular Material component wherever one exists
- Typed services for all HTTP — never call `HttpClient` from a component
- **Never write a colour literal in a component** — use a `--ce-*` token, named
  for its job rather than its colour, with the matching measured `--ce-on-*`
  for text on it. Success/error tints and third-party brand colours are the
  only exceptions.
- **`core/utils/palette.ts` is the only place colours are derived, and it is
  pure** — no DOM, so the admin preview renders exactly what it writes.

## NestJS conventions (STRICT)

- One module per feature; DTOs with class-validator; guards on every protected
  route — never trust client role state. **Never expose stack traces.**
- **Prisma for all data access.** Raw SQL only where Prisma cannot express the
  statement, with a comment saying why.
- **Tenant scoping is automatic — never add a `tenant_id` filter by hand.** The
  extension injects it, nested writes and includes included. **Raw SQL is the
  exception** and carries its own predicate from `requireTenantId('<usage>')` —
  it produces no compile error when a model becomes scoped, which is where
  scoping bugs hide. **Work that crosses tenants says so**:
  `runUnscoped('<reason>', ...)`, and no context at all throws.
- **Secrets are encrypted automatically** — never call
  `encryptSecret`/`decryptSecret`; a new encrypted column goes in
  `common/crypto/encrypted-columns.ts`. **An encrypted column cannot be
  filtered, ordered, grouped or joined on** (the cipher is randomised): look
  the row up by another column and compare after.
- **A stored credential never goes back out over HTTP** — answer
  `<thing>Set: boolean`. On write, an omitted key means "leave it alone", an
  explicit null clears it.
- **A boolean DTO accepts any non-empty string as `true`**, because
  `enableImplicitConversion` coerces before validation. Where it matters, read
  the raw value with `@Transform(({ obj }) => obj.field)` so a non-boolean 400s.
- **Never compare a role with `===`** — use `hasAdminRights`/`isElevatedRole`
  from `common/utils/roles.util.ts` (mirrored in `core/utils/roles.util.ts`).
  `RolesGuard` knows `system_admin` implies `admin`, but only for route access.

## Database

`api/prisma/schema.prisma` is the single source of truth.

- **Fresh install is `migrate deploy` → `seed.js` → `bootstrap.js`, in that
  order** (`docs/NEW_INSTANCE_SETUP.md`). **`seed.ts` may only write
  tenant-independent data** — it runs before any tenant exists, so a row it
  writes to a scoped table takes the `tenant_id` sentinel and is rejected by
  the foreign key.
- **Prisma promises are lazy** — `runWithTenant(id, () => prisma.x.find())`
  builds the query in context and runs it outside. Await inside the callback.
- **Connection, field naming and DATE/TIME conversion each have a silent
  trap** — read "Prisma 7 mechanics" in `docs/DATABASE_SCHEMA.md` first.
- **No migration here is tested against populated data** by the suite — the e2e
  harness builds an empty database. Test data-moving migrations by hand.

## Multi-tenancy

**Resolution.** `TenantMiddleware` runs ahead of every route and sets
`req.tenant` — read it rather than re-resolving.

- `domain` is stored bare and lower-cased and **cannot hold a `www.` prefix**;
  use `normalizeTenantDomain` for any Host-header lookup.
- Exactly one tenant has `is_root`, enforced by a unique index on the nullable
  `root_marker`. **Write `is_root` and `root_marker` together, always.**
- A tenant-free route goes in `UNSCOPED_PATHS` — a `req.originalUrl` compare,
  because a wrong `exclude()` fails open. Inside middleware
  `GlobalExceptionFilter` does not apply and `req.path` is `/`.

**Scoping.** Enforced by
`api/src/database/prisma/tenant-scope.extension.ts` via AsyncLocalStorage.

- Scoped models are declared in `common/tenant/tenant-scoped-models.ts`,
  **exhaustive over `Prisma.ModelName` at the type level — a new model must be
  classified or the build fails.**
- **Email lookups are `findFirst`, not `findUnique`** — an address no longer
  identifies a row on its own. Compound unique keys call `requireTenantId`.
- **Links that leave the app use `baseUrlFor()`**, never `APP_URL`; pass an
  explicit tenant id inside a `runUnscoped` sweep.
- **A cron that composes per-tenant content must re-enter `runWithTenant`** —
  `runUnscoped` is for *finding* rows across tenants, never for *rendering*.
- **Deleting a community** passes three gates (never root, already suspended,
  caller retypes the domain) and the purge filters by `tenantId` explicitly.
  **Rows are not all of a community** — every purge path must also call
  `purgeTenantUploads`, outside the transaction, because the filesystem is not
  transactional. Rows go first: a rolled-back transaction that had already
  deleted files leaves a live community with every image broken.
  **System-admin actions on other communities are audited on the root tenant**,
  since `audit_log` is itself scoped.

**Uploads** (`v2-61`). A file is stored at `<category>/<tenantId>/<name>`, so
its owner survives the loss of the database row. **The tenant is in the path,
never in the URL** — a request is answered out of the asking tenant's directory,
so a cross-community link is a 404 by construction and nothing compares two ids.

- **`common/uploads/upload-categories.ts` is the registry**, and it declares
  partitioning and access as two separate things, because conflating them is how
  the original bug read. `reports` is the one unpartitioned category: the row is
  global and outlives the community that filed it.
- **There are no static mounts.** `UploadsController` is the only route that
  serves a file, and `/api/uploads/` is rewritten to `/api/v1/uploads/` for
  links already sent — `useStaticAssets` bypassed the global prefix, which is
  where the two prefixes came from. `test/utils/test-app.ts` hand-replicates
  the bootstrap, so a change there needs applying twice.
- **Never write an upload prefix as a literal** — `parseUploadUrl` and
  `storedUrlFor` are the only places the shape is known. Two live bugs came
  from hand-written prefixes, in `SetAvatarDto` and `toAnonSafeUser`.
- **A members-only file is `private, no-store` with `sendFile(..., { cacheControl: false })`**
  (`v2-71`): `sendFile`'s default let Cloudflare serve one member's photo to the
  open web for fourteen hours.

**Identity.** Roles are `non_validated`, `member`, `moderator`, `admin`,
`system_admin`, `automation`, `disabled`. `SystemAdminGuard` requires the role
**and** `req.tenant.isRoot`; `setRole` refuses to assign or remove
`system_admin`.

- **Guards key on `users.is_service_account`**, never on role (deliberately
  mutable) and never on the address. A community may hold several service
  accounts, so no guard may assume one row per community.
- A non-person account's address is `<local>@<tenant slug>.internal` — the
  **slug**, so it survives a host change. Changing what it computes without
  migrating stored rows grows a second account rather than renaming one.
- Scheduled deletion never touches an `admin`, a `system_admin` or a service
  account (`AUTO_DELETE_ELIGIBLE`). **Creating a tenant creates its first
  admin**, without which a community is a dead end — registration is
  invite-gated.

**Cookies.** The session cookie is **host-only — never set a `domain`** in
`common/utils/auth-cookie.util.ts`, or one login is valid across every tenant.
`SameSite=strict` survives the OAuth handoff; don't loosen it.

**OAuth** (REQ-TENANT-01.8/.9). Each tenant brings its own credentials and
**NULL means that provider is off** — there is no platform-wide fallback app.
**Connecting a provider is a different route from signing in with one** and
takes the user from the session, carrying the user id in the **signed** `state`,
never a query parameter. The callback branches on where it landed, never on a
stored flag.

**Configuration and secrets** (`docs/SECRETS.md`, REQ-TENANT-01.9).

- **Whose domain a community is on decides its fallbacks, and it is derived,
  never stored** (`isOnDeploymentDomain`): on a subdomain of this deployment it
  may fall back to the deployment's Google and Brevo credentials, on its own
  domain it must bring its own. The suffix match carries a dot; the root tenant
  is answered by `is_root`. **The fallback has three copies** (`BrevoService`,
  `ResendService`, `BrevoWebhookService.register`) — gate a new one too.
- **A credential never goes in `app_config`** — those rows are served to
  unauthenticated visitors. Per-community credentials live in `tenant_secrets`,
  and **the encryption key is bootstrap config, never in the database.**
- Env vars are classified in `common/config/env-classification.ts`, held to
  `.env.example` by a spec both ways — **an unclassified variable fails the
  build.**
- **The mail domain is never derived from a tenant's host**, and **a deployment
  below the apex must set `BASE_DOMAIN` to the apex** — with no MX a sender
  falls back to the A record, so replies time out instead of being refused.
  Contact addresses resolve most-specific-first through `AppConfigService`;
  blank inherits.

**Email.** `email_provider_config` is scoped, so the dispatcher groups its batch
by `tenantId`. **A provider's allowance and its template ids belong to the
ACCOUNT, not the community**, so both the local counter and the account budget
must permit a send and an inherited template id addresses the wrong library. A
community on its own domain has **no email fallback** — fatal where the OAuth
equivalent is not, since registration, verification and resets are all mail.
**A community's chain is proved by the self-test** (`v2-48`), never by mailing
members: one invite to the acting admin, whose reply is the only signal that
crosses all five legs. **Parse an inbound UID only after `unfoldIcs`** — a
CONTENT-LINE over 75 octets is folded by the sending client, which is how a
self-test reply reached stage and was filed `unknown_uid`.

**Also scoped:** `users`, `app_config`, `achievements`, `cities`, `avatar`,
`merch_config` — and an achievement's `key` is an identifier joined on in
code, not copy, so raw SQL joining the catalogue needs its own `tenant_id`
predicate. **`GLOBAL_MODELS`' category (2), "reference data `seed.ts` wrote",
is empty as of `v2-47` and is meant to stay that way** — it described when a
row is created, not who owns it, and every model in it turned out to belong to
a community. `seed.ts` now writes nothing at all.

**Time** (`v2-98`/`v2-99`/`v2-62`). **An event stores an instant**
(`events.starts_at`), never a wall-clock -- `event_date` and `event_time` are
gone. `eventDate`/`eventTime` are still the JSON keys, derived on the way out.

- **Nothing reads `tenants.timezone` or `cities.timezone` at a call site.**
  `CommunityTimeService` is the single answer, cached for 60s and invalidated
  by both write paths; `timezone.util.ts` is the pure arithmetic beside it.
  **A city's zone overrides its community's**, so a renderer that resolves one
  zone per *page* is a bug -- resolve per event, keyed on its `cityId`.
- **Never store a fixed-offset name.** `isKnownTimeZone` accepts `EST`/`MST`
  because `Intl` does; `isSelectableTimeZone` is what write paths use, and it
  takes only canonical IANA names plus `UTC`. `EST` is UTC-5 in July. Reads
  stay permissive so tightening can never make existing data unviewable.
- **Offsets are measured at the instant, never assumed**, which is why Arizona
  and Saskatchewan need no special case. `wallClockToInstant` measures twice
  on purpose -- a single pass lands an hour out near a DST transition.
- **Changing a zone asks what to do with the events already scheduled**
  (Rob, 2026-12-13): `existingEvents` is required whenever the change would
  touch one, and a request without it is refused rather than defaulted. Only
  `starts_at > now` is ever rewritten, and each row converts individually
  because a shift across a DST boundary is not a constant offset.
- **Upcoming is "starts after now minus two hours"** -- one indexable compare.

**Cities** (`v2-24`, REQ-CITIES-01). A city is a row, not a hostname — there is
no `subdomain` and reintroducing one is a regression. `city_id` is nullable
everywhere because the requirement belongs to the business layer, the only one
that knows the tenant's `feature_cities` flag.

- **A city is retired, never deleted**, so every `city_id` FK stays `NoAction`
  as a backstop. **Lookup by id must not filter `isActive`** — hiding a city
  from a chooser and hiding it from resolution are different questions, and
  conflating them blanks every select built from the row.
- **`resolveDefaultCityId` is the single answer** to which city is the default:
  the `is_default` row, falling back to the lowest **id**, never the name — a
  rename must not move it. The marker is unique per tenant on a nullable
  column, the `root_marker` pattern.
- **The toggle is asymmetric.** On backfills nulls to the default; **off writes
  only the flag.** Clearing assignments made off-then-on refile every member,
  venue and upcoming event under whichever city was restored first.
- Six tables carry `city_id`; the list is derived from the Prisma DMMF and
  `city-relations.ts` refuses to boot if a seventh appears.
