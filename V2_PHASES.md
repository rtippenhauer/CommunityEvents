# CommunityEvents v2 — Work Item Breakdown

Plays the same role `PHASES.md` plays in the old (v1) repo, scoped to the v2
rewrite (multi-tenant, Prisma) in this repo. Items are `v2-<N>`, cut via
`/v2-start <N>` — this repo doesn't continue v1's phase numbering (1–38) or
carry its phase tooling; see CLAUDE.md's intro for why.

Backlog below is seeded from `docs/REQ-TENANT-01.md`'s required build
order (data layer has to exist before there's anything to scope). Update
each item's status as `/v2-done` closes it; add new items here as later
requirements docs (REQ-TENANT-02, …) land.

## Running order (revised 2026-10-01): the DinnerBears cutover comes first

**The goal changed.** Until now the backlog ran in number order and v2-25 (the
DinnerBears import) sat deliberately last. Rob's call on 2026-10-01 is to get
DinnerBears onto CommunityEvents as soon as possible, which makes the import
the near-term objective rather than the finishing move. `docs/CUTOVER_PLAN.md`
is the full plan; this section is the ordering it implies.

**Nothing is renumbered.** Tags `v2-1` … `v2-13` exist and `v2-14` is about to,
so renumbering stopped being free — the same reason v2-9-before-v2-8 and
v2-26/27/28 are stated in prose rather than moved. **Read this section, not the
numbers, for what comes next.**

### Why the order changed: v1 is outrunning v2

This repo forked from v1 at Phase 38 / v1.5.1 on 2026-08-08. Since then v1 has
shipped Phase 39 (Muse API + Facebook RSVP sync, v1.6.0) and **five** bugfixes
(v1.6.1 through v1.6.3), all recorded in v1's
`docs/PORT_TO_COMMUNITYEVENTS.md` and none of them ported. Every further v1
phase adds to that list, so the cutover gets harder the longer it waits.

**Read that file for the list, not this one.** This section said "three
bugfixes" until 2026-10-14, when v1 was already at v1.6.3 — a restated list
goes stale invisibly, so the bugfixes now live in `v2-33` as one item and the
count here is a pointer rather than a record. Last reconciled against v1
**v1.6.3**.

Two decisions bound it:

- **v1 takes no new phases.** Phase 40 (Ban Records) was moved here as `v2-30`
  before any code was written, so it costs nothing to move. Bugfixes may still
  land in v1 — all three in 1.6.1 are "No DB changes" and a paragraph each —
  but a phase is weeks of porting.
- **The *phase* list is closed**: Phase 39 is the last one to port. This read
  "the drift list is now final at four entries", which contradicted the bullet
  above it — bugfixes were always allowed to keep landing, and two more did.
  The bugfixes are `v2-33`; what is frozen is phases.

### Pre-cutover — the critical path

| Order | Item | Why it is required |
|---|---|---|
| 1 | ~~`/v2-done 14`~~ | Done. (`v2-31` and `v2-32` have since been completed too — neither is on this path.) |
| 2 | ~~bugfix — dispatcher claim~~ | **Done and merged** (PR #25, `b06cfc3`, 2026-10-14). Stage found it was a *live* defect, not a latent one: 40 queued rows produced 57 sends on the pre-fix image, reproduced by pressing Send Now in two browser tabs. 40 → 40 after. v2-27's first half, carved out. The dispatcher had no claim step and Admin → Send Now dispatches from a request, so it could double-send *today*. See v2-27's section for what the claim settled and what is left of that item. |
| 3 | ~~**v2-33 — port v1's five bugfixes**~~ | **Done 2026-10-19** (tag `v2-33`). Every one was verified as a live defect here rather than taken on trust from v1's port doc, and all six stage checks passed. Its stage pass cost two days of inbound-mail infrastructure, not code — see that section and `docs/CUTOVER_PLAN.md`. |
| 4 | ~~**v2-34 — an inbound email log**~~ | **Done 2026-10-22** (tag `v2-34`). **Pulled forward 2026-10-20 (Rob), reversing "post-cutover".** Wanted *as an instrument for the cutover*, not as a feature: inbound mail fails silently seven ways, and the import and first production deployment are exactly when nobody can afford that. Its second job is finding multi-tenant faults we do not know about yet — a message resolving to the wrong community, or to none — while there is still time to fix them. The parity test ("does DinnerBears have it today?") says no and is **overruled here on purpose**: parity measures what members lose, and this is diagnostics for the operator during the riskiest week of the project. Ahead of v2-29 so the Muse sync writes to the log from the start rather than being retrofitted. |
| 5 | ~~**v2-29 — port Phase 39**~~ | **Done 2026-10-24** (tag `v2-29`). With v2-33 this repo is level with prod DinnerBears. Stage ran **two** communities mirroring independently, which is the clause of the definition of done a single-community run cannot test. Stage also found the cover photos missing and private venue addresses unredacted — both from hand-writing queries v1 delegated to `EventsService`, and both invisible to the suite because neither event endpoint had a test. |
| 6 | ~~**v2-24 — cities**~~ | **Done 2026-11-07** (tag `v2-24`). REQ-IMPORT-01.3 has the import switch `feature_cities` on and write each member's legacy city into `user_city_preferences`. Both are v2-24 deliverables, so the import cannot precede it. Also carries the `CitiesAdminController` gap v2-12 left open deliberately: `@Roles(ADMIN)` over a global table. |
| 7 | ~~**v2-25 — the import**~~ | **Done 2026-11-09** (tag `v2-25`). The deliverable. Dry runs against the *live* v1 database — not a copy — found three defects no fixture could have, including one that would have let an imported community mail every member it had just imported. Rehearsed end to end on stage, delete-and-re-import included. Raised `v2-47`, which now blocks item 8. |
| 8 | ~~**v2-47 — scope avatars and merch to a community**~~ | **Done 2026-11-09** (tag `v2-47`). Unblocks production. Both models scoped, emptying `GLOBAL_MODELS`' category (2). Rehearsed on stage, where the delete-and-re-import brought DinnerBears' 32 presets and its store link across for the first time — the two tables the import had never carried. |
| 9 | ~~**Production deployment**~~ | **Done 2026-11-15.** `www.communityeventsproject.com` is live on the promoted `:v2-prod` digest, root tenant bootstrapped, health reporting `database: ok` / `tenant: ok` on the commit `promote-v2-prod.sh` stamped. The encryption key is persisted in the appdata mount and backed up. `v2-48`'s setup check passed there, which is the first time any inbound calendar reply has completed the round trip on production — it took adding the zone's `calendar@` routing rule, the one piece no code could have supplied. **What remains of this item is the import itself**, which is step 8 of its own checklist and is the cutover rather than the deployment. The repo side landed 2026-11-09 on `chore-prod-deployment`: `scripts/promote-v2-prod.sh` (retags the tested `:v2-stage` digest as `:v2-prod` — it never builds, because a rebuild from the same commit is not the same image) and `docker/communityevents-v2-prod-unraid.xml` (prod port 20020, database `communityevents`, `IS_STAGE=false`). Writing the prod template found two drifts in the *stage* one, both fixed: its DB name and user said `communityevents`/`communityevents_user` while the live container has always used `communityevents_stage` for both — and `communityevents` is now production's name, so a re-add would have pointed stage at production's data. What remains is operations, not code — create the database, the appdata folders and the container, copy v1's VAPID keypair in, bootstrap, back up the key. See `docs/CUTOVER_PLAN.md` § 6. |
| 10 | ~~**v2-48 — prove a community's mail chain without mailing members**~~ | **Done 2026-11-15** (tag `v2-48`). **Unblocks the DinnerBears cutover**, which Rob had made conditional on it (2026-11-14): *"I will not cut over to dinnerbears until we can validate email without testing in prod."* An admin sends one real calendar invite to their own address and replies to it; that reply traversing Cloudflare Email Routing back to `POST /rsvp-reply` is the only signal exercising all five legs at once. Proved on stage with a real mail client, Accept then Decline. It earned its keep before shipping: the first live round trip came back `unknown_uid` because an 87-octet UID is folded by the sending client and both UID parsers ran before anything unfolded — a defect 1301 e2e cases could not see, because no test folds its own iCalendar. See that item below. |

`v2-31` (a real email log) is not a blocker but is wanted early: the current
screen is 100 rows with no search, which stops answering "did this member get
their invite" at DinnerBears' volume on about day two.

### Post-cutover — everything else

`v2-15`, `v2-16`, `v2-17`, `v2-18` … `v2-23`, `v2-26`, `v2-28`, `v2-30`,
`v2-35`, the journal track (`v2-36` … `v2-41`), and the rest of `v2-27`.
(`v2-34` was here until 2026-10-20 and is now item 4 on the path above.) Most of these are either net-new
features v1 never had, or operator tooling that matters only once somebody
other than Rob runs an instance. **None of them is a parity requirement**, which is the test for
whether something belongs on the critical path: DinnerBears runs without it
today, so going live without it is parity rather than regression.

The one that most wants pulling forward afterwards is `v2-24`'s security note —
but that closes as a side effect of item 4 above.

## v2-1 — Prisma data layer (REQ-TENANT-01.3, first half)
**Status:** Complete (2026-08-09)

Install Prisma, model `schema.prisma` against `docs/DATABASE_SCHEMA.md` as
a starting point, wire up `PrismaService` in place of `TypeOrmModule`,
remove TypeORM entities/decorators and `@nestjs/typeorm` once everything
compiles against Prisma. Confirm end-to-end (app boots, existing queries
run) before moving on. Tenant-scoping extension is deliberately **not**
part of this item — see v2-5.

**Definition of done:** TypeORM fully removed; Prisma is the only
data-access layer; app boots and existing queries run against it.

**Outcome:** met in full. All 36 services converted, the 37 entity files
deleted and `typeorm`/`@nestjs/typeorm` uninstalled. `events` and `auth` were
briefly deferred to `v2-2` on the grounds that they hold the most
authorization logic and there were no tests to catch a regression; that call
was reversed and both were converted here, so the item closes against its
original definition.

Verified on stage: `prisma migrate deploy` -> `seed.js` -> `bootstrap.js` on a
blank database, app serving. **Not** verified: anything behind authentication,
since the item ships with no test coverage — which is exactly what `v2-2`
addresses next.

## v2-2 — Testing stack swap (REQ-TENANT-01.6)
**Status:** Complete (2026-08-11)

Replace Jest (`api/`) and Karma/Jasmine (`frontend/`) with Vitest across
both workspaces, keep Supertest for API integration tests, and scaffold
Playwright for e2e. Port the inherited suites rather than dropping them; any
suite too tied to Jest/Karma internals to port cheaply gets called out
explicitly instead of silently deleted. Sequenced here — immediately after
the Prisma swap, before any tenant feature work — because it's the same kind
of foundational tooling replacement, and doing it now means all tenant code
is written under the target stack from its first line.

**Definition of done:** Jest and Karma/Jasmine fully removed; Vitest is the
only test runner; Playwright wired up with a passing smoke spec; inherited
suites pass under Vitest or their removal is explicitly noted.

**Outcome:** met in full, and no inherited suite was dropped. Final counts:
API unit 76 (was 11), API integration 623 across 28 files, frontend 91,
Playwright 2. The frontend runs on Angular 22's own `@angular/build:unit-test`
builder with `runner: "vitest"` rather than a hand-rolled Vite config.

The item turned out to be worth more than the tooling swap. `v2-1` had left
all 28 e2e specs uncompilable, so nothing had exercised the Prisma conversion;
restoring them became the retrospective verification that item never got, and
surfaced four real defects already live on `v2-stage`:

- raw `$queryRaw` results hand integer columns back as **BigInt**, which broke
  the leaderboard, the member directory, the ratings list, the invite backfill
  and the reservation sweep — either inside Prisma or inside `JSON.stringify`
- `PATCH /admin/points/:id/remove` threw P2025 where TypeORM's `delete()`
  had no-opped
- the admin audit log's user search filtered on a relation that does not exist
- `events.event_date`/`event_time` were serialised as ISO timestamps instead of
  the date-only/time-only strings the client parses, so events displayed a day
  early and the new-event form defaulted to a nonsense time

A fifth, `import * as sanitizeHtml` being called as a function, only ever
worked because tsc emits CommonJS; it threw the moment the code ran as real
ESM under Vitest.

Each fix carries a regression test, verified to fail against the unfixed code.
The suite had passed 620/620 while the event date format was wrong, because
nothing asserted the shape of those two fields — which is the argument for the
unit leg this item also filled in.

## v2-3 — Tenants table (REQ-TENANT-01.1)
**Status:** Complete (2026-08-12)

Add the `tenants` table and seed the root tenant, now that Prisma is the
working data layer.

**Definition of done:** `tenants` table exists with root tenant seeded on
first run.

**Outcome:** met. The table carries the columns REQ-TENANT-01.1 lists plus the
four reserved OAuth credential columns; the root tenant is created by
`bootstrap.ts`, not `seed.ts`, because its domain is deployment-specific.

Three decisions worth carrying forward:

- **"Exactly one root" is a database constraint, not a convention.** MySQL has
  no partial unique index, but it permits repeated NULLs in a unique one, so
  `root_marker` is `true` on the root tenant and NULL elsewhere. Verified
  against MySQL directly before relying on it. A second root tenant would mean
  a second system admin.
- **`domain` cannot physically hold a `www.` prefix.** `normalizeTenantDomain`
  strips it on the way in, and v2-4's Host-header middleware calls the same
  function, so seeding and resolution cannot drift.
- **The root domain defaults to `APP_URL`** rather than requiring
  `ROOT_TENANT_URL`, so stage and prod still differ by one value. `IS_STAGE`
  was considered and rejected: it is a behavioural flag, and deriving a
  hostname from it would hardcode a `stage.` prefix convention while coupling
  stage's identity to production's apex — the exact thing REQ-TENANT-01.7 says
  stage is not.

Known gap for v2-4: a database that has been migrated and seeded but not
bootstrapped has no tenant at all. Domain resolution should fail loudly on
that rather than 404 every request.

Also fixed here, found by the e2e suite hanging rather than failing: five
unguarded `prisma.update()` calls in scheduled tasks, a fourth instance of the
v2-1 P2025 family (TypeORM's `update()` no-opped on a missing row; Prisma's
throws). In a cron there is no request to surface that on, so it became an
unhandled rejection.

## v2-4 — Domain resolution middleware (REQ-TENANT-01.2)
**Status:** Complete (2026-08-14)

NestJS middleware resolving `tenant_id` from `Host` header, built against
the now-existing tenants table.

**Definition of done:** Domain resolution middleware correctly resolves
tenant from `Host` header for root domain, `www.` variant, and returns 404
for unrecognized domains.

**Outcome:** met. `TenantMiddleware` runs ahead of every route and attaches the
resolved tenant to the request; `TenantResolutionService` does the lookup
behind a short-TTL in-memory cache. Lookups go through `normalizeTenantDomain`,
the same function bootstrap uses to write the root tenant's domain, so the
`www.`/bare equivalence holds by construction rather than by both sides
remembering to strip the prefix.

Three outcomes are deliberately distinguished rather than collapsed into one
404 — the distinction is the whole value, since all three look identical to a
visitor and mean completely different things to whoever has to fix them:

- unrecognized host -> 404 `TENANT_NOT_FOUND`
- no tenants at all -> 503 `TENANT_NOT_CONFIGURED` plus a loud log. This closes
  the gap v2-3 flagged: a database migrated and seeded but never bootstrapped
  would otherwise 404 every request and look like a DNS mistake rather than an
  unfinished install.
- suspended tenant -> 503 `TENANT_SUSPENDED`. Not in the Definition of Done,
  but `status` existed with nothing reading it and serving a suspended tenant
  normally was the only worse option.

Health is exempt and always answers, reporting the outcome in a new `tenant`
field. An unrecognized host leaves `status: ok` — the app is fine, the address
is wrong — while an unbootstrapped deployment is `degraded`, since nothing else
reports it. This earned itself immediately: stage came up `tenant:
"unrecognized"` on first deploy, and one curl identified a root-tenant row
still holding the pre-move `communityevents.rtippenhauer.com` domain.

Two things only a real HTTP stack revealed, both worth remembering:

- **Nest mounts module middleware at a path, and Express strips the mount path
  from `req.url`/`req.path`.** Under `forRoutes('{*splat}')` every request
  reports its path as `/`, so the health exemption silently matched nothing.
  `req.originalUrl` is the only field that survives mounting intact. The unit
  spec now builds fake requests the way Express really presents them, so it
  cannot pass while reality fails.
- **Middleware cannot rely on `GlobalExceptionFilter`.** A filter registered
  with `useGlobalFilters()` wraps route handlers; an exception thrown in
  middleware unwinds to Express's own handler, which keeps the status but
  replaces the body with stock HTML. The `reason` is what the frontend reads to
  choose the holding page, so the middleware writes its body directly.

The cache keys on an attacker-controlled `Host` header, so it caches negative
results (or unknown hosts are a database query each) and is bounded at 500
entries (or it grows without limit).

Frontend half: nginx serves the Angular app and knows nothing about tenants —
it only proxies `/api` — so an unrecognized host still gets the SPA shell and
simply cannot load any data. A `tenantInterceptor` watches every failed
response for those `reason` values and records them, and `AppComponent` swaps
the entire shell for a self-contained holding page. Deliberately unbranded:
branding is per-tenant runtime config, and on a host with no tenant there is
nothing to read it from. This is the holding page, not the marketing one — v2-10
replaces what it says, not how it is triggered.

`truncateAllTables` now re-seeds the tenant ordinary requests resolve against,
with a pinned id so a cached resolution still describes the row that exists
after a truncate. Without it all 28 inherited suites would have been running
against a deployment with no tenants.

**Follow-up for whoever next touches deployment:** `bootstrap.ts` writes the
root tenant with `ON DUPLICATE KEY UPDATE domain = VALUES(domain)`, so it
overwrites the domain from `APP_URL` on every run. That self-heals a wrong
domain, but it also means a stale `APP_URL` silently reverts a manual fix.

## v2-5 — Tenant-scoping Prisma Client Extension (REQ-TENANT-01.3, second half)
**Status:** Complete (2026-08-14)

Add once v2-1 and v2-3 are both confirmed working — easier to verify
scoping against a known-good baseline than to build both at once.

**Definition of done:** Tenant-scoping Prisma extension verified via
integration test (cross-tenant data leakage impossible even with colliding
IDs).

**Outcome:** met. `tenant_id` on 27 transactional models, 12 left global, with
the split declared once in `tenant-scoped-models.ts` and made exhaustive over
`Prisma.ModelName` at the type level — adding a model without classifying it
does not compile. The extension injects the filter on reads, creates and
destructive writes, and walks nested writes, nested `include`/`select`,
relation counts and `connect` off the DMMF, because a query can reach tenant
data without naming a scoped model at the top level. Tenant travels by
AsyncLocalStorage from `TenantMiddleware`; the extended client is bound to the
`PrismaService` token, so all 40 injection sites were untouched and the
unscoped client is not reachable.

Verified by `test/tenant-isolation.e2e-spec.ts` — two tenants on one client,
asserted at the Prisma level and over HTTP on two hosts, with fixtures
interleaved so neither tenant owns a contiguous id range (a missing filter
would return the wrong tenant's row rather than nothing, so the negative
assertions cannot pass vacuously). Suite totals: unit 146, e2e 670 across 31
files.

Five things worth carrying forward:

- **Fails closed in three independent ways.** No context throws; `tenant_id`
  carries a sentinel `DEFAULT 0` the foreign key rejects, so anything escaping
  the extension dies at the database rather than writing an orphan; and the
  four `@Cron` sweeps carry explicit `runUnscoped('<reason>')` waivers.
- **The extension cannot see raw SQL**, which Prisma does not route through
  extensions. All raw statements in service code were audited: 14 gained a
  predicate, 4 are documented as not needing one.
- **Prisma promises are lazy**, so `runWithTenant(id, () => prisma.x.find())`
  builds the query inside the context and runs it outside. Production call
  shapes are safe; it bit the test helpers. Documented on `runWithTenant`.
- **Prisma rejects `where` on a to-one `include`** outright, so only to-many
  relations can be filtered; to-one hops rely on the foreign key instead.
- **Vitest runs every hook and test body in a sibling async context**, so
  neither `run()` nor `enterWith()` from a setup file reaches an `it()`. Hence
  the NODE_ENV-gated test fallback rather than editing 28 spec files.

Also fixed here: `member_achievements` and `member_points` keyed their unique
indexes on globally-unique ids, so one community granting a member an
achievement permanently blocked another from doing the same. And a regression
this item introduced — `HardDeleteTask`'s audit write began failing the new
foreign key, silently, because the task catches its own errors; system audit
entries are now attributed to the root tenant.

Beyond the Definition of Done, this item also carries operator tooling added
for testing it: `provision-tenant.ts`, `seed-test-data.ts` and a conditional
`deploy-provision.ts` that makes seeding and bootstrapping safe to run
unattended on every container start.

**Not verified on stage.** `/v2-testing` was deliberately skipped: the item's
central property needs two tenants to observe, and tenant-scoped login (v2-6)
has to land before a second tenant on stage is testable. Its *regression*
surface — the 14 hand-edited raw SQL statements behind the member directory,
leaderboard, ratings and account deletion — is therefore unexercised outside
CI, and should be part of whatever stage pass v2-6 gets.

**Known gap this item deliberately leaves open — `users` is still global.**
Agreed with Rob 2026-08-13 when the item was scoped. 27 transactional models
gained `tenant_id`; `users` did not, because REQ-TENANT-01.5 (per-tenant email
uniqueness, auth resolving within the requesting tenant) is v2-6's stated
Definition of Done, and because `seed.ts` writes the automation account before
`bootstrap.ts` has created any tenant to attach it to. Until v2-6 lands:

- **Any account can authenticate against any tenant.** `AuthService` finds the
  user by email against the global `users` table, so a member of one community
  can log in at another's host and be issued a valid session there. That is the
  hole, and REQ-TENANT-01.5 is what closes it.

  A *session* does not carry across tenants, though — which is worth knowing
  before anyone designs around the gap being wider than it is. `JwtStrategy`
  validates by looking the `jti` up in `login_sessions`, and that table is
  tenant-scoped as of v2-5, so a cookie issued by one tenant produces a 401 on
  another rather than an authenticated request. Scoping that table bought this
  incidentally; it was not designed as an auth control and should not be relied
  on as one.
- Member-facing lists that anchor on `users` (the directory, the leaderboard)
  span tenants, even though each row's *scoped* data — points, achievements,
  linked providers — is filtered correctly.
- `notification_preferences.user_id` and `oauth_accounts (provider,
  provider_id)` are still globally unique, so a member can hold either in only
  one tenant. `member_achievements` and `member_points` had the same problem and
  were fixed here (their unique keys now include `tenant_id`), because both key
  off globally-unique ids and a write in one tenant would otherwise block
  another's; the two above were left alone as they are auth-shaped and belong
  with the rest of v2-6.

Anything seeded before bootstrap runs is global for the same ordering reason:
`cities`, `app_config`, `avatar`, `achievements`, `email_provider_config`,
`merch_config`. Reordering the install is v2-6's bootstrap/runtime-config split.

## v2-6 — Bootstrap/runtime config split + user tenant scoping (REQ-TENANT-01.4, REQ-TENANT-01.5)
**Status:** Complete (2026-08-19)

Last, since both depend on tenants existing and domain resolution working.

Confirmed with Rob 2026-08-14, after v2-5 landed with `users` still global:
**users cannot stay global — login must resolve against the tenant that owns
the URL it was submitted to.** That was already REQ-TENANT-01.5's intent; it is
recorded here because it is now also what blocks testing. A second tenant on
stage is not meaningfully testable until it lands.

Surveyed before starting, so the size is known rather than discovered:

- **109** `prisma.users.*` call sites; **14** lookups keyed on email across 9
  files. Making email unique per tenant breaks every
  `findUnique({ where: { email } })` at compile time, which turns the audit
  into a checklist rather than a hunt.
- **`ReleaseNotesImporterService` queries `users` from
  `onApplicationBootstrap`** — at startup, with no request and so no tenant
  context. The moment `users` is scoped this throws on every boot. Fail-closed
  working as designed, but it needs a waiver or root-tenant attribution the way
  `AuditService` got one. Left unhandled it is a restart loop on stage.
- **Install ordering has to change.** `seed.ts` writes the automation account
  from `users.json` before any tenant exists. Moving it into `bootstrap.ts` is
  the cleanest fix — bootstrap already creates the tenant *before* the admin, so
  the ordering is right there.
- **`oauth_accounts`** needs `(tenant_id, provider, provider_id)`, or one Google
  account can only ever link in a single community.
- `notification_preferences.user_id` becomes correct for free once a user
  belongs to exactly one tenant.
- The v1 cookie-scoping design note (see the end of this file's CLAUDE.md
  counterpart) belongs to this item's auth work.

Per-tenant OAuth *credentials* are explicitly **not** here — that is v2-8,
gated behind v2-7's encryption. Until then OAuth keeps using the platform env
credentials while resolving the user within the tenant, so stage does not
regress.

**Definition of done:** `users.tenant_id` enforced; duplicate email allowed
across tenants, blocked within a tenant; bootstrap config trimmed to
`DB_MODE`/DB connection/`ROOT_TENANT_URL`; `app_config` made tenant-aware.

### Landed so far in v2-6

**Boot-time landmine defused.** `ReleaseNotesImporterService` now resolves the
root tenant and looks the automation account up inside `runWithTenant`, so the
lookup keeps working the moment `users` becomes scoped. Root-tenant attribution
rather than a `runUnscoped` waiver: with email uniqueness becoming per-tenant,
an unscoped `findFirst` on the automation address would return whichever
tenant's account the engine reached first. A database that is migrated and
seeded but never bootstrapped logs and skips instead of failing the boot.

**Service accounts** (`users.is_service_account`, added 2026-08-15 with Rob).
Every tenant gets exactly one non-human account. Decided together: a column
rather than a check on the role or the fixed automation email, because both of
those move -- the role is deliberately mutable and the email is branding v2-9
rewrites.

They cannot be removed (ban, force-ban, admin delete, self-delete and the
hard-delete cron all refuse them) and are hidden from the member directory and
the leaderboard. The protection that mattered was the **inactivity sweep**,
which soft-deletes any ACTIVE account idle over 120 days and hard-deletes it 30
days later: a service account drifts into that window by design, and losing the
row would orphan every audit and release-notes FK pointing at it.

**`disabled` role.** No privileges at all -- RolesGuard is an allowlist, so it
matches no `@Roles()`. This is what non-root tenants' service accounts hold.
Rob's call, and it closes an escalation path: `setRole` deliberately permits
promoting an `automation` account to admin, so an `automation`-role account on
every tenant would have handed each tenant admin a route to admin.

**`system_admin` role + tenant management** (asked for 2026-08-15). Operator of
the deployment rather than of one community. `SystemAdminGuard` requires the
role **and** `req.tenant.isRoot`, so a `system_admin` row appearing on an
ordinary tenant grants nothing -- the host is not something a tenant admin can
change. `setRole` refuses to assign or remove the role at all.

`GET/POST/PATCH /api/v1/system/tenants` plus `/admin/tenants` in the UI. Four
rules the service enforces, all lockout- or escalation-shaped: no route can
create a root tenant; the root tenant cannot be suspended (middleware would 503
the request that would undo it); its domain cannot be changed here (bootstrap
rewrites it from `ROOT_TENANT_URL` each run, and the admin is browsing on it);
and there is no delete at all, since removing a tenant means removing every row
of the 27 scoped models referencing it.

Two things worth not re-deriving:

- **A role that implies another role leaks past the guard.** `RolesGuard` gained
  a one-level hierarchy (`system_admin` -> `admin`) to avoid editing ~50
  `@Roles(ADMIN)` sites whose failure mode would have been silent. But the guard
  only decides whether a request reaches a handler: ~25 in-code
  `role === UserRole.ADMIN` comparisons and ~20 more in the frontend ask the
  question again, and none of them knew about the hierarchy. Both sides now go
  through `hasAdminRights`/`isElevatedRole` helpers. The frontend copy is
  deliberately parallel rather than shared -- it types `role` as a plain string
  off the wire, so a mismatch is behaviour, not a compile error.
- **`err.meta.target` does not exist on a P2002 under `@prisma/adapter-mariadb`.**
  The constraint arrives at `meta.driverAdapterError.cause.constraint.index`.
  Matching on the index names pinned by `@unique(map:)` is what makes
  "that domain is taken" distinguishable from "that slug is taken".

**Automated deletion cannot reach a protected account** (agreed with Rob
2026-08-15). Every interactive delete path already refused admins and service
accounts; the scheduled sweeps did not, which made them the one actor that could
remove an admin with no confirmation and nobody watching. `inactivityCheck`
soft-deletes anything idle past 120 days and hard-deletes it 30 days later, so
the realistic loss was never the service account -- it was an operator who runs
a quiet community by email for four months and never signs in. `admin`,
`system_admin` and service accounts are now excluded from both deletion stages
(`AUTO_DELETE_ELIGIBLE`), while admins still receive the 60- and 90-day nudges:
being reminded is the point, being deleted on a timer is not.

**The schema change landed 2026-08-15.** `users` and `app_config` are scoped,
email is unique per tenant, `oauth_accounts` is re-keyed on
`(tenant_id, provider, provider_id)`. The two deferred items came with it:
bootstrap creates its first admin as `system_admin`, and every tenant gets its
service account (root `automation`, others `disabled`) from bootstrap,
provision-tenant or the create endpoint.

**Install ordering changed, because it had to.** `seed.ts` runs before any
tenant exists, so anything it writes to a scoped table takes the `tenant_id`
sentinel and is rejected by the foreign key. The `app_config` defaults and the
automation account moved to `bootstrap.ts`, which creates the tenant first.
Verified end to end against a fresh database: `migrate` -> `seed` ->
`bootstrap` yields a root tenant, a system admin, a service account and 31
scoped config rows; `provision-tenant` then adds a second tenant whose service
account holds the *same address* with role `disabled`.

Three things worth not re-deriving:

- **The compiler audited half the work and none of the risky half.** The 17
  compile errors were all "email no longer identifies a row", mostly
  `findUnique` -> `findFirst` so the extension injects the tenant instead of the
  caller naming it. The 11 raw SQL statements touching `users` produced no error
  at all, because Prisma does not route raw SQL through extensions -- those were
  the actual leak surface, and four of them (leaderboard, member directory, two
  achievement backfills) carried comments from earlier items saying they could
  not be filtered until `users` had a `tenant_id`.
- **Compound unique keys are the one place a service names the tenant.**
  `app_config`'s upserts cannot use the extension: Prisma spells a compound key
  as a single nested object it will not merge a separate `tenantId` into. Those
  use `requireTenantId`, the same escape hatch raw SQL uses.
- **Importing anything from a script runs the script.** `provision-tenant.ts`
  imported `createServiceAccount` from `bootstrap.ts`, and both call `main()` at
  the bottom of the file -- provisioning a tenant died on a missing
  `INSTANCE_CITY_NAME` it has no business needing. Anything shared between two
  entry points has to live outside both.

Two behaviour decisions taken here rather than discovered later: the Brevo
webhook updates **every** tenant's row for an address under an explicit
`runUnscoped` waiver (deliverability is a property of the address, the same
reason `email_suppressions` is global), and `automationLogin` requires both the
requesting tenant's account *and* role `automation`, so the single platform-wide
`CLAUDE_AUTOMATION_SECRET` cannot mint a session on a community the operator
does not run.

**Tenant-aware links, found during the v2-6 stage pass** (2026-08-16). Rob
asked whether email tokens were tenant-scoped. The *lookups* were — they go
through `findFirst` on `users`, so the extension injects the tenant. The
*links* were not: all 26 sites that build a user-facing URL read the single
`APP_URL` env var, so a member of a non-root tenant received a link to the root
host, where the scoped token lookup found nothing.

The scoping is what turned this from cosmetic into blocking. While `users` was
global the lookup succeeded whatever host you landed on; afterwards a
non-root tenant could not verify an address, reset a password or redeem an
invite at all — so it could not onboard a single real member, which is the
thing v2-6 exists to make testable.

`TenantResolutionService.baseUrlFor()` resolves a tenant's base URL (cached,
invalidated with the resolution cache, scheme from `APP_URL` since TLS is a
property of the deployment). All 26 sites converted.

Two things that were not find-and-replace:

- **The seats-reminder sweep was rendering with the wrong tenant's branding.**
  It runs under `runUnscoped` to find events across tenants, then composed each
  email in that same context — and `getEmailBrand` reads `app_config`, which
  v2-6 had just scoped, so `findFirst` returned whichever tenant the engine
  reached first. Fixed by re-entering `runWithTenant(event.tenantId)` around the
  loop body rather than threading an id through every helper, so later reads are
  correct too. **The general rule: `runUnscoped` is right for finding rows
  across tenants and wrong for rendering anything.**
- **The frontend redirected "unknown" hosts to `APP_URL`.** A v1 safety net for
  typo'd DNS, it would have bounced a legitimate tenant off its own site
  whenever that host was not also a city subdomain. Removed: the server already
  answers that question, and answers it better — an unrecognized host gets 404
  `TENANT_NOT_FOUND` and the holding page rather than a silent redirect into
  another community.

**Found by the first real two-tenant test on stage** (2026-08-16). Rob created a
second community at `stage.rtippenhauer.com`; it resolved and served correctly,
and then turned out to be a dead end.

- **A new community had no way in.** Creating a tenant made the tenant row and
  its `disabled` service account and nothing else. Registration requires an
  invite, invites must be issued by an existing member of that tenant, and the
  only "first user becomes admin" path is `ADMIN_EMAIL` + Google OAuth, which is
  single-host until v2-8. Tenant creation now takes the first admin's name,
  email and password and creates an active admin on the new community, the same
  way `bootstrap.ts` does for the root tenant. The fields are create-only:
  editing a community must not mint a second admin.
- **Not being able to sign in to tenant 2 with the root tenant's account is
  correct** and is the property v2-6 exists to produce. Recorded because it
  looks like a bug from the outside.
- **`automationLogin` had a regression of this item's own making.** It required
  the account to hold role `automation`, which broke the documented workflow of
  flipping that account up to `admin` to browse role-gated pages — the flip made
  automation login start refusing. It now keys on `is_service_account` plus the
  account's tenant being root, which is the rule the rest of v2-6 follows: never
  key on the role, because the role is the one property guaranteed to move.
- **`system_admin` is assignable from the UI for the root tenant's service
  account only** (agreed with Rob for live testing). A human still cannot be
  promoted; bootstrap creates the first system admin and any further one is a
  database edit. **Expected to revert to database-only before production** —
  when that happens, delete the block in `admin.service.setRole` and the
  role-picker entry in `member-profile.component.ts`; nothing else depends on it.
- **express-session is gone.** It printed a MemoryStore production warning on
  every boot while doing nothing: `GoogleStrategy` never sets `state: true`, so
  `passport-oauth2` selects its `NullStore` (empty `store`/`verify`) and never
  touches `req.session`, and nothing else in the application read it. Worth
  knowing that `NullStore.verify()` returns true unconditionally, so the OAuth
  `state` was *already* unverified — the open-redirect guard stands in for it
  until REQ-TENANT-01.8's signed state lands in v2-8.
  The package is uninstalled and `SESSION_SECRET` is gone from
  `test/setup-env.ts`, `docs/NEW_INSTANCE_SETUP.md` and the Unraid template;
  nothing reads it, so an existing `.env` can keep or drop it freely.
  `test/utils/test-app.ts` mounted its own copy and no longer does, so the test
  app still matches `main.ts` middleware for middleware.

### Bootstrap vs. runtime config (REQ-TENANT-01.4), 2026-08-16

The requirement is one sentence -- bootstrap config shrinks to the database
connection plus `ROOT_TENANT_URL`, everything else becomes tenant-aware runtime
config -- and the work turned out to be mostly *deciding*, not moving. Which of
the operator-settable variables is which was written down nowhere, so the answer
was being re-derived from `.env.example` comments each time it came up.

**The classification is now declared once**, in
`api/src/common/config/env-classification.ts`, one entry per variable with the
reasoning: `bootstrap`, `install`, `deployment`, `runtime`, or
`secret-pending-v2-7`. `env-classification.spec.ts` holds it to `.env.example`
in both directions -- a variable added to the sample env without a
classification fails, and a classification whose variable no longer exists
anywhere fails too. Same property as `tenant-scoped-models.ts`: you cannot add
one without saying which kind it is.

Three things fell out of writing it:

- **Bootstrap config was already small** -- eleven variables, all of them
  genuinely unable to live in the database, because they are how the process
  reaches the database or finds the root tenant in it. `JWT_SECRET` is in the
  list for a reason worth stating: verifying a session token happens *before*
  the request is scoped, so a per-tenant signing key could not be told apart
  from a forgery until after the tenant had been read out of the token.
- **`DB_MODE` does not exist.** REQ-TENANT-01.4 names it as bootstrap config and
  nothing ever implemented it; the `tenants.db_mode` *column* is the reserved
  shared/dedicated marker from REQ-TENANT-01.1 and is a different thing. Left
  unimplemented rather than invented, since nothing reads either one yet.
- **Seventeen variables were documented nowhere** -- not in `.env.example`, not
  in the setup guide, not in the Unraid template. `AUTO_PROVISION` was one of
  them, which is why the first stage install needed Rob to be told about it out
  of band. They are all in `.env.example` now, grouped by class.

**What actually moved: contact identity.** The addresses a community puts on
outbound mail and calendar entries (`hello@`, `calendar@`, `noreply@`) were
derived from one deployment-wide `BASE_DOMAIN`, so a second community signed its
.ics files with the first one's address. Four new `app_config` keys --
`mail_domain`, `contact_support_email`, `contact_calendar_email`,
`contact_event_email` -- make them per-community, editable in Site Settings.

Resolution is most-specific-first: the community's explicit address, else a
derivation from the community's own mail domain, else the deployment env var,
else a derivation from the deployment's domain. **Step two sits above step
three deliberately** -- a community that named its own mail domain has said
something more specific than the deployment default. Everything defaults to
blank, so an install that never opens the page behaves byte-identically; that
matters because these are the reply-to on real mail.

**The mail domain is NOT derived from the tenant's own host**, which is the trap
worth not re-discovering. A tenant is a web host and tenants below the apex are
subdomains, and `dayton.example.com` normally publishes no MX record -- deriving
`hello@dayton.example.com` would produce an address that bounces silently. It is
the same failure the `www.` strip in `instance-contact.ts` already guards, one
level down. A community whose subdomain really does take mail says so
explicitly.

**The mail domain is asked for when the community is created**, not only in
Settings afterwards. Rob's point (2026-08-16): the operator creating a community
is the only person who knows the DNS behind it, and the field is useless to the
one person who cannot see it. `CreateTenantDto.mailDomain` writes an ordinary
`mail_domain` row on the new tenant -- the same setting its own admin sees
later, not a second place the value lives. Blank stays unwritten, because blank
means "inherit" and that is resolved at read time.

The dialog **suggests** the deployment's own mail domain when the new community
sits beneath it -- `dayton.communityeventsproject.com` gets
`communityeventsproject.com` prefilled, which is the starter case and a domain
whose mail already works. It suggests nothing for a community on its own apex:
prefilling `daytonfood.org` would be asserting that it accepts mail, which the
app cannot know, and a confidently wrong guess here is the expensive kind
because the failure is silent. The suggestion also never overwrites a value the
operator has touched, including one they deliberately cleared.

**What deliberately did not move: every credential.** `app_config` has no
encryption at rest -- building that is `v2-7`, and CLAUDE.md already forbids
writing the reserved `tenants` OAuth secret columns before it lands. Fifteen
variables are marked `secret-pending-v2-7` and a test asserts the list, so
moving one into runtime config has to be a deliberate edit rather than a
plausible-looking commit. The mail *identity* (`BREVO_FROM_*` and friends) is
held back with them on purpose: it lives in the same global
`email_provider_config` row as the API key, a provider rejects a From address on
a domain it has not verified, and every cron send path would need auditing for
tenant context first.

### Managing a community from outside it, 2026-08-17

Rob, testing the tenant screens: the first admin is only created with a new
community, the mail domain is only editable from inside one, and there is no way
to delete a community at all. All three are the same gap seen from different
sides -- a system admin holds no account in the communities they administer, and
those communities' admin screens live on their own hosts behind a session for
them. A community whose admin left, forgot their password, or was never created
was permanently unreachable, and the only lever left was suspending the whole
thing.

**Also fixed here: the edit dialog was visually broken.** Its multi-line
`mat-hint`s overflowed a fixed-height subscript area and rendered on top of the
next control -- the Slug field had the domain hint printed through it. The fix
is `subscriptSizing="dynamic"` on every form field, which the settings screens
already used. Worth noting because the dialog was shipped and reviewed twice
without it being spotted in code.

**Mail domain is now editable on edit, not just create.** Deliberately the same
`mail_domain` app_config row its own admin edits -- one setting with two doors
onto it, not two settings that can disagree. Blank clears the row rather than
storing an empty string, because "no row" is what AppConfigService reads as
"inherit the deployment's", and the suggestion never fires in edit mode where it
would silently rewrite a stored value.

**Per-community user management** (`/api/v1/system/tenants/:id/users`): list,
add, change role, suspend/restore, set password. It refuses to touch a service
account or a system admin, and cannot grant `system_admin` -- the same rule
`admin.service.setRole` enforces, because a screen that manages one community
must not be one dropdown away from operating all of them. A user id from another
community is simply not found: the tenant id comes from the route and the
extension filters on it.

**Delete passes three gates**, chosen with Rob over a one-step confirm: never
the root tenant, the community must *already* be suspended, and the caller
retypes its domain. Suspending is instant and reversible and stays the ordinary
way to take a community offline, so making it a prerequisite costs nothing and
separates "take it down" from "destroy it" in time as well as in intent.

Two implementation notes worth keeping:

- **The purge filters by `tenantId` explicitly**, which is the one place in this
  codebase that should ignore the "never write a tenant filter by hand" rule.
  Everywhere else a missing filter returns nothing; here a `deleteMany({})` that
  lost its filter empties every community, and a `$transaction` client is not
  somewhere to bet on a client extension being applied. The filter is written
  where it can be read.
- **Order does not matter, and the RESTRICT keys are the safety net.** Every
  foreign key among the 29 scoped tables is `ON DELETE CASCADE`, so parents and
  children can go in any order; only the `tenant_id` keys are `RESTRICT`, which
  makes the final `tenants.delete()` fail loudly rather than orphan rows if the
  model list ever misses a table. Nothing needed a schema change.

Audit entries for all of this are written against the **root** tenant, not the
community acted on. `audit_log` is scoped, so a delete would take its own record
with it, and the rest would hand a community's admin an edit history of the
operator.

## Deferred: self-service tenants and trial mode

Rob, 2026-08-16, while testing the first second community. Two follow-ons to the
tenant work, both deliberately out of v2-6:

**The first admin should eventually arrive by invitation, not by password.**
Tenant creation currently asks the operator for a password and hands it over,
which is what unblocked testing. The better shape is a one-time setup link the
new operator uses to set their own credentials — no password handling in
between. It depends on the tenant-aware link work (landed) and on email being
configured, and it overlaps heavily with the setup wizard, so it belongs with
**v2-14** rather than as its own item.

**Self-service tenant creation with a trial tier.** Anyone can create a
community and try it, bounded by caps — on the order of 2-5 users and a small
number of locations and events — with the system admin able to move a tenant off
trial onto whatever tier exists if a paid version happens. Needs a tier concept
on `tenants` (the reserved `db_mode` column is a precedent for how that gets
added), enforcement at the point of creating users/locations/events, and a
public signup flow that is not the existing invite-gated one. Sizeable and
product-shaped rather than infrastructure-shaped; number it once the tenant
foundation is finished and the branding/demo block has settled.

### Still outstanding in v2-6

- ~~Cookie scoping~~ **done 2026-08-15.** The session cookie is host-only, so a
  login belongs to the tenant host that issued it. Also fixed on the way: login
  clears the pre-v2-6 domain-scoped cookie (a Set-Cookie on one scope does not
  overwrite another, so it would have outlived the change by a week still shared
  across tenants), self-delete cleared options that never matched what login
  set, and the OAuth redirect host is checked against the tenant registry rather
  than "under BASE_DOMAIN". Google OAuth is now single-host until v2-8's
  REQ-TENANT-01.8 handoff; email/password is unaffected.
- ~~Bootstrap/runtime config split (REQ-TENANT-01.4)~~ **done 2026-08-16.** See
  below.
- ~~Stage verification~~ **closed 2026-08-19.** Ran across several stage
  deploys rather than as one pass at the end, and it is what found most of this
  item's real defects: a newly created community with no way in, an adminless
  community that could not be recovered, no way to delete one, a dialog whose
  hints rendered on top of the fields beneath them, and two pieces of reasoning
  of mine that did not survive Rob checking them (see the service-account
  entries above).

  **Not separately re-verified: v2-5's raw SQL surface** -- the 14 hand-edited
  statements that were deferred to this item's stage pass. Rob closed the item
  with that outstanding, having been told twice. It is the one part of the
  codebase the scoping extension does not cover, so a missing predicate produces
  no compile error and no test failure: the member directory, points leaderboard,
  achievements and the three ratings queries are where to look first if a
  cross-community leak ever surfaces.

---

All six items together close out `docs/REQ-TENANT-01.md`. All new v2 code
is covered by Vitest (unit/integration via Supertest) per that doc's
testing requirements — Playwright e2e is exercised implicitly once tenants
exist, not tested standalone.

---

## Next after v2-6: secrets and per-tenant OAuth

Added 2026-08-14 with Rob, when per-tenant OAuth configuration was specified
(REQ-TENANT-01.9). Kept separate from the branding/demo block below because
these are not cosmetic — the first is a security prerequisite with nothing else
depending on it yet, and the second cannot start until it exists.

**Moved ahead of that block 2026-08-15 with Rob**, and both blocks renumbered
so the number reads as the running order again: the old v2-12/v2-13 became
v2-7/v2-8, and the old v2-7–v2-11 each shifted down two to v2-9–v2-13. That was
only safe because no `v2-<N>` tag above `v2-5` has been cut and nothing outside
this file and CLAUDE.md referenced the old numbers — had either been true the
numbers would have had to stay put and the order be stated in prose instead.
The dependencies are what actually constrain the sequence: **v2-7 before
v2-8**, v2-8 also needs v2-6's user scoping to resolve against, and v2-8 wants
REQ-TENANT-01.8's callback handoff done in the same item.

### v2-7 — Encrypted secrets at rest
**Status:** Complete (2026-08-23). Tag `v2-7`.

`schema.prisma` has said since v2-3 that `tenants.google_client_secret` and
`tenants.facebook_app_secret` must be encrypted before anything writes them,
and that whoever first populates them owns building the layer. Nothing has
populated them, so nothing has been built. REQ-TENANT-01.9 is what populates
them, so this comes first.

Worth deciding once, here, rather than per-column later: where the key comes
from (bootstrap env is the only thing available today), what happens on key
rotation, and whether the same mechanism covers the other secrets currently
sitting in plaintext columns — `email_provider_config.brevo_api_key` and
`resend_api_key` are already in that category and would benefit from the same
treatment.

**Definition of done:** a documented encrypt/decrypt path used by at least one
real column, secrets unreadable in a database dump, and a stated answer for key
rotation that does not require re-entering every secret by hand.

#### What landed

**A second Prisma Client Extension**
(`api/src/database/prisma/secret-encryption.extension.ts`), applied beside tenant
scoping, for the reason that one exists at all: a service that forgets to encrypt
does not fail. The credential works, the screen looks right, and the plaintext is
found later by whoever finds the backup. Services read and write plaintext;
adding a column means adding it to `encrypted-columns.ts`, which is where the
three registered tables are declared -- `email_provider_config`
(`brevoApiKey`, `resendApiKey`), `tenant_secrets` (`secretValue`) and the two
`tenants` OAuth columns v2-8 will be first to write.

AES-256-GCM, random IV per value, **the column name authenticated as AAD** so a
ciphertext moved between columns fails rather than working in the wrong place.
Every envelope names the key that wrote it, which is what makes rotation a
background task instead of an outage.

**The key is bootstrap config and never in the database** -- a dump holding both
is a dump of the plaintext. `secret-key-bootstrap.ts` runs from `main.ts` after
the database is reachable and generates one **only when the database holds no
encrypted value**: what the data contributes is not the key but a constraint on
it. Three outcomes, all decided at startup rather than at the first credential
read: refuse to generate with secrets present, refuse a key that cannot read what
is stored (naming the key ids it needs), and warn when data is still under a
retired key. Legacy plaintext names no key, so a pre-v2-7 database still
generates cleanly, and reads tolerate plaintext with a once-per-column warning
until the rewrap ends it.

**Rotation loses nothing; losing the key loses everything.**
`SECRET_ENCRYPTION_KEYS_RETIRED` + `npm run secrets:rewrap` moves every value
onto a new key with the deployment serving throughout. `npm run secrets:reset` is
the explicit destructive recovery, guarded by a confirmation phrase rather than a
boolean. `rewrap-secrets.ts` deliberately uses a bare client -- rewrapping
through the extension would be a no-op that reported success.

**Three per-community secrets** (`tenant_secrets`, Admin → API Keys):
`geocoding_api_key`, `places_api_key`, `anthropic_api_key`, resolved
most-specific-first with the env var as the deployment default. Each is metered
against whoever owns the key, which is the argument for per-community. The
`secret-pending-v2-7` env class became plain `secret`, with a reason recorded per
variable for the ones that stayed.

**A stored credential never goes back out over HTTP.** `GET /admin/email/config`
had been answering with the operator's Brevo key in plaintext on every page load,
which would have undone the column encryption at the last hop; it now answers
`brevoApiKeySet: boolean`, with an explicit Remove replacing clear-by-blanking.

**Two constraints the extension imposes**, both documented in CLAUDE.md: an
encrypted column cannot be filtered, ordered, grouped or joined on (the extension
throws rather than letting a randomised cipher silently match nothing, which
reads as "no such key"); and raw SQL still bypasses extensions, so a `$queryRaw`
touching one must call the cipher itself. None does today.

Docs: `docs/SECRETS.md` (operator-facing) and `docs/TENANT_ONBOARDING.md`
(provider-side setup, written ahead of v2-9's code).

#### Stage pass

Key generation onto a real volume, persistence across container recreate, the
Admin → Email write path with a real Brevo key, Cloudflare Email Routing on
`communityeventsproject.com`, and Brevo authenticated on
`stage.communityeventsproject.com` in a new Community Events account.

**The defect stage found is the one no test could.** `/app/appdata` was mapped in
neither `docker/docker-compose.yml` nor the Unraid template, so the generated key
lived only inside the container: three recreates produced three keys while the
log said, loudly and correctly, to back up a file that could not survive. Nothing
was lost only because nothing was encrypted under them yet -- once something is,
that deployment refuses to start. Fixed on stage by hand and then in both files
(`2179d42`).

Four documentation fixes came out of the same pass: an SMTP key is not an API
key, an API key is not tied to a domain, and DNS verification commands that work
on Windows.

Deferred out of this item's stage pass, not lost: the junk-key refusal path, a
real geocoding key end-to-end, v2-5's raw SQL surface (which needs two populated
communities -- stage now has them), and confirming no stale Brevo template IDs
carried over from the DinnerBears account.

#### Landed on this branch, belonging elsewhere

- `748df4a` -- invite links were discarded when opened by an already-signed-in
  browser (`/login` read the session before the query string). Not tied to any
  item; found while stage-testing invites.
- Five commits of **v2-10** email and legal branding, done early at Rob's
  direction: `{{brand}}` substituted at enqueue time, the settings form's
  DinnerBears fallback, the invite email's hardcoded description, platform legal
  templates seeded per community with a review gate, and the restore button. See
  v2-10 below -- its remaining scope is unchanged apart from these.

### v2-8 — Per-tenant OAuth apps (REQ-TENANT-01.9, REQ-TENANT-01.8)
**Status:** Complete (2026-09-01). Tag `v2-8`. Depended on v2-7 and v2-6, both
done. Ran after v2-9, which was taken first. **This closes REQ-TENANT-01** —
every requirement in the tenant foundation doc is now implemented.

Landed as described below, with four defects found on stage rather than by the
suite: a cancelled sign-in read `query.error` before decoding `state` and so
returned to the wrong community; Google silently re-linked on email match after
Disconnect where Facebook refused (Google now matches Facebook); `POST
/auth/facebook` never checked *which app* minted the token, which is latent with
one app and a cross-community hole with per-tenant ones; and `exchange_failed`
logged nothing, dropping the provider's own reason from
`InternalOAuthError.oauthError`. `SameSite=strict` was expected to need
loosening for the handoff and does not — verified in a browser.

Two things below are deferred rather than done: the login-CSRF gap and v2-12's
own-host callback. Both sections are kept here on purpose.

Each tenant supplies its own Google and/or Meta credentials; a provider is
offered only where that tenant has them, and email/password is always
available. See REQ-TENANT-01.9 for the rule and its four consequences.

The two requirements are one item because they are one subsystem: 01.8's
callback handoff has to choose which tenant's client secret to exchange the
code with, and the signed `state` is the only thing that knows. Splitting them
would mean building the callback twice.

Known work beyond the columns themselves:

- `GoogleStrategy` stops being a singleton — credentials are selected per
  request from the resolved tenant, so the strategy's registration changes, not
  just its config.
- Facebook needs far less: it is not a Passport strategy, and the server-side
  half is a Graph API call. The per-tenant part is largely which app id the
  frontend uses.
- A new **unauthenticated, tenant-resolved** endpoint telling the login page
  which methods this tenant offers. `GET /auth/providers` cannot do it — it is
  `JwtAuthGuard`ed and reports the signed-in user's linked accounts.
- The tenant-scoping extension needs the explicit "run as tenant X" override
  REQ-TENANT-01.8 already calls for, since the callback lands on the root host
  but resolves a user belonging to the originating tenant.

**Definition of done:** a tenant with no credentials offers email/password
only; a tenant with Google credentials offers Google and email/password; the
same address can hold a different set of linked providers on two tenants; and
no secret is readable in a database dump.

#### Known gap, deliberately deferred: login CSRF

**The signed `state` proves which community, not which browser.** It stops a
forged tenant id -- which would be a cross-tenant account takeover, and is what
the signing exists for -- but an attacker can obtain a perfectly valid `state`
simply by starting a flow of their own. Feed a victim the resulting callback
URL and the victim's browser completes *the attacker's* sign-in and lands
logged into the attacker's account. The harm is the victim then acting inside
somebody else's account without noticing, which is materially less than
takeover, and it is not a regression: v1's state was unsigned and had the same
property. But it is the other half of what a `state` parameter is normally
expected to cover, and it should not be rediscovered as a surprise.

The conventional fix -- bind `state` to a nonce in a cookie -- normally cannot
work in this architecture, because the authorization request is on the tenant's
host and the callback is on the root host, so a cookie set at the start is not
readable when the callback runs. **The handoff makes it work anyway**, which is
the part worth writing down: redemption happens back on the originating host,
where that cookie *is* readable. Set a nonce cookie at `/auth/google`, carry its
hash through `state` into the `oauth_handoffs` row, and require it to match at
redemption.

Deferred to its own branch after v2-8's stage pass, decided with Rob
2026-08-30, to keep this item's diff reviewable and get the cross-host OAuth fix
onto stage sooner. **PKCE was considered and rejected** for the same flow: this
is a confidential client with a server-side secret, so the payoff is small, and
the same cross-host split means the `code_verifier` would need its own storage
row -- real cost, marginal benefit.

#### Deferred to v2-12: a callback on the community's own host

Every callback currently terminates on the deployment's single registered URI,
and `oauth_handoffs` carries the session the last hop. A community that owns its
domain does not need that detour, and REQ-TENANT-01.8 always said so -- it left
the direct path "undesigned until someone asks for it". Asked for, 2026-08-30;
agreed with Rob to build it separately rather than widen v2-8. **The design,
including the four-case table and the policy decision that makes it simple, is
recorded here rather than in v2-12** -- it was worked out against this item's
code and reads better next to it.

**Why the fixed URI is not simply obsolete**, which is the part worth not
re-deriving. Adding an authorised domain to a Google project means verifying
ownership in Search Console, so a redirect URI can only live on a domain the
project's owner controls. Four cases:

| Tenant host | Whose Google project | Fixed URI | Own-host URI |
| --- | --- | --- | --- |
| subdomain of ours | ours | works, zero setup | a console edit per community |
| subdomain of ours | theirs | impossible | impossible |
| their own domain | theirs | impossible | works |
| their own domain | ours | works | impossible |

Row 1 is the self-service and demo case and is the fixed URI's real
constituency: one URI already registered covers every client in that project, so
a new community needs no console interaction at all. Row 3 is what the direct
path unlocks.

**Row 4 is disallowed by policy, decided with Rob 2026-08-30**, and that
decision is what makes the design simple: a community that brings its own domain
but will not run its own Google project gets email/password, exactly as
REQ-TENANT-01.9 already says for a community that registers no app. With row 4
gone, nothing in rows 1-3 conflicts, so the two paths can coexist without a
per-tenant setting having to be right.

Shape: a nullable/boolean flag on `tenants` (the callback path is ours, so only
the *host* varies -- deriving it from the tenant's domain avoids validating a
free-text URL that could point anywhere); `GoogleOAuthService.callbackUrl`
becomes per-tenant and must return the same value on both legs, since Google
matches `redirect_uri` at the token exchange too; the direct path skips the
handoff entirely and sets the cookie itself, and should still check the signed
state's tenant against `req.tenant` rather than trusting the host alone. The
admin screen shows whichever URI applies.

**Worth carrying into that phase: email and OAuth have opposite fallback
policies.** `v2-9` lets a community with no Brevo key send on the deployment's
credentials; REQ-TENANT-01.9 gives OAuth no platform fallback at all. There is a
real argument for the asymmetry -- mailing *as* a community creates no
relationship between its members and Brevo, whereas signing them in through the
platform's app makes the platform the party they granted consent to -- but a
self-service deployment means several communities sharing one Brevo allowance,
which is the quota trap `v2-9` documents. Decide it deliberately rather than by
inheritance.

---

## Deferred: CommunityEvents domain, branding and demo

Agreed with Rob 2026-08-09, after the project got its own domain
(`communityeventsproject.com`). Deliberately **future work** — none of it
starts until everything above is landed and stable, which as of 2026-08-15
means the secrets and per-tenant OAuth items too. Recorded here so the
decisions are not lost between sessions.

Three things that are easy to conflate, kept separate on purpose:

| | What it is |
| --- | --- |
| `www.communityeventsproject.com` | The **root tenant** (`is_root = true`, matches `ROOT_TENANT_URL`). Public landing page explaining the project, and the system-admin tenant — an admin here is the system admin. |
| `demo.communityeventsproject.com` | A **sandbox tenant**. Seeded with generated members, locations, events and a populated leaderboard, with its own colours and logo. |
| `stage.communityeventsproject.com` | **Not a tenant of prod** — a separate deployment (own container, own database). Within that deployment it *is* the root/admin tenant: `ROOT_TENANT_URL` points at it, its tenant row carries `is_root = true`, and an admin there is the system admin of stage. The one Rob develops against until 2.0 goes to prod. **Live as of 2026-08-09**, replacing `communityevents.rtippenhauer.com`. |

### v2-9 — Per-community email sending

**Status:** Complete (2026-08-29). Tag `v2-9`.

**Runs before v2-8, decided 2026-08-23 with Rob.** The numbers stay put this
time -- `v2-7` is tagged, so renumbering is no longer free, and the order is
stated rather than encoded. Neither item depends on the other, and stage decided
it: two communities now run there on two Brevo accounts, which is exactly what
this item's stage pass needs and v2-8's does not benefit from (the second
community is email/password-only until v2-8 itself lands).

**The trigger was an isolation gap, not the missing feature.** `/admin/email` is
`@Roles(ADMIN)` with no root-tenant check, acting on a global row, so any
community's admin can rewrite the whole deployment's sending credentials and the
From identity every other community sends under. Found on stage by entering a
second Brevo account's key on the second community's host and watching the first
community's counter move.

Today `email_provider_config` is one global row -- a single Brevo key, a single
sending identity, one daily quota -- so every community's mail leaves under the
deployment's name. This makes it per-community: `tenant_id` on the model, its
seeding moved from `seed.ts` into `bootstrap.ts` (seed runs before any tenant
exists, exactly as v2-6 found with `app_config`), the four
`findUnique({ where: { id: 1 } })` reads becoming scoped `findFirst`s, and the
`@Cron` dispatcher re-entering `runWithTenant` per message rather than composing
under one `runUnscoped` -- the documented v2-6 trap, and the one that silently
sends with another community's identity.

`BREVO_WEBHOOK_SECRET` moves with the key rather than separately: it
authenticates callbacks from a Brevo *account*, so a community with its own
account has its own webhook config and its own secret, arriving on its own host.
Only the authentication moves. **The handler stays `runUnscoped`** -- a hard
bounce is a property of the address and not of whichever community mailed it,
and scoping it would leave every other community still mailing a dead address,
which is what gets a sending domain blocked.

Split out of v2-7 on 2026-08-21 with Rob, having first been folded into it. It
is v2-6-sized rather than a tail: the encryption v2-7 built is what makes
per-tenant keys storable, but storing them is the small part. This renumbered
the old v2-9–v2-13 down one, which was still free -- no `v2-*` tag above v2-6
has been cut.

**Not just code.** A provider rejects a From address on a domain it has not
verified, so a community supplying its own key also has to authenticate its own
sending domain and route inbound mail. Those manual steps are documented ahead
of the code in `docs/TENANT_ONBOARDING.md`, which v2-7 wrote.

**Definition of done:** two communities on one deployment sending under their
own verified domains, each against its own quota, with bounces from either
correctly suppressing the address everywhere. **Met on stage 2026-08-29**, the
last piece being a `delivered` callback authenticating against a freshly rotated
token on an adopted webhook.

**What actually landed**, beyond the scoping above:

- **Self-registering webhooks per community.** `BrevoWebhookService.register()`
  calls Brevo's API rather than asking an operator to paste a URL. The token is
  ours, which is the whole reason rotation can be automatic: 30 days, with the
  replaced token honoured for a 7-day grace. The API key cannot be rotated the
  same way -- Brevo mints it and exposes no reissue endpoint -- so it gets a
  60-day quiet-community warning instead, since Brevo deactivates a key after 90
  days without a send.
- **The daily counter was wrong twice, in opposite directions.** `sendNow`
  bypasses the dispatcher by design, so password resets, verification and
  security alerts were never counted at all. And the sending day ended at UTC
  midnight, which is 8pm Eastern -- so the screen read `1 / 300` on two
  communities after four messages. `EMAIL_QUOTA_TIMEZONE` now draws the boundary;
  `last_reset_date` widened from DATE to DATETIME(3) so the rollover is a
  conditional write both send paths can perform safely.
- **The allowance belongs to the account, not the community.** Rob's
  observation, and the item's most durable outcome. Communities without their own
  key share one Brevo account and one allowance, which no per-community counter
  can see. Attribution and budget are now separate numbers, both shown, and the
  budget gates sending. Refreshed where it matters -- before a batch, after a
  send, on a page load, and on Send Now even with an empty queue -- rather than
  on an interval.

  This also settled the timezone question. The setting was built to mirror the
  provider's reset; that turned out to be unknowable (no timezone field on the
  account, and separate accounts may reset on separate cycles), and the account
  budget is what makes it safe not to know. So the setting is the operator's
  calendar day, for legibility, and not an attempt to track Brevo.

**Traps, all runtime-only:** Brevo's registration API spells events camelCase
(`hardBounce`) while its payloads use snake_case (`hard_bounce`), so a webhook
registered with the payload spelling is accepted and never fires. An encrypted
column cannot be filtered on, so the grace sweep keys on `webhookRotatedAt`
alone. `runUnscoped(reason, () => prisma.x.updateMany())` returns a lazy promise
that runs outside the context -- it threw on stage on the first hour boundary,
and nothing caught it because no test ran a cron. And **"mint a new token" is not
"create a new webhook"**: conflating them made the Re-register button POST every
time, which Brevo rejects with `duplicate_parameter` for a URL it already holds,
so the button could only ever succeed on a community that had no webhook -- the
one case nobody presses it in.

**Stage found five things tests did not:** a community with no config row got a
permanent spinner on the one screen that could create it; an idle community never
advanced its row and so displayed a window that had closed two days earlier; the
cron sweeps threw on every hour boundary; `provision-tenant.ts` seeded neither
the email row nor the legal pages; and the Re-register button above, found by
pressing it once before the merge. Separately, a `prisma generate` skipped after
a schema change left local tests running against a client that still believed a
column was a DATE -- the image was never affected, since the Dockerfile generates
during the build.

**Known and deliberate:** template ids are scoped too, so a newly created
community has none and falls back to `BREVO_TEMPLATE_*`. With those unset the
invite goes out on the raw-HTML fallback -- it sends and delivers, which is
exactly why it is easy to miss. Set them on the deployment, or per community.

### v2-10 — CommunityEvents branding replaces the DinnerBears defaults

**Status:** Complete (2026-09-05). Ten commits; API unit 286, API e2e 866
across 43 files, frontend 141, Playwright 3.

**What the item actually turned out to be.** The reframe held: nothing needed to
keep working as a DinnerBears default. But two of the three problems were solved
by *building the missing data*, not by renaming anything. `foundingLabel` was
comparing `brand_name` against the literal `'dinnerbears'` to pick a badge name,
and the per-community support address already existed on the API and simply was
never served. Both were guesses standing in for data that did not exist yet;
scoping the catalogue and extending the branding payload removed the need to
guess. Renaming would have preserved the guess in nicer words.

**Generated marks, not replacement artwork.** The compiled-in fallback is one
file for the whole deployment, but what it stands in for is a single community's
identity -- so shipping a CommunityEvents PNG would only have changed *whose*
artwork an unbranded community wore. `brand-mark.util.ts` draws the logo, icon
and splash from that community's own name and palette as `data:` URIs, so all
ten `[src]` consumers and the upload override were untouched, and ~13MB of PNGs
left the bundle. Fonts do not load inside an `<img>`-rendered SVG, so the marks
use a system stack with a fit guard; `brand_name` is admin-controlled and
XML-escaped.

**Email needed the opposite answer.** Gmail and Outlook strip SVG and browsers
will not reliably render one as a notification icon, so the generated marks
cannot reach email or push. Those fall back to a raster
(`scripts/generate-platform-logo.js`) -- a deliberate stand-in, replaced by
overwriting the PNG.

**The migration is the part to learn from.** It copied the catalogue per tenant
*before* dropping the old unique index on `key` alone, and copying is precisely
what makes a key appear twice -- so it died on `Duplicate entry` against any
database holding a non-root tenant. **The suite could not have caught it**: the
e2e harness builds an empty database, so the copy selects zero rows and the
constraint is never exercised. The branch that mattered is structurally
unreachable from the tests as they stand, and that gap is still open.

What the half-applied migration left explains every symptom it produced on
stage: the column added and root rows claimed, then nothing -- so a second
community had no catalogue, the missing foreign key let `tenants.delete()`
orphan rows, and the still-live unique index made *creating* a community 500
inside the achievements seeding, aborting before `email_provider_config`. It
surfaced an hour later as an unrelated-looking toast because
`docker/entrypoint.sh` runs `migrate deploy || echo WARNING` and starts Nest
regardless. Both of those are recorded in CLAUDE.md and neither is fixed.

**Two other traps worth not re-discovering.** `AppConfigModule` is not
`@Global` the way `PrismaModule` is, so injecting `AppConfigService` into
`PushService` and `AuthService` needed explicit module imports -- a *boot*
failure that `tsc` passes clean and only starting the app finds. And a regex
written into a file through a Python heredoc had `` silently become a literal
backspace (`0x08`), turning off the guard that stops an already-complete email
document being wrapped a second time; invisible in an editor and in `grep`, only
`cat -A` showed it. The test written for the "obvious" case is what caught it.

**Deliberately not done**, each for a stated reason: the 33 bear avatars (a set
of 33 choices, which the generate-from-name answer does not transfer to), the
dead `public/backgrounds/` (nothing renders it), `landing.html` (v2-13's), the
`facebook_deletion_requests.dinnerbears_user_id` column (never user-visible, a
third migration), a monochrome push badge (Android renders the colour logo as a
grey blob), and `event-form-dialog`'s "Bear Dinner at " prefix -- which is legacy
*data* compatibility, since DinnerBears' historical events really do carry those
titles.

**Parked:** the Community Events Project brand direction (blue/purple, Inter,
Lucide, contrast automation), held on 2026-09-03 pending design work. The
palette swap is cheap -- 390 component references all resolve through CSS
variables -- but the variables are still named `--db-*` and semantically brown,
and Lucide is 1,052 `mat-icon` usages across 62 files. Most of it belongs to
v2-11.

**Reframed 2026-08-30 with Rob, and this is the organising idea rather than a
longer checklist.** The item has read as "remove DinnerBears", which has no
clear finish line -- every pass removes some and leaves the rest looking like an
oversight, which is exactly how it has felt across three items now. The end
state is instead:

> **CommunityEvents is the platform identity. Every DinnerBears artifact either
> becomes its CommunityEvents equivalent, or becomes data owned by the
> DinnerBears community when it migrates.**

Nothing needs to keep working as a DinnerBears default, because DinnerBears
stops being the default and becomes a tenant like any other -- with its own
`app_config` rows, its own uploaded artwork, its own terminology. That makes
every question below answerable: a fallback is CommunityEvents, a community's
own value is whatever it uploaded, and there is no third case.

#### Why it keeps recurring: three different problems wearing one label

The audit (2026-08-30) found 23 references in `api/src`, 19 in `frontend/src`,
31 bear/paw terminology hits, plus seed data and static assets. They are not one
task:

**1. Renames and fallbacks.** Mechanical. `dinnerbears.com` URL fallbacks, email
copy, `instance-contact.ts`, `calendar.service.ts`. The rule from v2-6 still
governs: resolve the *tenant's* brand and interpolate it; only the
deployment-wide fallback becomes CommunityEvents. `SITE_SETTING_DEFAULTS.brand_name`
is already `CommunityEvents`, so this is finishing a job, not starting one.

**2. Assets, which need artwork rather than code.** This is the part that cannot
be done by editing strings, and the reason previous passes stopped short. The
frontend hardcodes these as the fallback a community with no uploads gets:

| Constant / file | Where it shows |
| --- | --- |
| `DEFAULT_LOGO = assets/logo.png` | nav bar; also both PWA icon sizes |
| `DEFAULT_SPLASH = images/dinnerbears-splash.png` | login page hero |
| `DEFAULT_ICON = images/DinnerBearsIcon.png` | favicon, apple-touch-icon |
| `images/ErrorMenuBoard.png` | the frame around every error page -- **not configurable at all**, so no community can override it |
| `public/backgrounds/background-chef.png`, `background-cool.png` | page backgrounds, via `gen-bg-manifest.js` |
| `src/index.html` | `<title>DinnerBears`, apple-mobile-web-app-title, icon links |
| `public/manifest.webmanifest`, `manifest.stage.webmanifest` | PWA name, short_name, description "Bear memories" |
| `public/landing.html` | v1-era placeholder |

`ErrorMenuBoard.png` is the sharpest instance: a member of any community sees
DinnerBears artwork on every error, and there is no setting that changes it.

**3. Branding seeded *into* new communities, which is the structural miss.**
`prisma/seed-data/achievements.json` writes "Founding **Bear**" and "Attended 5
**DinnerBears** dinners" into the achievement catalogue.

**Correction (2026-09-02):** this section originally said those were "real rows
in every community at creation" which "a community cannot override -- they are
its data". That was wrong on both counts. `achievements` was in `GLOBAL_MODELS`,
so there was **one** catalogue of 50 rows written once by `seed.ts` before any
tenant exists, shared by every community; only `member_achievements` (the
awards) was scoped. So the rows were not any community's data, and the reason
nobody could override them is that they belonged to nobody.

That made the choice the section offered -- interpolate at read time, or go
generic -- the wrong pair, since neither gives a community its own catalogue.
Resolved by scoping the model instead (see the v2-10 notes below). v2-6 made branding per-community and
the seed data never followed. Either the descriptions interpolate the
community's own terms at read time (as the legal templates already do via
`getPublicValue`), or they become generic. `term_points` = "Bear Points" is the
same shape: configurable, seeded wrong.

#### Definition of done, restated

A fresh install with no `app_config` rows and no uploads presents as
CommunityEvents in every surface -- nav, login, favicon, PWA, error pages,
backgrounds, achievements. A community that has set its own branding sees its
own everywhere, including in email subjects and bodies. No code path emits a
dinnerbears.com URL. DinnerBears' own artwork and copy exist only as that
community's rows and uploads after it migrates.

#### Decided here and still standing: email bodies, not provider templates

Decided with Rob 2026-08-29 at the end of v2-9, and kept here because the
alternative keeps looking attractive. Every email's HTML is an inline string at
its call site -- about 15 of them -- and only four of the thirteen names in
`EmailTemplate` are wired to a `templateId` at all. Brevo with no template id
falls back to that same `htmlBody`, and `ResendService` has no template concept
whatsoever and only ever sends it. So the inline HTML is not a degraded path, it
is **the uniform one**: one string, built once, delivered identically by either
provider.

Adopting Brevo's template store would improve Brevo only and silently diverge
from what Resend sends on overflow -- two versions of every email, one of which
nobody looks at until the day it is the one that goes out. Brevo templates are
also per-*account*, so communities sharing the deployment key would share them,
against the per-community branding v2-9 established. The reason to use a
provider template store is its drag-and-drop designer; nobody here intends to
open it.

#### Carried over, not done in v2-10

Checked against the tree at the v2-11 branch point, so this is what is actually
left rather than what the plan predicted:

- **`about_story_html` still holds DinnerBears' copy** -- "One simple act. A
  lifetime of bear memories.", seeded from `prisma/seed-data/app_config.json`.
  `bootstrap.ts` blanks `home_hero_html`, `home_howitworks_html` and
  `brand_story_url`, and deletes the `term_*` rows, but this key is in neither
  list -- so a fresh install serves it as its own About page. Needs written
  copy, not a rename.
- **The footer fabricates a legal entity.** `app.component.html:450` renders
  `{{ brandConfig.brand().name }}.Com, LLC`, so a community called Dayton Supper
  Club claims to be "Dayton Supper Club.Com, LLC" -- a company that does not
  exist. `LEGAL_ENTITY_NAME` exists for exactly this and is not read here.
- **`BrevoService.getTemplateId` warns about a supported configuration.**
  `brevo.service.ts:258` logs `No Brevo template ID for <name>` at WARN on every
  send without one. Template ids are per-community as of v2-9, so a new
  community has none and this fires for every message it ever sends. Drop it to
  DEBUG.
- **`index.html`'s `theme-color` is static and pre-bootstrap**, so it does not
  follow a runtime branding or palette change. `manifest.webmanifest` was the
  other half of that problem and is already renamed to CommunityEvents; the
  `theme-color` question belongs with v2-11, which hits the same limitation.

**The "~93 hardcoded DinnerBears references" figure is retired** -- it counted
comments and specs. `api/src` holds 37 matches today and every one is either a
comment recording why something used to be hardcoded, or an identifier that is
not branding at all: `dinnerbearsUserId` (a column on the Facebook deletion
queue) and the `dinnerbears-event-N@dinnerbears.com` arm of the ICS UID regex,
kept so calendar subscriptions created before the rename still resolve. Neither
should be changed. The frontend's 17 are comments and specs apart from
`styles.scss`, which v2-11 replaces outright.

### v2-11 — A real colour system

**Status:** Complete (2026-09-08). Numbered 2026-08-30, immediately after v2-10 because
the two share a surface: the branding pass decides what a community *is*, and
this decides what it *looks like*, and doing them in the other order means
restyling the same components twice. v2-13's landing page and v2-14's demo
tenant both want it finished.

Branding today is **three** admin-editable colours
-- `--db-primary`, `--db-accent`, `--db-cream` -- and `frontend/CLAUDE.md`
already records the two places that falls down: `on-primary` text is hardcoded
white rather than contrast-computed, so a light brand colour renders unreadable;
and hover and derived shades are not generated, so an unusual hue looks wrong in
the nav and in button states. Both are accessibility problems, not taste ones.

A conventional token set is roughly: primary and `on-primary`; accent and
`on-accent`; surface and surface-variant; outline; text primary / secondary /
disabled; and the semantic four -- success, warning, error, info -- each with an
`on-` pair.

**Decided with Rob 2026-08-30: seed-and-derive, with per-token overrides.**
Three tiers, each an escape hatch from the one before, so the common case is one
click and the rare case is still possible:

1. **Pick a preset.** A short curated list of complete palettes. Most communities
   stop here and never see a colour picker.
2. **Set one or two seed colours.** Everything else is derived -- tints and
   shades for hover and active states, surfaces, outline, and every `on-` colour
   computed for contrast rather than assumed white. This is what fixes the
   unreadable-light-brand problem by construction rather than by asking an admin
   to notice it.
3. **Override any individual token.** Full control for whoever wants it.

**Overrides must survive re-derivation**, which decides the storage shape: keep
`{ seeds, overrides }` and derive at read time, rather than materialising a flat
set of colours. Otherwise changing a seed either silently discards an override
or silently keeps a stale one. The codebase already has this pattern twice --
legal templates interpolate on the public read rather than at seed time, and
contact addresses resolve most-specific-first -- so it is the house style, not a
new idea.

**Contrast is checked even on overrides**, and warns rather than blocks. An admin
who insists on a low-contrast pair should be told what it will do to their
members, not silently obeyed or silently overruled.

The semantic four -- success, warning, error, info -- stay platform-fixed.
Red-means-error is not a branding choice.

#### Ship the prompts, not just the pickers

Rob's idea, and the part that makes tier 2 usable by someone who does not think
in hex: put a **copyable prompt** on the screen that an admin can paste into
ChatGPT or Claude, together with a **paste-back format** the screen accepts. The
round trip becomes: describe your community in words -> get a palette -> paste
it in -> preview -> save.

That only works if the prompt names our tokens and constraints exactly, so the
answer is directly importable. Draft to react to:

> You are helping choose a colour palette for a community website. Return **only**
> a JSON object, no commentary, in exactly this shape:
>
> `{"primary":"#RRGGBB","accent":"#RRGGBB","surface":"#RRGGBB"}`
>
> Constraints:
> - `primary` is used for buttons, links and highlights; `accent` for secondary
>   actions; `surface` is the page background and should be very light or very
>   dark, not mid-tone.
> - White or black text must reach WCAG AA contrast (4.5:1) against `primary`
>   and against `accent`.
> - `surface` must reach 4.5:1 against a near-black and a near-white body text
>   colour, so state which of the two the design assumes.
> - Avoid pure `#000000` and `#FFFFFF`.
>
> The community is: **<describe it -- its name, what it does, the feeling you
> want>**.

Validate on paste rather than trusting it: parse, check the ratios ourselves,
and show the preview before anything is saved. An LLM will occasionally return a
pair that fails its own brief, and the screen should catch that rather than the
members.

Work: a token layer feeding both the `--db-*` and Material `--mat-sys-*`
variables; the derivation function with contrast checks; migrating component
styles off the three current variables; the preset list; and an admin screen
with live preview, the prompt, and the paste-back importer.

Note `index.html`'s `theme-color` and the webmanifest are static, pre-bootstrap
files with no CSS-variable indirection, so they do not follow a runtime change
-- the same limitation the branding item hits, and worth deciding once for both.

**Definition of done:** a community can pick a preset, or set one or two seed
colours and get a complete token set derived from them, or override any single
token -- with overrides surviving a later seed change. Every `on-` colour is
computed for contrast rather than assumed white, so a light primary is readable
without an admin having to notice it. No component style references
`--db-primary`, `--db-accent` or `--db-cream` directly. The admin screen shows a
live preview, the copyable prompt and the paste-back importer, and warns on any
pair below 4.5:1 without blocking the save. Success, warning, error and info are
not editable.

### v2-12 — OAuth callback on the community's own host

**Status:** Complete (2026-09-18). Depends on v2-8. Design, rationale and the four-case
table live under v2-8's "Deferred to v2-12" note -- they were worked out against
that item's code and are not repeated here.

In short: a community that owns its domain *and* runs its own Google project
registers `https://<its domain>/api/v1/auth/google/callback` itself, so the
callback arrives on the right host, the tenant resolves from the Host header,
and the cookie is set directly -- no `oauth_handoffs` hop. Communities on a
subdomain of this deployment keep the single registered URI and the handoff,
because their operator cannot register a redirect URI on a domain they do not
own, and one URI covers every client in the project, so self-service onboarding
needs no console edit.

A boolean on `tenants` rather than a free-text URL: the callback path is ours,
so only the host varies, and deriving it from the tenant's domain removes a
field that could otherwise point anywhere.

**Definition of done:** a community flagged for its own host completes a Google
sign-in with no handoff row written; a community not flagged is unchanged; both
are exercised on stage; and the admin screen shows whichever redirect URI that
community's operator actually has to register.

#### What was built (2026-09-08)

**There is no flag.** The design above called for a boolean on `tenants`; it is
derived instead, from the tenant's `domain` against this deployment's own
(`isOnDeploymentDomain` in `tenant-domain.util.ts`). What settled it was Rob
extending the rule to email: a community on a subdomain of this deployment may
fall back to the deployment's credentials, one on its own domain may not, for
Google and Brevo alike. That is the same question the callback host asks, so
storing it would have created a second answer that could disagree with the
domain -- and the two disagreeing is precisely a
`redirect_uri_mismatch` nobody can read. A community's domain is now the only
thing that has to be right.

**The rule generalises the reason REQ-TENANT-01.9 gave.** "No platform-wide
fallback app" was justified by consent: signing members in through the
platform's app makes the platform the party they granted consent to. That
argument holds only where the community presents as its own entity. At
`dayton.communityeventsproject.com` a consent screen naming the platform is
accurate, and so is a From address on the deployment's mail domain; at
`dinnerbears.com` neither is. So the fallback was never wrong in principle --
it was wrong when the host disagreed with it. It also costs nothing to enforce
for OAuth, because it is already physically true: an authorised redirect URI
needs Search Console ownership of the domain, which is row 4 of v2-8's table.

**The root tenant is answered by `is_root`, not by comparing strings.** It *is*
the deployment. The comparison usually agrees -- `bootstrap.ts` writes the root
domain from the same env value and overwrites it on every run -- but "usually"
is the wrong guarantee for the tenant that owns the deployment: a drifted
`APP_URL` would otherwise stop the operator's own community sending mail and
tell its admin to register a redirect URI nobody registered. Found by the test
fixtures, where `APP_URL` is `localhost:8081` and the root tenant's domain is
`127.0.0.1`.

**The callback branches on where it landed, not on what kind of community it
is.** `req.tenant?.id === state.tenantId` decides whether the cookie can be set
here or has to leave as a handoff ticket. This is the check the design note
asked for anyway ("check the signed state's tenant against `req.tenant` rather
than trusting the host alone"), and using it as the branch means the host is
never trusted on its own: a callback arriving somewhere unexpected falls back to
the handoff, which works from anywhere, rather than setting a cookie on a host
with no claim to it. No `if (flagged)` appears in the callback at all.

**A side effect worth knowing on stage: the root tenant now signs in without a
handoff.** Its callback has always landed on its own host, so it matches and
takes the direct path -- one fewer `oauth_handoffs` row and one fewer round
trip. It is the most-used sign-in on stage and its behaviour changed, so it
needs testing even though nothing about it was the point of this item.

**The fallback had three copies, not one.** Gating `BrevoService` alone would
have missed `ResendService` (the overflow provider -- the rule would have held
only until the first busy day) and `BrevoWebhookService.register`, which has its
own `config.brevoApiKey || env` line. The webhook one matters most: registering
a webhook on the deployment's Brevo account for a community that does not send
on it would point that account's bounce callbacks at a community with no claim
to them.

**Deferred deliberately: OAuth and email degrade differently, and only email is
fatal.** No Google credentials still leaves email/password working. No email
credentials leave a community that cannot be joined at all -- registration is
invite-gated, and invitations, verification and password resets are all mail.
Decided with Rob 2026-09-08 to warn now and gate at creation once self-service
lands; recorded against v2-15.

**Known gap: the handoff branch ships verified by unit tests alone** (decided
with Rob 2026-09-13). No test can complete a token exchange with Google, so e2e
covers which `redirect_uri` each leg sends (`per-tenant-oauth`) and
`POST /auth/handoff` in isolation, but never the callback *choosing* to mint a
ticket. Stage cannot cover it either: it runs exactly two communities --
`stage.communityeventsproject.com` (root) and `stage.rtippenhauer.com` (its own
domain) -- and after this item **both take the direct path**, so the branch that
did not change is the one nobody runs.

Closing it needs a third tenant on a subdomain of the deployment, which costs a
DNS record and a proxy host with a cert; the Google side is free, since a
subdomain community's redirect URI is the one already registered and the root
tenant's own client id and secret can simply be pasted in. Judged not worth the
host setup for a branch this item left alone. **Recorded rather than implied**,
the way v2-5 recorded its deferred stage pass -- the failure mode is discovering
much later that nobody ever ran it.

**Also unreachable on stage:** the webhook registration refusal for an
own-domain community with no Brevo key. `stage.rtippenhauer.com` has its own
key, so that path is covered by inspection only. It is a refusal message rather
than behaviour, which is why that was acceptable.

**Landed on this branch but belonging elsewhere: the footer named a company
that does not exist.** `app.component.html` built its copyright line as
`{{ brand().name }}.Com, LLC` -- correct for exactly one community, since
"DinnerBears" + ".Com, LLC" was v1's real legal entity, and a manufactured
company for every other. Worse, it disagreed with that same community's own
Terms, which have always been filled from `LEGAL_ENTITY_NAME`.

Third instance of the shape v2-10 named: **the data existed and was simply
never served.** `fillLegalCopy` had resolved this value since v2-10 --
deployment-wide env, falling back to the community's own name -- but only into
Terms and Privacy HTML, never into the branding payload. The fix serves
`legalEntity` beside `foundingLabel` and `supportEmail`, which arrived the same
way and for the same reason, and both sides now resolve it identically so the
footer and the Terms page cannot name two different companies.

Spotted by Rob reading the stage footer, not by any test -- and nothing could
have caught it, since a hardcoded suffix in a template is exactly as valid as a
correct one. There is a test now.

**Also landed on this branch: Google could not be connected at all, and had
not been since v2-8.** Account Settings' **Connect** button pointed at
`GET /auth/google` -- the *sign-in* start. Since v2-8 that path refuses with
`provider_not_linked` whenever the address already has an account, which is
every account that would ever press Connect. To connect Google you had to
already have Google connected.

**v2-8 fixed the policy and removed the affordance without noticing.** Google
linking had worked as a side effect: `findOrCreateGoogleUser` auto-linked on a
matching email. Removing that was right -- it could not tell a deliberate
Disconnect from a half-finished signup, which made Disconnect decorative -- but
Facebook has a real `POST /auth/facebook/link`, guarded, taking the user from
the session, and Google had no counterpart. So the item aligned the two
providers' *refusals* while leaving them with opposite *affordances*, which is
the same asymmetry it set out to remove, one level up.

The fix mirrors Facebook: a guarded `GET /auth/google/link` establishes who is
asking from the session -- the only place there is one -- and carries the id
through the provider round trip in the **signed** state (`linkUserId`), since
the callback has no session it can trust. A link request that read the user id
from a query parameter would let anyone attach their own Google account to
somebody else's user, which is why it sits beside the tenant id under the same
HMAC and gets the same positive-integer validation. `linkGoogle` then mirrors
`linkFacebook` exactly, conflict check and audit entry included, and
deliberately does **not** require the Google address to match the account's --
`linkFacebook` never has, and a rule applying to one provider and not the other
is what this whole item is about.

Found by Rob pressing Connect on stage. **No test could have caught it**: every
piece worked in isolation, and nothing asserted that the button reached a route
which could succeed.

**Also landed here: a Brevo template id belongs to the account, not to the
deployment.** `getTemplateId` fell back to `BREVO_TEMPLATE_*` whatever key was
in use, so a community sending on its **own** Brevo account was handed a number
from the *deployment's* template library -- which over there names a different
template or nothing, and Brevo refuses the send.

**Worse than inheriting the key, because nothing looks wrong until it fails.**
An inherited key is at least a working credential; an inherited id is a valid
number pointing into somebody else's library. The rule is the one v2-9 already
established for the daily allowance and stated as "a provider's allowance
belongs to the ACCOUNT, not the community" -- a template id belongs there too.
Env ids now apply only where the community is actually sending on the
deployment's key; otherwise an unset id falls through to the raw-HTML body,
which is plain and goes out.

Found on stage, and the diagnosis came from a contrast no test would have
produced: on one community, at one moment, on one key and one verified sender,
`invite` sent on its first attempt while `provider_disconnected` failed twice.
`BREVO_TEMPLATE_INVITE` was unset (so it took the HTML fallback) and
`BREVO_TEMPLATE_PROVIDER_DISCONNECTED` was set, which left the template as the
only variable. Latent since v2-9 and only reachable once a community had a key
of its own.

**Two behaviour changes that are not in the definition of done** and need
testing anyway: the root tenant now signs in with no handoff row (its callback
always landed on its own host), and `baseUrlFor` was refactored to cache the
domain rather than the URL -- which feeds every link that leaves the app, the
exact surface v2-6 broke.

### v2-13 — Root tenant landing page
**Status:** Complete (2026-09-18). Depended on v2-3 and v2-4.

Public marketing page served by the root tenant, explaining the project and
linking to the demo.

**`/` is answered by two components now**, chosen at match time.
`rootLandingGuard` takes the landing page only for a signed-out visitor on the
root tenant, and both halves are load-bearing. **Root is answered by the
branding payload's `isRoot`**, which the API reads off the resolved tenant row
-- so it is the database's `is_root` column. The obvious alternative was an
nginx `server_name` for the marketing host, wrong the way v2-12's stored flag
was wrong: a second answer to "which tenant is root", free to disagree with the
column that decides it. And **signed-out**, because a member of the root
community has a home page -- on stage that community is the operator's own test
data, and everywhere it is at least the system admin.

`canMatch`, not `canActivate`: a declined `canActivate` cancels the navigation,
where a declined `canMatch` falls through to the next route, which is what lets
one path render two components. Reading auth and branding synchronously is safe
only because both `init()`s are `provideAppInitializer` promises, so no route is
matched until they resolve -- a guard running earlier would read the
`isRoot: false` default, pick the member home page, and never be re-evaluated.

**The demo URL is derived, not written down.** A literal
`https://demo.communityeventsproject.com` is a deployment-specific value
compiled into the bundle, and one image serves both stage and production. It is
built from the root tenant's own URL instead, which also decides something more
useful than the spelling: `demo.` on the *deployment's own domain* is a
subdomain of it, so `isOnDeploymentDomain` is true and the demo inherits the
deployment's Brevo and Google credentials. A demo at
`demo.communityeventsproject.com` created against the stage deployment would be
a sibling, treated as bringing its own domain, and an invite-gated community
with no mail is one nobody can join.

**`robots.txt` is written by the entrypoint**, not checked in: one image serves
stage and production, so a static file would be identical on both and wrong on
one. `Disallow: /` when `IS_STAGE=true`, permissive otherwise. Before this the
file did not exist and nginx's `try_files` fell through, so `/robots.txt`
answered 200 with the SPA's HTML. Per-tenant indexing and link-preview metadata
are v2-28.

`frontend/public/landing.html` was deleted -- 727 lines of v1 DinnerBears
marketing wired to nothing, listed as this item's in the v2-10 notes.

**Definition of done:** `www.communityeventsproject.com` and the apex both
serve the landing page and resolve to the same root tenant row.

**Half of that is not verifiable on stage, and that is recorded rather than
implied.** The apex/`www.` equivalence is already enforced and tested by
`normalizeTenantDomain` (v2-3/v2-4) at every level -- unit, service, HTTP Host
header, and the database unique index -- but stage's root tenant is
`stage.communityeventsproject.com`, so the DNS half only proves out against the
production domain at cutover.

**Stage found nothing in the code.** What it did cost was an afternoon of
infrastructure, all of it recorded in v2-14 below, plus two false alarms worth
naming because both will recur: a `/robots.txt` that kept 404ing was the
browser's cache of the pre-deploy HTML response (nginx sets no `Cache-Control`
on `location /`, so a stale 200 sticks under heuristic freshness), and
"the calendar items disappeared" was the item working as designed -- the root
tenant's signed-out front page is no longer the members' home page, and stage
had no upcoming events anyway.

**Logged, not fixed:** the app shell still offers **Events** to a signed-out
visitor, so the marketing front door links somewhere a visitor cannot go. It is
the existing shell's gating rather than anything this item changed, and the root
tenant arguably wants a trimmed nav.

### v2-14 — Demo communities
**Status:** Complete (2026-10-02). Tag `v2-14`. Depends on v2-3, v2-4 and v2-10.
API unit 380, API e2e 928 across 45 files, frontend 223, Playwright 3.

**Retitled and respecified 2026-09-18, mid-item.** This was "Demo tenant": one
shared community anyone could sign up to, where self-registration granted admin
and the whole thing was wiped and re-seeded nightly. That design was built, and
then Rob found what was wrong with it — see "Why it is not one shared demo"
below. The number is unchanged because the number is the running order and this
is still the fourteenth item; what changed is the item.

**One demo per visitor.** Somebody asks for a demo on the root tenant's
marketing page, confirms their address by email, and gets their *own* community
at a generated host with themselves as its first admin. It is deleted seven days
later. Nothing is shared between two visitors' demos.

#### Why it is not one shared demo

Every visitor to a shared demo would be an admin of it, and `admin.service`
hands an admin every user's email address, their linked Google/Facebook account
addresses, the address each invite was bound to, and a search box that matches
on them. So the seventh visitor would get a searchable directory of the previous
six visitors' real email addresses. The original spec said "self-registration
grants tenant admin" without working through what admin exposes.

**Per-visitor also deletes a privilege escalation rather than guarding one.**
The shared design needed a carve-out in all three registration paths saying "a
stranger who signs up here becomes an admin" — the most dangerous code in the
item, which is why it was backed by a database CHECK constraint. In this design
that code does not exist: the requester becomes the first admin at creation
time, exactly as `TenantsAdminService.create` does for any other community.
`is_demo` now grants nothing at all; it marks a community ephemeral, blocks it
from sending mail, and is what the sweep looks for.

#### The rules, decided with Rob 2026-09-18

- **Caps: 2 live demos per IP, 10 in total.** Not a capacity limit — a demo is a
  few dozen rows — a blast-radius limit on a door open to anyone. Re-checked at
  confirmation as well as at request, since a backlog built while the pool was
  empty would otherwise all confirm into a full one.
- **Seven-day lifetime, and that follows from being per-visitor.** Retention
  trades against blast radius: a *shared* demo has to reset daily, because
  whatever one visitor breaks is what every later visitor sees. Isolation
  removes that, which is what buys the week. The two move together — anything
  reintroducing sharing has to bring the lifetime back to a day.
- **Idle reclaim at 48 hours.** The caps guard against abuse; this guards
  against indifference, which is commoner. Ten people who look once and never
  return would otherwise hold the pool shut for a week.
- **Confirmation gates creation.** Nothing is created until the link is
  followed, so unconfirmed requests cannot squat slots.
- **A demo cannot send mail — and omitting its config would have done the
  opposite.** v2-9 falls back to the deployment's Brevo credentials for a
  community with no key of its own, and a demo is a subdomain of the deployment,
  so a blank config means "send on the operator's account" from a community
  anyone can create. `EmailService` refuses outright on `is_demo`, at both entry
  points. The one mail a demo causes — its confirmation link — is sent in the
  **root** tenant's context, as the platform.
- **Generated hosts, never chosen.** `demo-<8 hex>.<deployment domain>`. A
  chosen name gets treated as property, and somebody would be rightly annoyed
  when `smithfamily.` vanished on day seven. A single label under the deployment
  domain also means production's existing Universal SSL wildcard already covers
  it.
- **Say so on the page.** A standing notice in the app shell naming the date the
  community is deleted. Not dismissable and not role-gated: the person most in
  danger of losing work is the one who has used it long enough to stop reading
  the chrome. "Deleted on Friday" is actionable where "temporary" is ignorable.

#### Hosting

The original section's Cloudflare findings still hold and are now confirmed
against the live zone (2026-09-18): the active Universal cert pack is exactly
`["communityeventsproject.com", "*.communityeventsproject.com"]`, and Cloudflare
documents that a wildcard certificate covers **one** subdomain level. So:

- **Production** needs nothing. `demo-<hex>.communityeventsproject.com` is a
  single label and the existing wildcard covers it, proxied.
- **Stage** hosts are `demo-<hex>.stage.communityeventsproject.com`, two levels
  deep and covered by no edge certificate — Chrome reports that as
  `ERR_SSL_VERSION_OR_CIPHER_MISMATCH`, which sends you looking at ciphers
  rather than at the certificate. A `*.stage.communityeventsproject.com` A
  record was created grey-clouded (DNS only) for this; **NGINX Proxy Manager
  needs a Let's Encrypt wildcard for it, issued by DNS-01** (a wildcard cannot
  use an HTTP challenge), which needs a Cloudflare API token scoped to
  Zone:DNS:Edit on that zone. Advanced Certificate Manager is the paid
  alternative if the record must stay proxied.

**That certificate is a prerequisite for stage testing**, not a convenience:
every demo is a new hostname, so unlike the old fixed `demo.stage.` host there
is nothing to issue a per-host certificate for in advance.

**Definition of done:** a visitor can request a demo from the marketing page,
confirm by email, and land in their own community as its admin with generated
members/locations/events/leaderboard present; the community announces the date
it will be deleted; it is deleted on that date, or sooner if nobody signs into
it for 48 hours; the caps hold at both request and confirmation; and no mail can
be sent from inside a demo.

### v2-15 — Operator setup wizard / everything configurable from the site
**Status:** Not started (deferred). Depends on v2-6.

REQ-TENANT-01.4 splits config into bootstrap (env, set once) and runtime
(DB-backed, editable in the UI) but stops short of building the UI. This is
that UI: an operator finishing a fresh install should be able to configure the
instance from the website rather than by hand-editing env vars, including
being walked through the third-party setup each integration needs — Google
OAuth, Facebook Login, DNS, and email (Brevo/Resend).

The prompting matters as much as the fields. An operator who has never
registered a Meta app does not know what a redirect URI is, and the failure
mode is a half-configured instance where login silently does not work.

**Definition of done:** a new instance can be taken from first boot to working
Google login, Facebook login, email delivery and correct DNS without editing
env vars by hand, with the wizard telling the operator what to do in each
third-party console.

**Carried in from v2-12: a community on its own domain must not be creatable
without email credentials.** v2-12 made the deployment's Brevo account
unavailable to a community on its own domain, and OAuth and email degrade
differently under that rule: no Google credentials still leaves email/password
working, while no email credentials leave a community that literally cannot be
joined -- registration is invite-gated, and invitations, address verification
and password resets are all mail. For now that is a warning on Admin -> Email
and nothing more (decided with Rob 2026-09-08): an operator creating a
community by hand may not have the Brevo key at that moment, and the tenant
dialog refusing to proceed would be worse than a warning they can act on.

Self-service is what changes it. The moment somebody other than the operator
can create a community, nobody is watching that warning, so this becomes a hard
gate: either the create flow requires the credentials for an own-domain
community, or the community is created suspended and cannot be activated until
they are set. Decide which when the flow is built -- both were on the table.

### v2-16 — Operator handbook
**Status:** Not started (deferred).

The written counterpart to v2-15: what an operator needs before and during
setup. Same content, different form — the wizard prompts in the moment, the
handbook is what they read beforehand and what support points at afterwards.

Existing material to fold in rather than rewrite: `docs/FACEBOOK_APP_SETUP.md`,
`docs/FACEBOOK_REVIEW.md` and `docs/NEW_INSTANCE_SETUP.md` already cover most
of the Meta path from v1, including the business-verification requirement for
going Live.

**Definition of done:** a single document covering domain/DNS, Google OAuth,
Meta app creation plus review and business verification, and email provider
setup, accurate enough that someone other than Rob can stand up an instance
from it.

### v2-17 — Member validation audit trail + attendance-triggered validation (REQ-VALIDATE-01)
**Status:** Not started (deferred). Depends on v2-6 (user tenant scoping,
non-validated role). Sequenced before v2-18 onward per Rob's explicit call
(2026-08-30) — no technical dependency forces this order, it's a
priority call.

**Correction (2026-08-31):** this item originally assumed an existing
moderator-vouch audit trail (`validated_by`, `validated_at`) that it
would extend. Confirmed against the actual code that no such trail
exists — `UsersService.validateMember()` only updates `role`, despite
`AuditService` being injected in that class and used elsewhere in it.
This item now creates the audit trail from scratch and retrofits the
vouch path to use it, rather than extending something that was never
there. Full spec in `docs/REQ-VALIDATE-01.md`.

Adds `validated_by`, `validated_at`, and a `validation_source` enum
(`vouch` | `attendance`) to `users`, all nullable. Pre-existing validated
members are left with null trail columns — there's no way to reconstruct
who vouched for them, and fabricating a value would be worse than an
honest gap. `validateMember()` is rewritten to populate all three and log
to `AuditService`, bringing it in line with the rest of its own class.
Attendance-triggered validation is then the new second path, using the
same trail: when a moderator/admin marks a non-validated member as
attended, an option in the same action validates them, recording the
marking admin/moderator and timestamp.

**Amended 2026-11-01 (Rob): automatic, not an option.** Marking a
non-validated member attended validates them, with no second gesture. The
role exists because they joined through a non-validated event invite, and
meeting them at a dinner is precisely the validation it was waiting for —
an opt-in checkbox beside the tick makes the common case two actions and
leaves the member non-validated whenever somebody forgets.

**The attendance screen calls out who is non-validated** (Rob, same date).
Automatic means the consequence happens at the moment of ticking, so the
moderator has to be able to see it coming: the row is marked, and declining
is simply not marking that person attended. Without the callout the screen
would validate people silently and the trail would be the only record that
it happened.

**Resolved 2026-11-01 (Rob): every path that writes attendance today has a
human actor, so there is no carve-out to build.** The worry was that
`v2-29`'s Facebook link credits a past event marked *Attended* through the
normal attendance path, letting a member validate themselves by linking
their own account. They cannot: both halves are admin-gated and the member
is the actor in neither. `PATCH /admin/facebook-accounts/:id/attendance` is
`@Roles(ADMIN, MODERATOR)` and `POST /admin/facebook-accounts/:id/link` is
`@Roles(ADMIN)` — and that controller is the *only* place linking happens,
because `v2-29` made matching a human decision and left the sync able only
to suggest. So a validated-by-attendance member was ticked by one human who
was there and matched by another.

What that leaves is a rule for later rather than a condition to code: the
actor recorded in `validation_source: attendance` must be a person. If
something ever writes attendance without one — a self-service check-in, an
unattended import — it must not validate, and this is the paragraph that
says why.

**Un-marking attendance does not un-validate.** Validation is a fact about
having met someone, not a derived view of the attendance row. It follows
the shape `v2-29` already uses on the same path: a NULL `attended` earns
nothing, and an already-credited member is not credited twice.

**Definition of done:** both the vouch path and attendance-triggered
validation populate the full trail and log to the audit service,
consistently; marking a non-validated member attended validates them with
no extra gesture; the attendance screen shows which members are
non-validated before anyone is marked; an attendance write with no human actor — should
one ever exist — does not validate; un-marking attendance leaves validation in place;
pre-existing validated members keep null trail columns rather than
fabricated ones; attempting to validate an already-validated member via
either path is rejected, not silently overwritten.

### v2-18 — Shared media pipeline (REQ-CMS-01.1)
**Status:** Not started (deferred). Depends on v2-17. First of the
REQ-CMS-01 batch — v2-20 (discussion) and v2-23 (event photos) both build
on this rather than inventing their own upload path.

Single `media` table (`tenant_id`, `attached_to_type`, `attached_to_id`,
`uploaded_by`, `file_path`, `caption`, soft delete) and one upload
endpoint, tagged by context. Closes the uploaded-file auth-gating gap
carried over from the v1 backlog — fixed once here instead of three times
downstream. Delivers a paste-to-upload directive wired to every rich-text
surface platform-wide (discussion, feedback, event comments,
announcements), not built per-feature.

**Non-validated members are blocked at this endpoint** — the one place to
enforce it so nothing downstream needs its own check.

**Definition of done:** `media` table and upload endpoint exist,
tenant-scoped and context-tagged; a non-validated member's upload attempt
is rejected server-side; paste-to-upload works on at least one rich-text
surface as proof the directive is shared, not per-feature.

### v2-19 — Page/block CMS foundation (REQ-CMS-01.2)
**Status:** Not started (deferred). Depends on v2-18.

`pages` and `page_blocks` tables, a block type registry (backend config
schema validation, frontend dynamic component loading), and the page
builder admin UI. Ships with two block types to prove the registry: Rich
Text and Custom HTML. Custom HTML is a sanitized allowlist
(`sanitize-html` or equivalent) — scripts, inline event handlers, and
`javascript:` URLs stripped unconditionally server-side, not raw HTML
input. Tenant admins manage their own tenant's pages; system admin can
manage any tenant's.

**Definition of done:** a tenant admin can create a page, add/reorder/
remove Rich Text and Custom HTML blocks, and it renders on the public
site; a failing-if-unfixed integration test proves the sanitizer strips
injected scripts through the actual page-save path.

### v2-20 — Block library (REQ-CMS-01.3)
**Status:** Not started (deferred). Depends on v2-19.

The full block set on the v2-19 registry: Hero, Image/Gallery, Signup
Form, Upcoming Events List, Full Event Calendar, Event Detail, Event
Register/RSVP, Leaderboard Snippet, Full Leaderboard, Member Directory,
Announcements Feed, Discussion Thread (depends on v2-22), Location
Spotlight, Location Directory, Location Ratings Summary, Feedback Board
Embed, Public Changelog Embed. Each block calls existing module APIs — no
new backend logic beyond block-level filter/count config. List-shaped
blocks share one config shape (count, sort/filter) rather than one-off
per block.

**Leaderboard Snippet, Full Leaderboard, and Member Directory are hidden
outright from non-validated members**, not merely read-only — they carry
no visibility into other members' identity or standing.

**Definition of done:** every block above is placeable via the v2-19 page
builder and renders correctly; the three person-info blocks are confirmed
absent (not just unstyled) for a non-validated member.

### v2-21 — Menu system (REQ-CMS-01.4)
**Status:** Not started (deferred). Depends on v2-20.

`menu_items` table (tenant-scoped: label, `target_type` of `page` or
`external_link`, target, order, `feature_flag`, `menu_context` of
`main`/`admin`/`profile`). Admin and Profile menus stay structurally
fixed but each entry is feature-flag gated server-side, matching the
existing `@RequireFeature` pattern — hiding is UX, the guard is the
actual enforcement. New tenants get their standard nav auto-seeded as
real pages built from v2-20 block templates on tenant creation.

**Definition of done:** menu items are DB-driven and editable per tenant;
disabling a feature flag 403s the route server-side, not just hides the
nav link; a newly created tenant has a complete standard nav with no
manual page-building required.

### v2-22 — Discussion board (REQ-CMS-01.5)
**Status:** Not started (deferred). Depends on v2-18, v2-20 (for the
Discussion Thread block).

`discussion_categories`, `discussion_topics`, `discussion_posts` with
real threading (`parent_post_id`, self-referencing — not the one-level
cap used by event comments), depth-capped rendering, photos via v2-18's
`media` table. Plugs into the existing `content_reports` system
(`discussion_topic`/`discussion_post` added to `content_type`), reusing
the current report button and mod queue rather than a parallel one.

**Non-validated members cannot post, reply, or upload — read-only,
enforced server-side on each endpoint**, consistent with their existing
event-comment restriction and the v2-18 upload block.

**Definition of done:** threaded replies with photo attachments work end
to end; a non-validated member's post/reply/upload attempts are rejected
server-side; reporting a post or topic reaches the existing mod queue.

### v2-23 — Event photo galleries (REQ-CMS-01.6)
**Status:** Not started (deferred). Depends on v2-18.

Event photos via v2-18's `media` table (`attached_to_type: 'event_photo'`).
Upload gated to `attended = true`, reusing the existing
ratings-eligibility attendance check rather than a new one. Grid/lightbox
on the event detail page; doubles as a Photo Gallery block once v2-20
exists. Same `content_reports` hook as v2-22.

**Non-validated members are excluded outright regardless of attendance**
— attendance alone does not override the restriction, even for a member
validated via v2-17's attendance path for a different event.

**Definition of done:** an attendee can upload event photos, displayed in
a grid/lightbox on the event page; a non-attendee's upload is rejected; a
non-validated member's upload is rejected even if marked attended.

### v2-24 — Cities as a toggleable event filter, tenant-scoped (REQ-CITIES-01)
**Status:** **Complete** (2026-11-07, tag `v2-24`). Sequenced before v2-25
(import) — the import script needs a settled city model rather than one it has
to work around.

**Two things below are the design as specified and NOT as shipped**, both
revised on stage and both load-bearing, so read them here rather than from the
prose further down:

1. **Turning the toggle OFF writes only the flag.** The spec had it deactivate
   every city and clear `city_id` on future events, locations and users. Both
   were wrong and compounded: retiring every city meant turning it back ON could
   find no active city to backfill to, and pressing Restore to get past that made
   whichever city the admin happened to restore first the backfill target — so
   off-then-on, the likeliest thing anybody tries, silently moved every member,
   venue and upcoming event into it. Nothing reads a city while the feature is
   off, so keeping the assignments costs nothing and is what makes the switch
   reversible. Found by Rob on stage 2026-10-31.
2. **The backfill target is an explicit default city, not "the tenant's first".**
   `cities.is_default` is a real marked row (unique per tenant on a nullable
   marker, the `root_marker` pattern), set at Admin → Cities, with the lowest id
   as the fallback when no marker exists. The enable-backfill and the new-member
   default used to disagree — one took the lowest id and the other the lowest
   *name* — so a community whose first city was not alphabetically first filed
   its existing rows in one place and its new members in another, and renaming a
   city silently moved one of them (Rob, 2026-11-01). One answer now,
   `resolveDefaultCityId`.

**The `CitiesAdminController` hole v2-12 left open is closed**: `cities` is
tenant-scoped, so the controller can no longer reach another community's rows,
and `subdomain` and its deployment-wide unique index are gone with it.

**Three defects found on stage that the suite could not have caught**, beyond
the two above: a venue or event could not be created at all while cities were
*off* (the form sent no `cityId` and the API required one); the city filter
rendered blank where it meant "All cities"; and a new venue or event opened on
an empty city box rather than the default, which is what the default is for.
The last is the one worth remembering — `is_default` shipped in `bb2e901` and
**nothing outside Admin → Cities ever read it**, so the column was correct,
tested, and connected to nothing a member or admin would ever see.

**Rode along, unrelated to cities but found in the same pass:** the calendar
SEQUENCE wrap (see below), a 48-hour invite expiry that was wall-clock rather
than elapsed, moderators unable to work the Facebook review queue, and a hero
note breaking the image row.

**The calendar SEQUENCE wrap is a v1 defect fixed in both repos** (v1 1.6.4, PR
#49). `SEQUENCE` was taken `% 999999`, which returns to zero every 11d 13h 46m
39s; after each wrap a `METHOD:REQUEST` for an event the member had already seen
carried a *lower* number and was discarded in silence, leaving whatever their
calendar held. `icsSequence` counts seconds from 2020 rather than from the Unix
epoch — epoch seconds cross the RFC 5545 signed-32-bit cap in 2038, seconds
since 2020 not until 2088. The new value far exceeds anything `% 999999` could
produce, so every client steps up across the deploy and none is stranded holding
a higher number. **It does not repair an already-stale calendar**: the invite
fires on a *transition* into Going, so a member already Going must toggle their
RSVP. Three call sites, and the third (`GET /events/:id/ics` and the guest feed)
was missed on the first pass because the sweep grepped one file instead of the
codebase.

**Known gap, carried forward:** the migration was run against a populated copy
with four communities, but `v2-10`'s recorded gap — the e2e harness builds an
empty database, so no migration in this repo is *tested* against populated data
— is unchanged.

`cities` currently has no `tenant_id` at all — the one model the v2-6
scoping pass never touched — and its `subdomain` column is globally
unique, so two tenants today would collide on city names.

> **This is a live cross-tenant write hole, not only a design gap** (found by
> Rob on stage 2026-09-14, during the v2-12 pass; left open deliberately, since
> fixing it properly is this item). `CitiesAdminController` is `@Roles(ADMIN)`
> over a global table with no tenant filter, so **any** community's admin can
> today list every community's cities, `PATCH` any of them by id to rename or
> deactivate one another community depends on, and claim a `subdomain` globally
> because the unique index spans the table. Exactly the shape v2-9 was created
> to fix — `/admin/email` was `@Roles(ADMIN)` over a global row — and the same
> class as the `member_achievements` key v2-5 fixed, where one community's award
> blocked another's.
>
> Tolerable only while every community on a deployment belongs to the operator,
> which is true of stage today and stops being true the moment anyone else runs
> one. **If this item slips past self-service, restrict the controller to the
> root tenant in the meantime** — that was the considered stopgap and it costs
> almost nothing.
>
> Smaller, same screen: the city dialog composes its subdomain hint from
> `brandConfig.baseDomain()`, which is the community's **mail** domain, to build
> what is meant to be a web host — the two things CLAUDE.md says must never be
> derived from each other. Not worth fixing separately because this item removes
> subdomain-as-host entirely. Per Rob
(revised 2026-08-31, extended 2026-09-01): **Facebook groups are dropped
entirely** — first the per-city relation, then group ids altogether, so
the table, its module and `invites.facebook_group_id` all go. Meta's API
already blocks automated group posting, so the structure served a
capability that barely worked. The `campaign_facebook` invite *type*
survives (it drives `users.inviteSource`, which is attribution, not a
group id); its group picker becomes a city picker. City filtering
becomes a **tenant feature toggle**: off, cities are invisible everywhere
and nothing requires one; on, every event, user and location requires a
city and members
choose **All** or a specific multi-select set of cities to see and be
notified about — generalizing what the personal iCal feed already did
from single-city to multi-city, applied consistently to the event list,
the calendar feed, and notification targeting. Nothing about city ever
gates RSVP, ratings, achievements, or moderation.

Adds `tenant_id` to `cities`, drops the now-meaningless `subdomain`
column, adds a `user_city_preferences` join table (no rows = "All",
replacing the single-value `calendarCityFilter` enum, which can't express
"Dayton and Cincinnati but not Columbus"), and drops
`facebook_group_config` outright.

Three decisions from the doc review that aren't obvious from the summary
above. **Every `city_id` column becomes nullable in the database** —
`events`, `users` and `locations` are `NOT NULL` today, and the toggle
can't be validation-only while they are; the business layer enforces the
requirement, since it's the only layer that knows the tenant's flag.
**Turning the toggle on backfills** every null `city_id` to the tenant's
first city in the same transaction as the flag write, so a tenant is
never observably "cities on with null city rows" — and the toggle is
refused until at least one city exists. **`calendarAutoInvite` does not
fold into the preference table**: it defaults to `none` where
`calendarCityFilter` defaults to `all`, so "no rows means All" would opt
in every member who never touched it. It narrows to an on/off and reads
its cities from the new table.

**Confirmed by Rob 2026-10-14, with one gap this item now has to close.** His
words: he built the city-URL path in v1, nobody uses it, and what is actually
wanted is filtering events by city *without* the URL. That is already what this
item specifies — `subdomain` was being dropped and subdomain-as-host removed
entirely — and it arrives at the decision from a different direction than the
2026-08-31 reasoning did (that one was about Meta blocking group posting). Two
independent routes to the same answer.

Much of the filtering also already exists: `events.service.ts:155` filters the
event list by `cityId` today, and the personal iCal feed has a single-city
filter. What this item adds is the multi-select, the tenant toggle, and the
scoping.

**What dropping the subdomains actually costs: a default, not a capability.**
Members choose their own city at **Profile → Settings** (a `cityId` select
populated from `/api/v1/cities`, written through `UpdateProfileDto.cityId`),
and choose All-vs-my-city for both the event view and auto-invites at
**Profile → Calendar**. None of that is going away.

So what is left is the *registration* default. `cityForTenant`
(`auth.controller.ts:142`) takes the first label of the tenant's host and looks
up a city by `subdomain`; finding nothing, `resolveCityId` (`auth.service.ts:99`)
falls back to `cities[0]` ordered by `name asc` — Cincinnati, on a two-city
DinnerBears.

**Three things keep that from mattering much**, and they are worth stating
because the first read of this looks worse than it is: `calendarCityFilter`
defaults to `all`, so a new member sees every city's events regardless;
`calendarAutoInvite` defaults to `none`, so nothing is mis-targeted at them
either; and the "My city only" options name the city in their own label
("Show only Cincinnati dinners"), so the wrong value announces itself at the
moment it first has any effect. A Dayton member's `city_id` is wrong until they
visit one screen, and nothing they see is wrong before then.

**Settled by Rob 2026-10-14: default to Cincinnati, options in Profile.** Which
is what happens today — most members defaulted there — so this is explicitly
*not* work. `resolveCityId` already falls back to the first city by name and the
Profile → Settings picker already exists; the behaviour after dropping the
subdomains is the behaviour now, minus a hint nobody used. No registration
prompt, no city on the invite.

What is **not** optional is the dead code: `findBySubdomainOrNull`,
`cityForTenant` and the `subdomain` reads in `bootstrap.ts` and `seed.ts` all
go with the column, or they stay as a lookup against a field that no longer
exists.

#### Retiring a city: deactivate, never delete (Rob, 2026-10-18)

**A city is never deleted. Deactivating hides it from selection and nothing
else** — `is_active` stays, the row stays, and every foreign key pointing at it
stays valid. Rob is explicit that he does not plan to delete one.

**This came out of a live failure on stage**, which is why the rule is written
down at all. Rob deactivated the day-named cities the root community had been
seeded with and restored Cincinnati and Dayton — and every location and event
still pointing at a retired city **lost its city in the UI**. Nothing was
corrupted: `CitiesService` filters `isActive: true` on every read *including
lookup by id*, while `events`/`locations` load the city through the FK relation,
which ignores the flag. So the row kept its city, the API kept returning it, and
every `mat-select` built from `GET /cities` had no matching option and rendered
blank. The event form then refuses to save at all, because `cityId` carries
`Validators.min(1)` and the control is empty.

**The rule, keyed on the tenant's toggle:**

- **Turning `feature_cities` OFF** — deactivate every city. Clear `city_id` on
  **future events, all locations and all users**, and **leave past events
  alone**. Only possible because every `city_id` column becomes nullable in
  this item (already specified above for the toggle's sake; this is a second
  reason for the same change).
- **`feature_cities` ON** — before a city is deactivated, **future events,
  locations and users on it move to an active city**, because with the toggle
  on a city is required for those to function. Past events stay where they are.

**Past events deliberately keep their retired city.** That is the whole reason
deletion is the wrong verb: a dinner that happened in Indiana happened in
Indiana, and a community that stops meeting there should not retroactively have
met in Cincinnati. It also makes this item consistent with `v2-33`'s #41 one
layer over, where a past event keeps the location name it had rather than
following a rename.

**So an inactive city must stay resolvable, and that is the part the current
code gets wrong.** Three consequences, all required for the above to work:

1. **`CitiesService` must stop filtering `isActive: true` on lookup by id.**
   Hiding a city from a *chooser* and hiding it from *resolution* are different
   questions, and conflating them is what blanked the screens.
2. **A picker lists active cities, plus the row's own current value when that is
   inactive**, labelled as such. Otherwise editing anything about a past event
   silently drops its city, and `Validators.min(1)` blocks a save that has
   nothing to do with cities.
3. **Display paths read the city from the row**, which `include: { city: true }`
   already does — so a past event's city still renders once (1) stops hiding it.

**Deactivation is not destructive, so it does not need the retype-the-name
confirmation that deleting a community uses** — but it should show what it is
about to move, per table, and derive those counts from the relation list rather
than a hand-written one. The next model to gain a `city_id` is otherwise missed,
the same way an unclassified Prisma model is caught only because
`tenant-scoped-models.ts` is exhaustive at the type level.

**Six tables carry `city_id`:** `events`, `locations` and `users` (`NOT NULL`
today, nullable after this item), plus `announcements`, `invites` and
`facebook_group_config` (nullable already; the last is dropped by this item).
Every FK is `onDelete: NoAction`, which is correct and should stay — nothing
deletes a city, so nothing needs a cascade or a `SET NULL`, and the key remains
a backstop that would refuse an unplanned delete rather than quietly emptying
columns.

**Turning the toggle back ON backfills nulls to the tenant's first city** (as
already specified), which picks up exactly the future events, locations and
users that the OFF path cleared. Past events are untouched by that backfill
because they were never nulled.

**Definition of done:** `cities` is tenant-scoped with no cross-tenant
name collisions; the feature toggle correctly makes cities either fully
required or fully invisible; a new member still lands in the first city and can
change it in Profile, unchanged from today; `findBySubdomainOrNull`,
`cityForTenant` and the `subdomain` reads in `bootstrap.ts`/`seed.ts` are gone
with the column; members can select All or specific cities
via `user_city_preferences`, applied consistently to event list defaults,
the iCal feed, and notifications; nothing uses city as an access gate; a
member with a city-limited preference can still freely RSVP to and rate
events outside it; enabling the toggle on a tenant with existing data
leaves no null `city_id` behind and no member auto-invited who wasn't
before; `facebook_group_config` is gone while `campaign_facebook` invites
still work.

### v2-25 — DinnerBears import (new tenant) (REQ-IMPORT-01)
**Status:** **Complete** (2026-11-09, tag `v2-25`). Sequenced last,
per Rob (2026-08-30).

**Outcome:** met. The whole of DinnerBears imported into a new tenant on stage
— 4,175 rows across 35 tables, arithmetic closing against the source, zero
validation errors — and the cycle was rehearsed end to end several times,
including delete-and-re-import. Three defects a fixture could not have found
came out of pointing the dry run at the live v1 database: a typed-in
reservation name imported as a foreign key and blanked on fourteen of
thirty-two events, blanked nullable columns counted as skipped rows (which
would have failed validation on a *correct* import), and `brevo_enabled`
carried across while the keys were withheld — the last of which would have let
an imported community mail every member it had just imported, using the
deployment's own Brevo account.

**Found by this item, fixed here, belonging elsewhere:** the tenant purge's
record understated what it destroyed, because a table emptied by a cascade
reports zero when the walk reaches it (`ff42b13`).

**Raised by this item, deferred:** `v2-47` — avatars and merch are deployment
data and should be tenant data. Blocks the production deployment.
Depends on v2-24 — cities import as tenant-scoped rows now, not excluded,
and each imported user's legacy single city becomes one row in their new
`user_city_preferences` set. No other technical dependency on v2-17
through v2-23 — an imported tenant works identically whether or not
blocks/pages/discussion exist yet — placed last because it's the
highest-consequence one-time operation in the project and benefits from
running against the most complete, most-tested schema rather than being
re-verified after every subsequent change.

One-time, re-runnable script importing a complete DinnerBears (v1)
database over an external read-only connection into a **new** tenant —
not root, which stays the platform's own empty tenant. Every source
auto-increment ID is remapped via per-table `Map<oldId, newId>`, since
the target database already has rows from root and any other tenants.
Full scope: accounts, invites/lineage, events/RSVPs/attendance/comments,
locations, ratings, achievements/points ledger (full ledger, not just
totals), feedback, announcements, moderation history, audit log, and
cities (per v2-24's tenant-scoped model). Explicitly excluded: email
queue/suppression (already global — deliverability is a property of the
address, not the tenant) and per-city Facebook group config (dropped per
v2-24).

**Release notes are still excluded from *this* script, but are no longer simply
dropped** (Rob, 2026-10-14). `releases` is a global table — one list per
deployment, shared by every community, which is why notes carry `{{events}}`
tokens that render per community. So v1's rows are imported **once as
deployment setup**, not per tenant: inside this script they would be
re-imported for every future customer. Doing it as a one-off also carries the
real `published_at` dates across, which the file-based importer cannot — it
stamps `NOW()` and would give four backfilled notes one shared second. See
`docs/CUTOVER_PLAN.md`.

**There is only ONE source database** (corrected 2026-10-14). This said the
script should be "built generically enough to run again later against the
second, manually-duplicated DinnerBears database in its own container…
producing a second independent tenant". No such database exists: v1 has one
production deployment and one production database, holding Cincinnati and
Dayton as `cities` rows. (Stage has its own, which is the dry-run target
below — that is v1's second *environment*, not a second community.) The
duplicate deployment that motivated this whole project was being built for a
*different group* and never reached production, so it has no data worth
importing.

Keeping the script general is still worth something, just for a different
reason: the next import is a **new customer** arriving from somewhere else, not
a second DinnerBears. So parameterise the connection and the target slug, and
do not build a second run into the plan.

**`stage.dinnerbears.com` has its own database and is the right dry-run
target** — a realistic source schema nobody minds breaking, available now
rather than at the end.

**Two columns must be carried across verbatim, not regenerated**, or the
cutover breaks silently for every member at once. `users.calendar_token` is the
identity inside an iCal feed URL members have already pasted into Google or
Apple Calendar; the host does not change, so the subscription survives if and
only if the token does. `push_subscriptions.endpoint` is the same story for web
push — same origin, so the registration stays valid if the row comes across.
Neither is mentioned in `REQ-IMPORT-01`, and nothing surfaces an error if they
are wrong: the member simply stops hearing from the app.

**Definition of done:** primary DinnerBears database imports cleanly into
a new tenant with all FKs remapped and validated; dry-run mode reports
accurate counts and writes nothing; re-running against the same target
tenant is refused rather than duplicating; the same script run against
the second source database produces an independent second tenant with no
cross-contamination.

### v2-26 — Dark page backgrounds

**Status:** Not started. Depends on v2-11, which built the token layer this
needs and then discovered the gap.

**The number is the next one free, not a claim about running order.** v2-25 is
deliberately sequenced last (the import, per Rob 2026-08-30), so this should
land before it. Renumbering to say so is no longer cheap — v2-10 is tagged and
v2-11 carries the number through six commits — so the order is stated here
instead, the same way v2-9-before-v2-8 was.

**Found on stage during v2-11's testing pass**, from a palette an assistant
generated: `{"primary":"#00d7e8","accent":"#7048e8","background":"#06101e"}`.
The derivation handled it correctly — with a dark ground the ink flips to
near-white and every measured pair passes — and the app then drew white body
copy on cream cards. The colour system was right and the app could not render
what it produced.

Three things have to change together, which is why this is its own item rather
than a fix at the end of v2-11:

- **`styles.scss` compiles `theme-type: light`.** Material's theme type is a
  build-time choice, so a runtime switch means overriding the emitted tokens
  rather than re-running the mixin.
- **Nothing overrides Material's `--mat-sys-surface` family.** v2-11 sets four
  tokens — primary, on-primary, tertiary, on-tertiary — so every card, dialog,
  menu and sheet keeps its light surface. The set that actually needs deriving
  is roughly `surface`, `on-surface`, `surface-variant`, `on-surface-variant`,
  `surface-container` (and its `-low`/`-lowest`/`-high`/`-highest` variants),
  `background`, `on-background`, `outline` and `outline-variant`.
- **27 components hardcode a light background across 145 declarations.** The
  same class of defect v2-11 fixed for text (`color: #fff` on a brand surface),
  one level over: a literal light background belongs to no community either.
  These are the long tail and the reason the estimate is not small.

**Until it lands, a dark background is refused rather than silently broken.**
`contrastWarnings` emits `kind: 'unsupported'` when white wins as the on-colour
for `--ce-surface` — the exact condition under which the ink flips and stops
matching the surfaces, so no lightness threshold is invented — and the LLM
prompt asks for a light background. The prompt's original wording, drafted in
this document, said "very light or very dark"; that is what steered the model
into the broken state, so **the draft prompt earlier in v2-11's section is
wrong and should not be copied from.**

**Worth deciding as part of it:** whether "dark background" means a community
choosing dark colours, or a per-visitor dark mode following
`prefers-color-scheme`. They are different features — the first is one palette
the community picks, the second is two palettes every community needs — and the
token layer supports the first far more naturally than the second.

**Definition of done:** a community can set a dark page background and every
surface follows it — cards, dialogs, menus, form fields and the admin screens
included — with no literal light background left in a component. The
`kind: 'unsupported'` warning and its prompt wording are removed in the same
change, since they exist only to describe this gap.

### v2-27 — One way to send an email

**Status:** Half done. **The claim step landed on 2026-10-10** as
`bugfix-dispatcher-claim`, carved out and run ahead of everything else because
it fixed a live double-send rather than refactoring anything. The unification
below is untouched and still open. No dependencies; can land whenever. Numbered
next-free rather than as a running order, like v2-26 — it belongs before
v2-25, which is deliberately last.

**What the claim settled** (`email-dispatcher-claim.e2e-spec.ts`): one
conditional UPDATE per message, `pending` -> `sending`, whose row lock is the
whole mechanism — two dispatchers racing serialise, the loser matches nothing,
and `updateMany`'s count answers "is this mine". Claiming per *message* rather
than per batch is what makes the count sufficient; a batch claim can only say
how many of twenty rows it won, not which, and would need a per-run token
written into the row and read back.

Three things followed from introducing the state, and the second is the one
worth remembering:

- `releaseStaleClaims` is the way out of `sending`. A dispatcher killed
  mid-send leaves a row nothing would ever select again, so trading a
  double-send hazard for a silent-loss one would not have been a fix. Ten
  minutes, counting the abandoned attempt so a message that reliably kills the
  dispatcher cannot loop. **A reclaimed row may already have been sent** —
  accepted knowingly, because that window needs a crash between the provider's
  200 and the next write, where the alternative loses an invite with no trace.
- **A sweep by age is only as safe as the ceiling on a legitimate claim.** Both
  provider sends were bare `fetch`, inheriting undici's 300-second default, so a
  batch could have held its last claim for an hour and a half and any sane sweep
  would have been reclaiming rows a live dispatcher was still working through.
  `EMAIL_SEND_TIMEOUT_MS` bounds them at 30s. A timeout that looks like a
  nicety was load-bearing.
- `cancelEmail` wrote `cancelled` over whatever the row held. On a `sending`
  row that denies mail which went out, and the dispatcher's own write would
  overwrite the cancellation anyway; it now acts on pending, failed and blocked.

**Found by the concurrency test rather than by reading the code:**
`getOrCreateConfig` was a read-then-create, so two dispatchers reaching a
community's *first* message together both inserted and the loser crashed the
whole run on `uq_email_provider_config_tenant`. Reachable before this item
too — the cron and the flush button on a brand-new community. It re-reads on
P2002, because the unique key is `tenant_id` and the scoping extension may not
merge a tenant into a `where` on a unique key, so an upsert would have had to
name the tenant by hand.

**This item's migration was tested against populated data** — the first in
this repo that was, and CLAUDE.md still records that gap as open for the rest.
The recipe is cheap enough to repeat: build the table at its *pre*-migration
definition in a scratch database on the e2e MySQL, insert a row holding every
value the change touches, pipe the migration file in verbatim
(`docker exec -i dinnerbears-mysql-test mysql -uroot -ptest <db> < migration.sql`),
and read the rows back. It cost about five minutes and changed the migration.

Three findings worth keeping, and the third only surfaced because Rob asked
whether the *column* needed to go mid-table, having read the ENUM reasoning as
being about fields.

**1. MySQL converts an ENUM by string value, not by its stored ordinal**, so
inserting a value mid-list does not corrupt existing rows — the failure
everybody expects, and not the real one.

**2. The real one is that a mid-list ENUM insertion rebuilds the table.**
InnoDB refuses it in place ("Cannot change column type INPLACE. Try
ALGORITHM=COPY") and copies every row under a write lock. `sending` is appended
for that reason, and the tidier declaration order it gave up was buying nothing
— no query orders by that column.

**3. `ALGORITHM=INPLACE` is the wrong assertion for ADD COLUMN, and asserting
it caused exactly the harm finding 2 avoided.** For a column type change
INPLACE is the cheap path; for ADD COLUMN it means "rebuild, but allow
concurrent DML", so the metadata-only path is `ALGORITHM=INSTANT` and naming
INPLACE opts out of it. The first version of this migration therefore refused
to rebuild `email_queue` for the ENUM and then rebuilt it one statement later
for the column. **The same clause means different things on adjacent lines**,
which is the part worth remembering. `LOCK=NONE` is also rejected outright
beside `ALGORITHM=INSTANT`, so the ADD COLUMN carries no LOCK clause.

The column *position* was never the cost — MySQL 8.0.29 lifted the "instant
add must be last" restriction, so `AFTER send_after` is instant on 9.7 anyway.
It was dropped because it bought nothing and appending keeps the statement
instant on 8.0.12–8.0.28 too.

**How each claim was checked**, since all three are about whether a table got
rewritten and nothing in the statement's success says so.
`information_schema.INNODB_TABLES` answers it two ways: `TABLE_ID` changes on a
rebuild and survives a metadata-only change (appending an ENUM value kept it,
a forced mid-list COPY bumped it), and `TOTAL_ROW_VERSIONS` increments on an
instant change (1 after `ADD COLUMN ... ALGORITHM=INSTANT`, 0 after the INPLACE
version, i.e. rewritten). Note the counter only moves on a table that *has*
rows — it reads 0 on an empty one either way, which is briefly alarming and
means nothing.

**Not verified on stage yet**, and the stage pass has one thing worth doing by
hand: the `sending` chip and its filter option on Admin → Email were not
rendered in a browser, because the state is transient by design. Setting a row
to `sending` with a stale `claimed_at` shows both, and the sweep then returns it
to the queue within ten minutes, which is also the only way to watch that
recovery happen.

**Rob's question, 2026-09-07:** "Why do we send some emails immediately but
queue others? Should immediate sends go in the queue too and just start it up,
so there is only one way to send messages?" Yes, with one prerequisite that
turns out to be a bug already present.

There are two send paths. `EmailService.sendNow` goes straight to the provider
and is used in five places — password reset, email verification, the
account-locked security alert, and two event confirmations — all of them things
a person is watching a screen waiting for. `EmailService.queue` writes a row
that `EmailDispatcherService` drains every five minutes, twenty at a time,
ordered by priority then age, grouped per community so each one's provider
config and counter are loaded once.

**The duplication has already cost us.** `sendNow` counts its own sends, and
before v2-9 it did not — password resets and verifications were invisible to
the daily counter entirely. The dispatcher's counter write is a *delta* rather
than an absolute purely because a second writer exists; that comment is a long
apology for having two paths.

**The prerequisite was that the dispatcher had no claim step** — done, see
the status above; kept here because it is the reasoning that put it first. It
selected rows `WHERE status = PENDING`, sent, and only then wrote SENT/FAILED.
Nothing marked a row as in-flight. That is safe only while exactly one
dispatcher runs, and **that was already not true**: Admin → Send Now calls
`dispatchPending` from a request, so an admin pressing it while the cron was
mid-run could double-send. Latent then, routine under any change that
dispatches more often.

So the first change was an atomic claim -- `updateMany` from PENDING to a
SENDING state conditional on the row still being PENDING, then send only what
was actually claimed. **That was worth doing on its own**, before and
independently of any unification, because it fixed a live hazard. It shipped
that way on 2026-10-10.

**Then unify, but keep the send synchronous for the waiting-user cases.**
Enqueue-and-return would let a request succeed the moment the row is written,
so a member is told to check their email before anything has been attempted --
giving up precisely what `sendNow` exists for. The shape that keeps both: one
queue, one counting path, one place for branding and suppression, and for a
reset the request claims and dispatches that single row itself and reports the
real result.

Ordering needs no change. The queue is `priority ASC, createdAt ASC`, so an
immediate message at priority 0 goes first rather than queueing behind fifty
event reminders.

**Definition of done:** one code path writes email, and `sendNow` is either
gone or a thin wrapper that enqueues at top priority and dispatches its own
row. ~~Two dispatchers running at once cannot send the same row twice, proven
by a test that runs them concurrently.~~ — **met 2026-10-10**; the proof is
the three concurrency cases in `test/email-dispatcher-claim.e2e-spec.ts`, which
fail as 12-messages-becomes-24-sends with the claim gate removed. The daily
counter has a single writer and the delta workaround is removed. A password
reset still fails loudly in the request that asked for it, rather than being
accepted and lost.

**What remains is therefore the unification alone**, and the delta counter
comment is still the long apology for having two writers that it was before.

### v2-28 — Search indexing and link-preview metadata, per tenant

**Status:** Not started. No dependencies; can land whenever. Numbered next-free
rather than as a running order, like v2-26 and v2-27.

**Rob's call, 2026-09-18**, while reviewing v2-13: there should be a tenant
setting for search indexing metadata. Right and larger than it first looks —
the deployment has no `robots.txt` at all, no `<meta name="description">`, and
no Open Graph or Twitter card anywhere. `<title>` is the only head tag branding
drives (`BrandConfigService.init`).

It is three things wearing one label.

**1. Indexing control, where the per-tenant answers genuinely differ.** The
root/marketing tenant exists to be found. A private members' community almost
certainly wants `noindex` — its login page in a search result serves nobody. The
demo tenant (v2-14) definitely does: it is wiped nightly and is duplicate
content besides. This is the half that is missing entirely, and the half with a
privacy flavour rather than a marketing one.

**2. Descriptive metadata**, which is the part the setting is obviously *for*:
description, Open Graph, Twitter card — what renders when somebody pastes a
community's URL into Slack or iMessage. Per-tenant content, and the ordinary
`app_config` + branding-payload shape, resolved most-specific-first with a
deployment default, exactly like the contact addresses in v2-6.

**3. Delivery, which is the whole difficulty and the reason this is its own
item.** The obvious implementation is to mirror what `<title>` already does and
set it from branding at runtime. **That does not work, and it fails in a way
that looks like working.** Google executes JavaScript; the link-preview crawlers
do not. Slack, Facebook, LinkedIn, iMessage and Twitter fetch raw HTML and never
run a script, so Open Graph written into the DOM by Angular is invisible to
every one of them — which is the main thing anybody wants this feature for. It
would be verifiable in DevTools and broken everywhere it counts. And
`robots.txt` cannot be done in Angular at all: it is a separate file fetched
before any page.

So the real work is server-side, resolved per `Host`:

- **`robots.txt` as an API route** — cheap, and it is the half with the privacy
  flavour. Needs an nginx `location` ahead of the SPA `try_files`, since nginx
  serves the webroot directly today.
- **Per-tenant `index.html`** — the expensive half. nginx serves it statically
  (`try_files $uri $uri/ /index.html`), so making the head vary per tenant means
  routing HTML through the API, nginx SSI, or Angular SSR. Three real options and
  the item should pick one deliberately; SSR in particular is a much larger
  change than the feature asking for it.

**Already landed against this, in v2-13:** the entrypoint writes a
deployment-wide `robots.txt` at container start, `Disallow: /` when
`IS_STAGE=true` and permissive otherwise. That settles only the stage/production
question — one file cannot answer for several tenants on several hosts — and is
what this item replaces with a per-tenant answer. It was worth doing early
because stage is a public host serving test data and was crawlable, and because
without the file `/robots.txt` answered 200 with the SPA's HTML.

**Definition of done:** a community's admin can set its description and social
preview text and choose whether it is indexed; the values are served in the HTML
a crawler receives without executing JavaScript, verified by fetching the page
with scripting disabled rather than by reading DevTools; `robots.txt` answers
per tenant; stage stays `Disallow: /` however an individual tenant is
configured.

### v2-29 — Port v1's Phase 39 (Muse API + Facebook RSVP sync)

**Status:** **Complete** (2026-10-24, tag `v2-29`). **On the cutover critical
path, item 5** — see the running order at the top. Verified on stage with a
full Muse run, the role off switch, and **two communities mirroring Facebook
independently**, which is the definition-of-done clause a single-community run
cannot exercise.

**Not exercised on stage, recorded rather than implied:** the private-venue
redaction (e2e only — a dinner at a private location withholding its address
and photos, and showing them once the community opts in), the link carry-over
crediting a past attendance with points, the page/API headcount agreeing where a
guest cancelled, and the 120/min throttle. Each is covered by the suite; none
has been seen on the deployment, and this item's own history is that stage
found what the suite could not five separate times. Depends on v2-5 (scoping), v2-6 (users scoped) and
v2-9 (per-community email, for the sync's confirmation mail). **`v2-34` now
runs ahead of it** (Rob, 2026-10-20) so the sync's refusals write to the
inbound log from the start rather than being retrofitted — see that section for
the record's shape, and the bullet below for what this item owes it.

v1 shipped this on 2026-09-29 as v1.6.0, after this repo forked. **Muse is an
outside app that creates the community's Facebook events**, reads their Going
lists, posts invite links there, and pushes the lists back so the website holds
a merged headcount. DinnerBears depends on it now, so cutting over without it
would turn the Facebook mirror off.

**The spec is v1's `docs/PORT_TO_COMMUNITYEVENTS.md`**, which carries the full
rule set, the API contract, the four migrations and a per-column "import into
v2?" table. v1 code is never copied across — this is re-implemented from that
section. `docs/MUSE_API.md` comes over as-is. The 35 e2e cases in v1's
`api/test/integrations.e2e-spec.ts` pin the behaviour and should be ported too.

Four tables arrive: `api_tokens`, `event_facebook_links`, `facebook_accounts`,
`facebook_event_attendees`. What changes in v2:

- **All four are tenant-scoped** and must be classified in
  `tenant-scoped-models.ts` — the build refuses to compile until they are.
  Uniques become per-tenant: `(tenant_id, facebook_event_id)` and
  `(tenant_id, facebook_user_id)` / `(tenant_id, profile_url)`, so two
  communities may share a Facebook event or a Facebook person.
- **The token identifies the tenant, not the Host header.** `api_tokens` gains
  `tenant_id` and the guard resolves the community from the token's own row —
  an integration call carries no session. Muse then changes only its base URL
  and token per community. This is the one design point that does not survive
  a literal port.
- **`api_tokens` rows are not imported.** They would need a tenant anyway, and
  tokens are reissued in v2.
- **The automation-account conflict, which needs deciding before the schema is
  written.** v2 allows exactly one non-human account per tenant
  (`users.is_service_account`, see CLAUDE.md), and Muse is a *second*. Either
  relax "exactly one" or model integration accounts separately. Whichever is
  chosen, Muse accounts need the protections service accounts already have:
  excluded from ban, delete, hard-delete and the inactivity sweep, and hidden
  from the directory, leaderboard and member search.
- **Facebook groups are free text on each link** (`facebook_group`), not a
  foreign key, so v2-24 dropping `facebook_group_config` does not conflict.
- **Bans already exist well enough** to port rule 13 (a banned or deleted
  member keeps their Facebook link, is reported in `warnings`, and is never
  added or counted) — v2 inherited `UserStatus.SUSPENDED` and the admin ban
  path. `v2-30` enriches that later and is not a prerequisite.

**Onboarding docs are part of this item, not a follow-up** (Rob, 2026-10-23).
`docs/TENANT_ONBOARDING.md` gains a Muse section: how a community gets an
integration account and a token, what to do with them, and a ready-to-paste
**Muse setup prompt** so whoever runs Muse can configure it without reverse
engineering the API doc. `docs/MUSE_API.md` is the contract and is not that --
it tells you what the routes are, not how to get started.

**The Facebook account is Muse's, never ours** -- confirmed against v1's code
rather than assumed. Nothing in these four tables holds a Facebook credential:
the only token here is our own `cet_` token so Muse can call us, and the sole
Graph API calls in all of v1 are Facebook *Login* verifying a sign-in. We store
Facebook *people* (`facebook_user_id`, `profile_url`) and group names as free
text, and never a way to act as anybody.

That is what makes per-community Muse work without the operator joining
everybody's Facebook groups (Rob's concern, 2026-10-23): because the token
identifies the tenant rather than the Host header, a community's own admin runs
their own Muse against their own Facebook account and their own groups, reaching
only their own data. One shared Muse would be the arrangement that requires the
operator inside every community's groups, and nothing here pushes toward it.
**Put no Facebook credential in the schema.** If app-level credentials are ever
genuinely needed, `tenant_secrets` is already the right shape -- scoped,
encrypted, resolved most-specific-first -- so it is a row rather than a
migration. Worth knowing the ceiling, though: Facebook's Groups API does not
really let an app create events in a group, which is *why* Muse drives a human
account, so "one Muse across every community" is probably not reachable by any
schema choice.

**Not blocking for the cutover.** DinnerBears is the only production community
and Rob is already in its groups; a couple of others may exist on stage for
testing. Parity is "DinnerBears has Muse", so the multi-community Facebook
question does not have to be answered here.

**Today's scope is the account and its token** (Rob, 2026-10-23) -- the `muse`
role, the integration account, `api_tokens` and the guard. A setup *wizard* is
explicitly out, and is filed as `v2-44`.

**Two rules settled by Rob, 2026-10-23, after the first build.**

**The headcount subtracts cancelled guest links, and the two totals must
match.** The event page had always subtracted them; the API's `totalGoing` had
not, so the page could read one lower than the number Muse writes into a
Facebook description. They are the same claim about the same dinner and a
restaurant booking is made from one of them. The rule as Rob put it: the count
is *website members going + Facebook-only people going*, and a cancelled guest
is neither. If Facebook drops by one, the API drops by one.

Note what this does **not** change: Muse still cannot remove a member who
marked themselves Going (rule 8). It removes only RSVPs the sync itself made,
and strips the Facebook +1s from the rest. A member who drops off Facebook but
said yes on the website stays, which is why "the totals match" is about
cancelled guests rather than about the sync gaining removal powers.

**Linking carries over immediately (rule 14), in two halves.** The moment an
admin links a Facebook person to a member, upcoming dinners that person is
Going to on Facebook become Going RSVPs, and past dinners where they were
marked *Attended* become attended RSVPs **through the normal attendance path**
-- so points, the coordinator award, event achievements and Secret Dinner all
land exactly as if they had been a member on the night. The attendance already
happened; it should count.

Three guards, each of which was a way to get this wrong: a NULL `attended` is
"not marked" and earns nothing (it is not "did not come"); a member already
marked attended is skipped rather than credited twice; and the +1 merge reads
**every** account the member has, not just the one being linked, because
somebody with two Facebook profiles is one person at one table.

`applyMemberRsvp` is shared by the sync and the carry-over deliberately -- they
are the same question asked at two moments, and the ways they could drift are
the expensive ones: a +1 counted twice, or a member's own guest list
overwritten. The carry-over runs **after** the link is committed and its
failure does not undo the link: an admin who pressed Link must not be told it
failed when the mapping was saved and only the back-fill broke.

**Muse is stage/prod aware and holds a schedule per tenant** (Rob,
2026-10-23), which is what the per-community token design assumed -- it changes
only its base URL and token per community. So the stage pass can be a real Muse
run rather than curl.

**Definition of done:** the Muse API answers identically to v1's contract on a
community's own host; a token opens only the Muse routes and only for an active
account holding that role; the sync's rules are pinned by the ported e2e suite;
two communities can mirror Facebook independently with no cross-tenant read or
write.

### v2-30 — Ban records

**Status:** Not started. **Not on the cutover critical path** — v1 does not have
this feature either, so going live without it is parity. Moved here from v1's
Phase 40 on 2026-10-01, before any v1 code was written.

A permanent record of every ban, so somebody banned is recognised if they come
back: name, every email address, Google/Facebook login ids, linked Facebook
sync accounts, who banned them, when, and an optional reason — **kept even when
the account is deleted**. Sign-up and invite redemption matching a record are
blocked and audited; invites to a banned address are refused; a forceful ban no
longer frees the address for re-use; an admin Banned list with Unban. A Meta
Facebook-Login deletion request drops only the Facebook *login* id from the
record, not the record.

**A ban is community-wide, not deployment-wide** (Rob, 2026-10-01). The table is
tenant-scoped. This is not a new policy — DinnerBears runs Cincinnati and Dayton
as separate databases today, so a ban in one has never bound the other, and
scoping keeps that identical through the cutover rather than silently widening
it. One community's moderation judgment must not bind another's, and an operator
imposing bans across customers' communities is a different product.

Three things follow, and the first is a trap:

- **The record holds identifying data as values, never as a foreign key to
  `users`.** The whole point is surviving the account's deletion, and an FK does
  the opposite — it either cascades the record away or blocks the delete. Email,
  login ids and linked account ids are copied in as columns. `banned_by` may
  stay an FK and should be nullable, as `audit_log.user_id` already is.
- **Purging is automatic.** `purgeTenantRows` walks `TENANT_SCOPED_MODELS`, so
  once classified, tenant deletion and demo expiry both sweep it with no special
  handling. A ban created inside a seven-day demo dies with the demo, which is
  correct.
- **The asymmetry with `email_suppressions` is deliberate — do not "fix" it.**
  Suppressions stay global because deliverability is a property of the address;
  bans are scoped because moderation is a property of the community. So somebody
  banned in Dayton still receives mail from Cincinnati. It will read as an
  inconsistency to whoever sees it next, so say so where the table is defined.

**Definition of done:** a ban survives the account's deletion; sign-up and invite
redemption against a matching record are refused and audited; the record is
invisible to and unmatchable from any other community; a Meta deletion request
removes the Facebook login id and leaves the rest standing.

### v2-31 — A real email log

**Status:** Complete (2026-10-03). Not a blocker, pulled forward by
Rob. Pairs with `v2-27` but is deliberately separate: that item is about the
*send* path, this is the *read* path.

**Rob's call, 2026-10-01:** the admin email screen should list every message the
community has sent, not only what is queued.

Half of that already works and the other half does not. `GET /admin/email/queue`
returns rows of every status, and `v2-14` made `sendNow` write its own row
(`recordImmediateSend`), so password resets, verifications and the rest are no
longer invisible. But the endpoint is `findMany({ orderBy: { createdAt: 'desc' },
take: 100 })` — **no pagination, no search, no date or status filter.** At
DinnerBears' volume a hundred rows is a day or two, so "did this member get their
invite" stops being answerable almost immediately, which is exactly the question
an operator opens this screen to ask.

So: paginate it, and let it be searched by recipient and subject and filtered by
status and date range. The screen is a queue today and should read as a log with
the queue visible inside it — pending and failed still need the existing flush,
retry and cancel actions, which are about work rather than history.

Worth settling in the same item: **how long a sent row is kept.** Nothing prunes
`email_queue` today, so it grows without limit and carries `html_body` as
LongText — the log is the reason to keep rows, and the body is what makes that
expensive. Keeping the metadata far longer than the rendered body is the obvious
shape.

**Definition of done:** an admin can find any message the community has sent by
recipient, subject, status or date, however long ago, without the row cap hiding
it; pending and failed mail keeps its existing actions; retention is a decision
that is written down rather than "forever by accident".

---

### v2-32 — A channel from a community to the operator

**Status:** Complete (2026-10-09). Raised by Rob
2026-10-03, who asked two questions the codebase answered "no" to: can a
root-tenant admin get feedback about errors or issues with the site, and can a
non-root admin send anything to the system admin.

**Two tables, deliberately not one, and `feedback` is untouched.** Rob settled
the shape on 2026-10-04: *"Feedback is always scoped."* A member wrote that
having consented to their own community's admins reading it, and forwarding it
to the operator would change the audience after the fact. What crosses a
boundary is what its author wrote **in order to** cross one.

#### Where the boundary sits (revised 2026-10-04)

Rob moved it once more: **"Feature request and bug reports should be global and
only general comments should be tenant scoped."**

The line is *what the report is about*. A bug and a feature request are about
the **product**, so both belong to whoever builds it and both are worth every
community seeing. A general comment is about a **community** — its venues, its
schedule, its people — and has no audience outside it.

**This had to be a table boundary and could not be a column on `feedback`.**
Scoping here is per *model*: a model is in `TENANT_SCOPED_MODELS` or
`GLOBAL_MODELS` and the extension applies to all of it. That is deliberate — a
predicate that applied to some rows of a table and not others is exactly the
kind of isolation nobody can confirm by reading a query. So `system_bugs` was
renamed `system_reports` and took a `category`, and `feedback` now refuses
anything but `comment`.

**Existing `feedback` rows are deliberately not moved.** Their authors wrote
them inside a community, for that community's admins, before any of this
existed. Migrating them would retroactively widen the audience of writing that
was never offered a choice about it. They stay where they are, stay readable
there, and `feedback_category` keeps all three values because it still
describes them.

#### `system_reports` — the shared board

Filed by any member of a non-demo community, read by the admins of every other
non-demo community, triaged only by the system admin on the root tenant. Holds
bugs and feature requests.

**Demo communities are excluded at both ends, and this is the load-bearing
guard.** `demo.service` creates a demo's requester as an `ADMIN`, so "any tenant
admin" and "anybody who filled in the demo form" are the same set of people.
Without `NonDemoTenantGuard`, every stranger who asked for a demo could read
every defect report ever filed, free text included — the same privilege the
v2-14 rewrite existed to remove. `RolesGuard` cannot see this distinction: it
answers what a role may do, never who holds it.

**Any member may file; only admins may read the board** (Rob, 2026-10-04). It
was admins-only at first, on the argument that an admin can tell a platform
defect from their own community's misconfiguration — true, and not a reason to
refuse the report, since the person who hits a bug is usually the member it
happened to and routing them through an admin loses the detail or the report.
Reading stays with admins because the board carries every other community's
operational detail in free text, which a member reporting their own experience
has no need of.

**The reporter is named to three audiences in three ways** (Rob, 2026-10-04):
their own community sees the full name; another community sees "a member of
another community" with **no community name either**, since naming it would
disclose the deployment's customer list to anyone who obtains a tenant; the
operator sees name and community both, because answering a report means knowing
who hit it and where.

**"Member", not "admin", in that middle line** — Rob caught this. "Admin" would
be the more accurate word, and the accuracy is the problem: the role is
information about another community's structure, and where that community has
one or two admins it narrows the set far enough that timing could name the
person. It is also the term the release credit line already uses. The operator's `admin_note` is never on anyone else's
copy — it is where "duplicate of X" and "their DNS is wrong" get written.

**The warning on the form names the audience, not just the destination.** Rob's
first draft said it goes to the developer; under the visibility rule above that
understates it, and somebody told "this goes to the developer" will write things
they would never post to a shared board. The notice says every community's
administrators can read it.

#### `demo_feedback` — what a demo visitor thought

Submitted inside a demo by its own admin (who is the visitor), read by them and
by the operator, never by another community — the opposite audience from the
board next door, which is why it is a second table rather than a flag on the
first.

**It is a survey, not a comment box** (Rob, 2026-10-04): an overall 1–5, whether
they would run their own community on it (yes/maybe/no — three values because
"maybe" is the commonest honest answer after a week and collapsing it loses the
difference between nearly convinced and not), what worked, what got in the way,
and anything else. One free-text box asked the visitor to work out for
themselves what was worth saying, which is how a feedback form comes back empty
or comes back "it was fine".

**Every question is optional and at least one is required.** A survey that will
not submit until one more box is filled is one that gets abandoned, and a
partial answer from somebody who used the product for a week beats a complete
answer from nobody. The rule lives in the service: the DTO cannot express
"unless one of the others", and a database CHECK naming the columns would need
rewriting whenever a question is added.

**Global because a demo is deleted within a week.** `purgeTenantRows` erases
every scoped row belonging to it, so a visitor's verdict written into the
scoped `feedback` table would be destroyed at exactly the moment it became the
only record of the trial. `demo_label` is written at submission time and is the
only thing that still says which demo a surviving row came from.

#### Every foreign key is `ON DELETE SET NULL`

Both tables are global and point at the scoped `users` and `tenants`. A
restrictive key would block `purgeTenantRows`, which walks only the scoped model
list and so would never clear it — deleting a community would fail on a report one
of its members filed years earlier. `tenant-scoped-models.spec` does not catch
this: it checks scoped→scoped keys only. **`releases.created_by` is the same
shape today** and is merely unreachable, since only root-tenant admins author
releases and the root tenant cannot be deleted.

#### What this unblocks

The release credit line, which shipped in `25e70da` and was inert: the operator
could only link resolved feedback from the root tenant, which has no members
filing tickets. A bug filed here and linked to a release now credits its
reporter **by name in their own community** and as "a community member"
everywhere else — the rule Rob set on 2026-10-03.

#### Confirmed on stage, both directions (2026-10-05)

Not just in fixtures. Report #3 was filed by Rob in `stagertippenhauer`,
marked `shipped` against release `2.0.0` by the automation account, and the
same release then read:

- **`stage.rtippenhauer.com`** — his full name;
- **`stage.communityeventsproject.com`** — "a community member".

One release row, one blob of imported markdown, two different thanks lines.
That is the property the whole design exists for, and it is the one the e2e
could only assert against a fixture.

The API side was checked from root first (`linkedFeedback: []`,
`anonymousCredits: 1`) before the UI confirmed it, so the anonymisation is
known to happen in the payload rather than in the rendering.

**Automation cannot publish a release**, deliberately — `ReleasesAdminController`
admits it for drafts and unpublish only, and the member-facing `/releases` list
filters to published. So the draft had to be published by hand before the
Updates page would show any of this.

#### Verified by breaking it

The isolation holds **two independent ways**, found by sabotaging each in turn
and watching the suite stay green: the author lookup runs through the *scoped*
client, so another community's reporter returns no row at all, and the
projection separately compares `reportedByTenantId` against the viewer's. Only
with both removed does `never names the reporter to another community` fail —
and it then fails printing `"fullName": "Root Admin"` into the other
community's response.

#### Still open

- **The follow-up survey** Rob wants mailed before or just after a demo is
  deleted. Deliberately not built: mailing somebody later means keeping an
  address past the demo and past `demo_requests`' own seven-day window, which is
  a retention decision to be made rather than inherited. Nothing stores one
  today. Whoever builds it should know the send must happen from *outside* the
  demo, since `sendingIsBlocked()` refuses mail on `is_demo` — which is already
  how the confirmation mail works, being sent before the demo exists.
- **No reply path.** The operator sets a status and writes a private note;
  nothing is sent back to the reporter. `feedback_notes` is scoped and cannot
  hold a conversation about a global row.

**Not on the cutover path.** DinnerBears does not have this today, so going live
without it is parity rather than regression — the test the running order uses.

### v2-33 — Port v1's five outstanding bugfixes

**Status:** **Complete** (2026-10-19). Implemented 2026-10-15, merged
2026-10-16, and all six stage checks passed 2026-10-19 — #45 by a real Gmail
Accept routed through a second domain. **On the cutover path**, by the running order's own
test: every one of these is fixed in DinnerBears production today, so shipping
v2 without them is a regression rather than parity. They were previously
treated as "bugfixes may still land in v1, they port cheaply" and never written
down here as work.

**The spec is v1's `docs/PORT_TO_COMMUNITYEVENTS.md`**, one section per fix,
each naming the v1 PR and its test file. That file is authoritative and this
section does not restate its rules — see the note in `docs/CUTOVER_PLAN.md`
about why duplicating it is what let two fixes go unnoticed for a fortnight.
**Last reconciled against v1 v1.6.3** (2026-10-14).

**All five were verified as live defects in this repo on 2026-10-14**, rather
than assumed from the port doc's `Ported: No` column:

| v1 PR | Fix | Where it is broken here |
|---|---|---|
| #41 | Upcoming events follow their location's name/address | `locations.service.ts` never writes `locationName`/`locationAddress`; no refresh path exists at all |
| #42 | Creating an event as Published sends the auto-invites | `sendPublishInvites` is called only from `update`, gated on `!wasPublished && status === PUBLISHED` (`events.service.ts:501`). `create` never calls it |
| #43 | Release-note placeholders filled in on the login splash | No substitution helper exists; only `updates.component.ts` touches the tokens, so the splash prints `{{points}}` literally |
| #45 | Gmail calendar replies (Accept/Maybe/Decline) are recorded | `extractIcalFromEmail` treats a readable `BEGIN:VCALENDAR` as un-encoded and strips only soft line breaks, so Gmail's `PARTSTAT=3DACCEPTED` never decodes (`calendar.service.ts:550`) |
| #47 | The assigned member can mark their reservation made | `setReservation` already implements `callerIsAssignee` as a self-confirm (`events.service.ts:1785`), but its only route is `@Patch(':id/reservation')` under `@Roles(ADMIN, MODERATOR)` — the member it was written for gets 403 |

**#45's comment is the interesting one**, and the reason to read the code rather
than the diff. v2 does not lack the reasoning; it has a long, confident comment
explaining that a matching `BEGIN:VCALENDAR` proves the block was never
quoted-printable. That is true of most senders and false of Gmail, which sends
a readable marker *and* `=3D` escapes. The fix is to branch on whether `=3D`
is present, because a full decode of clean iCal corrupts `PARTSTAT=ACCEPTED`
(`=AC` reads as an escape) — so neither "always decode" nor "never decode" is
right, which is why the wrong answer looked reasoned.

**Three need more than the v1 diff, because v1 had no tenants:**

- **#45** — the iCal UID (`dinnerbears-event-<id>@…`) and the organizer address
  have to identify the *tenant*, not just the event. A reply arriving at the
  deployment's `calendar@` must resolve to one community before an RSVP is
  written, and the handler runs outside any request so it has no ambient tenant.
- **#43** — substitution has to use the *tenant's* terms, and must cover every
  surface that renders a release note rather than the two v1 had.
- **#41** — naturally tenant-scoped, but v2's enrichment path must write through
  the same helper as the manual edit or the rename case stays broken.

**#45 is also invisible when it fails**, which v1 flags and did not fix: a
dropped reply is a container log line and nothing else. The failure mode is a
member who replied and whose RSVP silently did not change. **That visibility is
`v2-34` and is deliberately not part of this item** (Rob, 2026-10-14) — fixing
the decode is what restores parity with DinnerBears, which is this item's test,
and an admin-visible inbound record is new capability v1 never had. Do not let
it grow the branch.

**Two defects of our own ride along**, both found on 2026-10-14 while working
out how to import v1's release notes, and both on the same surface as #43:

- **`whats-new.service.ts` can show the wrong release as newest.** It takes the
  latest with `orderBy: { publishedAt: 'desc' }` and no `id` tiebreaker;
  `releases.published_at` is `DATETIME(0)`, and the notes importer inserts every
  file in one sequential loop with `VALUES (…, NOW(), …)`. One note at a time
  never ties, which is why this has never shown; importing v1's four backlogged
  notes on one boot puts them all in the same second and the "latest" becomes
  whatever the engine returns. **This is `v2-31`'s pagination tie exactly** —
  same `DATETIME(0)`, same missing tiebreaker, and there the symptom was rows
  repeating and vanishing between pages. Fix the announcements query two lines
  below at the same time: same shape, less exposed only because announcements
  are written one at a time by hand.
- **`ReleaseNotesImporterService` relies on unsorted `fs.readdir` order.** It
  filters `.md` files and loops without sorting. Alphabetical order happens to
  be right for every version so far and stops being right at `1.6.10.md`, which
  sorts before `1.6.2.md`.

**Definition of done:** all five fixed, each with the v2 equivalent of the v1
test named in the port doc, and the three tenancy wrinkles above addressed
rather than ported literally. The two ride-along defects fixed, with a test
that imports several notes in one pass and asserts the newest wins.
`1.6.1.md`, `1.6.2.md` and `1.6.3.md` copied into `api/release-notes/` as part
of this item — they describe these fixes, and `docs/CUTOVER_PLAN.md` explains
why a note may not land before its feature. A Gmail-shaped calendar reply (readable marker,
`=3D` escapes) records an RSVP against the right community. v1's port doc rows
for #41, #42, #43, #45 and #47 go to `Ported: Yes` — that edit is in the other
repo and is part of this item, not an afterthought.

**No schema changes**, in v1 or here, which is what makes this one branch rather
than five.

**#45 verified on stage 2026-10-18** — a real Gmail Accept, on a tenant at
`stage.rtippenhauer.com` whose mail domain is `rtippenhauer.com`, routed
through that zone to the shared `communityevents_calendar` Worker and recorded
the RSVP against the right community. That exercises the decode fix, the UID's
tenant resolution and a second domain at once. Two things had to be true first
and both cost time: `CLOUDFLARE_EMAIL_SECRET` present and non-empty on the
container (it was passed twice, once blank, and the blank won), and the
tenant's `mail_domain` set — without it the invite's `ORGANIZER` derives from
the deployment domain and lands on a subdomain with no MX, so the reply dies at
the sender with no log anywhere. See `docs/CUTOVER_PLAN.md`.

**The original note, kept because it was true until that day:** #45 could not
be stage-tested until Cloudflare was set up for this deployment
(2026-10-15). The decode fix is necessary and not sufficient: a reply has to
reach the API first, and nothing has ever pointed Email Routing at
`communityeventsproject.com`. Needed, in `docs/CUTOVER_PLAN.md` under "Inbound
mail": Email Routing on the apex, a route for `calendar-stage@` to the email
Worker, and `STAGE_API_URL` plus a matching `CLOUDFLARE_EMAIL_SECRET`. Confirm
the address by reading one real invite's `ORGANIZER` line, because it resolves
from that community's own `mail_domain`. Test the other four fixes first; they
need nothing from Cloudflare.

**What landed (2026-10-15), and how each wrinkle was answered:**

- **#41** — `common/utils/event-location-snapshot.util.ts` is the one helper;
  `LocationsService.update` and `EnrichmentService.enrich` (on a rename or
  re-address) both call it, and saving an upcoming event re-copies its
  location. The test drives the enrichment path with Places stubbed, so "writes
  through the same helper" is asserted, not assumed.
- **#42** — `EventsService.create` invalidates the feeds and sends the invites
  when the event is born Published.
- **#43** — `shared/utils/substitute-terms.ts`, used by Updates, the splash, and
  the feedback page's "Shipped in" banner (a third surface v1 did not have).
  The terms are the serving community's, because they come from its branding
  payload. The admin release editor deliberately shows the raw tokens, like the
  legal editor. Nothing on the API renders a note (no email or push of one).
- **#45** — the decode lives in `calendar/ical-extract.util.ts` with a unit spec.
  **The community is taken from the event, not the host**: event ids are unique
  across the database, so the UID already identifies the community and nothing
  about its format had to change. The reply is looked up `runUnscoped`, then
  everything else runs in `runWithTenant(event.tenantId)` — so the attendee is
  matched among *that* community's members, which matters because one address
  can hold an account in several. The host only narrows: a reply POSTed to a
  non-root community's own host is refused for another community's event. The
  root host accepts any, because communities on the deployment's subdomain
  share its calendar address. The organizer address needed no change (it was
  already per-community, v2-6).
- **#47** — `POST /events/:id/reservation/confirm`, `JwtAuthGuard` only, 403 for
  anyone but `reservation_assignee_id`.
- **Ride-alongs** — `id` tiebreakers on the release and announcement queries in
  `whats-new.service.ts` and on both release lists in `releases.service.ts`
  (the Updates page lists them in the same tie); the importer sorts by numeric
  version (`compareNoteFiles`).

**Found on the way and fixed, same surface:** `PATCH /events/:id/reservation`
returned the raw row, so the event page stored ISO timestamps — `v2-11`'s
6:30pm-redraws-as-12:30 defect on the very screen #47 touches. Both reservation
routes now return `toEventDateStrings`.

**`1.6.1.md` is copied with "Thanks, Larry!" removed** — `v2-32`'s rule that a
credit is a link and never prose, since one note is shown to every community.

**Still open for `/v2-done 33`:** v1's port-doc rows (the other repo, not edited
by the automated run that built this); stage verification. **Known hazard for
`v2-25`, not fixed here:** the legacy `dinnerbears-event-N@dinnerbears.com` UID
branch now resolves the community from the id, so if the import remaps event ids
a reply to a pre-cutover invitation names whichever event holds that id now. The
attendee must still be a member of that community with that address, which
makes a wrong RSVP unlikely rather than impossible.

### v2-34 — An inbound email log

**Status:** **Complete (2026-10-22).** Was item 4 on the cutover critical path,
**pulled forward 2026-10-20 (Rob)**, reversing the "post-cutover / future
phase" call of 2026-10-14.

**What shipped beyond the definition of done**, all of it from stage:
`counter_proposal` as its own outcome (Google's "Propose new time" sends
`METHOD:COUNTER`, was filed `not_a_reply`, and that label reads as "not calendar
mail" while discarding the one actionable fact); RFC 2047 subject decoding,
because every row displayed its subject as a raw encoded word; and
`clientIpFrom`, because `source_ip` recorded the Cloudflare edge rather than the
caller — the same family as `v2-14`'s unset `trust proxy`.

**Three defects were found by tests rather than by review**, which is the part
worth carrying forward. `event_id` as a foreign key made `unknown_uid` and
`event_not_found` impossible to write at all, since the insert failed the
constraint and the log — which must never fail a request — swallowed the error.
The tenant classification spec refused a global model carrying a `tenant_id`,
correctly; the exception is declared in `GLOBAL_MODELS_WITH_OPTIONAL_TENANT` and
held narrow by two new assertions rather than the check being relaxed. And the
fold was keyed on the source address, which could neither collapse Worker mail
(five consecutive stage messages arrived from five Cloudflare addresses) nor
resist a caller who rotates it.

**Left open deliberately, not blocking:** `FALLBACK_FORWARD_TO` is unset, so the
Worker's forward-on-failure path is dormant until a verified destination address
exists.

**The visibility split was confirmed on stage, 2026-10-22, in two halves.**
Rob checked the per-community screen on both hosts — the root community's admin
saw only root's rows, `rtippenhauer.com`'s admin only its own — and the
deployment-wide read was confirmed against the API, which returned 16 rows (15
root, 1 `stagertippenhauer`) each with its community named.

The counts are worth recording because they are what make it conclusive: each
community's admin had rows belonging to the other available to leak and leaked
none. A check where one side happens to be empty looks identical to a passing
one and proves nothing; that is the trap when re-testing after a change.

**The two screens are not the same permission**, which is easy to misread as a
bug. `Admin → Inbound mail` is one community's own mail, and the root tenant is
a community like any other there. The deployment-wide view is `System → Inbound
mail`, behind `OperatorGuard` — root tenant **and** `system_admin` or the
service account, never a root-community admin alone.

**A note for whoever wonders why "matched no community" is always empty.**
`TenantMiddleware` 404s an unknown host before the route runs, so every request
that reaches the handler has resolved a community and every freshly written row
has a tenant. The nullable column is not dead weight: the keys are `ON DELETE
SET NULL`, so deleting a community turns its rows tenantless rather than failing
the delete or erasing the evidence, and those rows stay visible to the operator
alone. That is the realistic source of a tenantless row, not a parse failure.

**Verified live on stage:** `recorded`, `unchanged`, `counter_proposal`,
`invalid_secret`, `rate_limited`, the fold counter (30 probes → one row,
`folded=29`; 5 throttled → one row, `folded=4`), both reads, the screen and its
nav. The rate-limited row matters more than it looks: it is written from a
**globally registered guard** via property injection, so a mistake there would
have broken throttling for every route in the deployment.

Original scope follows. Asked for as "email logs for incoming emails and any errors" —
and it should have been written down when `v2-31` built the log, because what
that item built is only half of one.

**Why it moved, and why the parity test does not apply.** This is an
*instrument for the cutover*, not a feature: inbound mail fails silently seven
ways (below), and the import and the first production deployment are precisely
when nobody can afford a member whose RSVP vanished with no trace. Its second
job is to surface **multi-tenant faults nobody has found yet** — a message
resolving to the wrong community, or to none — while there is still time to fix
them rather than during the week DinnerBears moves. The usual test ("does
DinnerBears have it today?") says no, and is overruled deliberately: parity
measures what *members* lose, and this is diagnostics for the operator.

**It runs ahead of `v2-29`** so the Muse sync writes to the log from the start
instead of being retrofitted. That is the combination Rob asked for on
2026-10-20: the two paths that change an RSVP without the member touching the
website — a calendar reply and a Facebook Going list — fail the same way today,
a return-early and a `logger.warn`, and an admin asking "why isn't this person
on the list" has no answer for either. One record, two writers, one screen.

**Muse's half needs no new decision**, which is why the order is this way
round: a Muse call resolves its tenant from its own `api_tokens` row, so its
rows are never the unresolvable case below. What `v2-29` adds is a write at
each refusal in the sync (banned or deleted member, unmatched Facebook person,
unknown event) carrying the reason — the rules its `warnings[]` array already
computes and currently returns only to Muse, which no human reads.

**What exists today is outbound-only, and the table name says so.** The screen
reads `email_queue`: a row is a message *this deployment decided to send*, with
`status`, `attempts`, `error_message` and `brevo_status` recording how that
went. Inbound mail has no row anywhere in the schema.

**There is exactly one inbound path, and it fails silently seven ways.** The
Cloudflare Worker POSTs a calendar reply to `processRsvpReply`
(`api/src/modules/calendar/calendar.service.ts`), which returns early on: no
iCal block, not a `METHOD:REPLY`, an unrecognized UID, an unparseable
`ATTENDEE` line, an unhandled `PARTSTAT`, an event that is missing or not
published, and no member matching the address. **Every one is a `logger.warn`
or `logger.debug` and nothing else**, so the failure mode is a member who
pressed Accept in Gmail and whose RSVP did not change, leaving a container log
line as the only evidence. Nobody reads container logs to answer "why is this
member not on the list".

`v2-33`'s #45 fixes the *decode* that makes most of those exits fire today. It
does not make the remaining six visible, and the two are worth separating: a
decode bug is fixed once, while an unrecognized UID or an unknown address is a
condition that recurs forever and needs somewhere to be seen.

**Three design questions, none of them settled here:**

- **It is probably not a column on `email_queue`.** A queue row is *work to
  do* — the dispatcher's indexes, claim step and retry counter all assume it.
  An inbound row is a record of something that already happened and will never
  be sent. A `direction` column would mean every existing dispatcher query
  needs a predicate it does not carry today, which is the same objection that
  forced `system_reports` to be its own table in `v2-32`: a predicate that
  applies to some rows of a table and not others is a boundary nobody can
  confirm by reading a query.
- ~~**A message that resolves to no tenant is the most important row to keep,
  and a scoped table cannot hold it.**~~ **Decided 2026-10-20 (Rob): a global
  table with a nullable tenant id**, `ON DELETE SET NULL` like `v2-32`'s two
  tables and for the same reason — these are global rows pointing at scoped
  `tenants`, and `purgeTenantRows` walks only the scoped list, so a restrictive
  key would make deleting a community fail on a message one of its members
  once sent. The handler runs outside any request, so there is no ambient
  tenant; the tenant is derived from the recipient address or the UID, and when
  neither resolves the row is still written with a null one. "This reply
  arrived and matched no community" is the single most valuable row on the
  screen, and it is also the shape a multi-tenant fault takes.

  **Visibility follows from that, and is the rule to implement first** (Rob,
  2026-10-20): **the root tenant sees every row — including the ones that belong
  to no tenant at all — with the community named wherever there is one; a
  community's admins see only their own.** "Every row" is literal and the
  null-tenant ones are the point of it, not an exception to it: a message that
  resolved to no community is both the most valuable row on the screen and the
  only row no tenant-facing query can ever return, so if the operator view
  filtered them out the log would be blind precisely where it was built to see.
  The operator view therefore has **no** `tenantId` predicate rather than a
  clever one. Two consequences worth stating before anybody writes a query:

  - **The scoping extension will not do this for you.** The table is global, so
    nothing is injected — every read must carry its own `tenantId` predicate by
    hand, the same hazard CLAUDE.md records for raw SQL against scoped tables.
    A forgotten predicate here does not throw; it shows one community another's
    mail. Build the tenant-facing read as a single method that cannot be called
    without a tenant id, rather than a filter applied at the controller.
  - **Null-tenant rows are operator-only, and not merely unlabelled.** A
    community admin must not see them at all: a message that matched no
    community may name a *different* community's address, which is the customer
    list `v2-32` is careful never to disclose. The operator view names the
    tenant; the tenant view never names another.
- ~~**Retention is a fresh decision, not `v2-31`'s.**~~ **Decided 2026-10-20
  (Rob): keep everything, for now.** That item clears the rendered body after 30
  days and keeps the envelope; this one keeps both, because inbound volume is a
  handful of messages a week and the cost of keeping them is nil next to the
  cost of having deleted the one that explains a cutover fault. **"For now" is
  load-bearing, not hedging**: the same instrument `v2-31` built
  (`deepest_open_age_days`) should decide the eventual window on evidence, which
  is the whole reason that number exists. Record the position where the table is
  defined so the next reader knows it is provisional rather than considered
  permanent.

- ~~**Whether a genuine human reply is forwarded** to the community's `admin@`
  or only logged.~~ **Decided 2026-10-20 (Rob): log it.** A reply in prose
  becomes a row like any other, with the body kept. No forwarding, which also
  means no second delivery path to configure, no second place for it to fail
  silently, and no question about which community's `admin@` a message that
  resolved to no community would go to.

**The case that settled this item's priority, 2026-10-20.** Stage's invites
carried `ORGANIZER: calendar-stage@stage.communityeventsproject.com` — a
subdomain with no MX, because no tenant `mail_domain` was set and the
deployment-wide fallback derives from the deployment's own host, which on stage
is below the apex. Senders fall back to the A record, which is Cloudflare's web
proxy, so replies **time out rather than being refused**: Gmail retried for 48
hours and warned the sender every few hours. **It was loud for the member and
entirely silent for us** — and the only reason anybody found out is that the
member was Rob. On a production deployment that is a member whose RSVP never
registered and who received a day of mailer-daemon warnings, with nothing on
our side to look at. The full record and the widened rule are in
`docs/CUTOVER_PLAN.md`'s inbound-mail section.

**Log every request that reaches us, including the ones that fail before the
parser** (Rob, 2026-10-20): *"If they can't reach us, we will never know, but if
they do and we have an issue processing it, I want to know."* That draws the
line in the right place and **retires the one line of this item's scope that was
not achievable** — "a POST the Worker could not deliver is visible on our side"
cannot be built, because if the API is unreachable there is nothing on our side
to write to. What is achievable is everything from the TCP connection inwards,
and that now explicitly includes two failures the seven exits below do not
cover:

- **An invalid or missing `X-Cloudflare-Secret`.** Today it is an inline compare
  in `calendar.controller.rsvpReply` that throws `UnauthorizedException` and
  leaves nothing behind. This is the failure `v2-33`'s stage pass hit for two
  days — the secret arrived empty because the container held two rows for it —
  and a single logged row would have ended it in minutes.
- **A malformed request body.** Note *where* this one happens: `@Body() dto:
  RsvpReplyDto` is validated by the global pipe **before** the handler runs, so
  nothing inside the method ever sees it. Either an interceptor or exception
  filter scoped to the route, or — simpler and probably right — accept the body
  loosely and validate inside the handler, which puts both of these writes and
  the parser's seven in one place instead of three.

**The endpoint is unauthenticated, so logging its failures lets an anonymous
caller write rows**, and that needs answering in the same change. **The answer
is a bound, not a block** (Rob raised it 2026-10-20; worked through below), and
most of it already exists:

- **It is already throttled at 30/minute per IP, not the global 60.**
  `ThrottlerAuditGuard` rewrites any *mutating* route that relies on the
  module default to `WRITE_LIMIT`, and this route declares no `@Throttle()`.
  (An earlier draft of this section said 60/minute with no route limit. Wrong,
  and worth stating because the number is the whole argument: worst-case growth
  is ~30 rows/min/IP.)
- **Suppress repeats, and leave a row saying so.** The pattern to copy is in
  `throttler-audit.guard.ts` itself: an in-memory `IP → last hit` map that
  writes an audit entry only when the source is new or unseen for 30 minutes.
  Log the first failure from a source, then one "N further suppressed" row.
  **Never silence it entirely** — a log that goes quiet under load rebuilds the
  invisible failure this item exists to kill, which is the one mistake that
  would make the feature worse than nothing.
- **Never store the body of a bad-token request.** Record that one arrived, its
  size and its source; never attacker-supplied content. A log built to make
  failures visible must not become the way to fill the disk.

**Do not block by IP at the application layer.** The only legitimate caller of
this endpoint is a Cloudflare Worker, and its egress address belongs to
Cloudflare and is shared with everything else on that network — so the
realistic victim of an IP block is **our own inbound mail path**, failing
exactly the silent way this item exists to eliminate. There is also form here:
`v2-14` found `trust proxy` unset, so every request in the deployment reported
`::ffff:127.0.0.1` and the per-IP demo cap became a deployment-wide cap of two.
That is fixed (`main.ts`), but per-IP logic in this codebase has been wrong
before in a way nothing noticed.

**And there is nothing to unblock today, deliberately.** The throttler is
in-memory with a 60-second TTL and the dedupe map is in-memory too, so a
"block" self-clears in a minute and no state can get stuck. Building persistent
blocking means building a block list, an expiry, an unblock path and an audit
trail for both directions — a new product surface, and one whose failure mode is
locking out the Worker with no way in. **If blocking is wanted, it belongs at
Cloudflare**, in front of the origin: stateful, visible in the dashboard,
reversible without a deploy, and never having to guess the client IP.

**A throttle trip on this endpoint is a row in THIS log, not an `audit_log`
entry** (Rob, 2026-10-20). A throttle trip already writes `auth.rate_limited`
to `audit_log` with the IP, path and limit, and a draft of this section said to
write the inbound ones on the **root** tenant so the operator could see them.
**That was wrong**, and it was wrong by importing `v2-32`'s pattern without
checking it against the rule already decided here. In `v2-32` an entry written
against the community would have disclosed the *operator's* actions to that
community, so root was right. Here the event is that community's own inbound
traffic, there is nothing to withhold, and routing it to root would hide from a
community's admins the one thing they were given this screen for — **tracking
down issues with their own email setup**, which is the reason tenant-level
visibility exists at all.

So it needs no second mechanism and no new policy: **the log's own visibility
rule already answers it.** A trip is a row with the tenant resolved from the
host, so that community's admins see it and the operator sees it with the
community named — operator sees all, tenant sees theirs, one rule for
everything on the screen.

Two notes for whoever builds it:

- **A throttle row always has a tenant, and that simplifies things.**
  `TenantMiddleware` runs ahead of the guards and 404s an unknown host, so
  anything that reaches the throttler has already resolved one. The
  **null-tenant** rows come from the *message* resolving to no community — the
  parser's case — never from the throttler's.
- **The write has to happen in the guard or a filter, not the controller**,
  because a throttled request never reaches the handler.
  `ThrottlerAuditGuard` already overrides `throwThrottlingException`, which is
  the natural place to branch on the path. Leave its generic `audit_log`
  behaviour alone for every other route rather than changing deployment-wide
  behaviour to serve one endpoint.
- **The 30-minute dedupe map is in-memory**, so it resets on restart and is not
  shared between containers: the same source can produce one row per container
  per restart. Acceptable, and better said here than discovered later.

**Also in scope, and done 2026-10-20:** the Worker caught its own POST failures
and returned, and **returning normally is what makes Cloudflare mark the message
Handled** — so a message we never processed looked delivered on their side and
left nothing on ours. That is how v1's apex-host misconfiguration went
unnoticed.

**It forwards to a human instead of rejecting.** `message.setReject()` would
make the failure visible, but the docs are explicit that it is a *permanent*
SMTP error: the member who pressed Accept gets a bounce for an outage that is
ours. `message.forward()` keeps the entire payload, puts it in a mailbox the
operator reads, and tells the member nothing — which is right, because from
their side the Accept worked and the only person who can act is the operator.
This is Cloudflare's own documented fallback order (log, stash, forward, reject
last), stopping before the reject. A new Worker variable
`FALLBACK_FORWARD_TO` holds the destination and **must be a verified
destination address**; unset, the Worker behaves exactly as before.

**It forwards only when nobody has a record of the message.** A 4xx is the API
answering deliberately — a rejected secret, a malformed body — and each of those
now writes a row, which is a better record than a copy in an inbox and is
already on the screen. A 5xx or a network failure may have happened before any
row was written, so those forward: a duplicate notice costs a glance, a lost
reply costs a member their seat.

Two limits recorded rather than discovered: Cloudflare **refuses to forward mail
that fails SPF/DKIM** (since July 2025), so the fallback can itself be
impossible — `canBeForwarded` is checked and the log line then says the message
was lost, rather than implying it was handled. And the forwarded copy lands in
an inbox with no pointer back to the log, so it is a parallel channel rather
than part of the screen.

**Deliberately not built, noted so it is not forgotten:** stashing the raw
message in KV or R2 and replaying it when the API returns. That is the only
option that recovers the RSVP without somebody retyping it, and it is worth
having if inbound volume ever makes hand-replay impractical. `message.reply()`
is also available and is deliberately unused — telling the member is
defensible, but it is a member-facing message with its own copy, threading and
loop concerns, and the first version of this feature should not be inventing
outbound mail from the Worker.

**Definition of done:** inbound messages and their outcome are visible to an
admin on the same screen as outbound, each failure exit above distinguishable
from the others; a community's admins see their own rows and nothing else, the
operator sees **every** row — those belonging to a community, with it named, and
those belonging to none — and a row matching no community is visible to the
operator alone; a refused Muse sync RSVP appears on
the same screen with its reason once `v2-29` lands; **a request that fails
before the parser — bad secret, malformed body — leaves a row, while a request
that never arrives is accepted as unknowable**; nothing an unauthenticated
caller sends can grow the table without bound or store its content, and the
suppression that bounds it leaves a row rather than going quiet; a rate-limit
trip on this endpoint is visible to the **operator**, not only to the community
whose host it arrived on; and the
retention position (keep everything, for now) is stated where the table is
defined so it reads as provisional.

**One cutover-specific check belongs in its stage pass**, since diagnosing the
cutover is why this item moved: two communities on the stage deployment, a
reply sent to each, and the log read as each community's admin *and* as the
operator — confirming the three visibility cases against real rows rather than
against the query. `v2-32` is the precedent for why that is the test that
matters: its operator check keyed on the role twice before it was right, and
the second attempt reached stage.

**A reply-to on outgoing invites belongs with this item, not before it**
(Rob, 2026-10-18). Today an invite is sent from `noreply@<mail domain>` with no
`Reply-To` at all, and that address has no routing rule, so the catch-all
drops it: **a member who presses Reply instead of Accept is discarded at the
edge, with no bounce and no record.** Setting `Reply-To` to the same
`calendar-stage@` address the `ORGANIZER` already names would route those
replies to the Worker and into the API, which is where someone could see them.

**But doing that before this item makes the failure worse, not better.**
`processRsvpReply` returns early on "no iCal block" and on "not a
`METHOD:REPLY`", so a human sentence would be accepted by our API, answered
`200`, and dropped — no bounce to the sender, no record for anyone. Dropping at
Cloudflare at least keeps the lie simple. So: inbound log first, reply-to
second.

**Expect non-RSVP traffic and treat it as ordinary**, which is Rob's condition
("not a problem if we handle them"): out-of-office autoreplies, mailer-daemon
bounces, and people answering the invite in prose. The parser already ignores
all three safely; what is missing is somewhere for them to show up, and a
decision about whether a genuine human reply should be forwarded to that
community's `admin@` rather than only logged.

**Implementation note:** no `replyTo` exists anywhere in the email module —
`BrevoService` builds `sender` only (`brevo.service.ts`). Brevo's send API
supports `replyTo: { email, name }`, so this is a field threaded from the
invite call site through `EmailService` to the payload, defaulting to unset so
every other message is unchanged.

### v2-35 — Record a report on behalf of a member

**Status:** Not started. **Post-cutover** by the parity test — DinnerBears has
nothing like it — but **its value decays**: it exists so reports arriving by
text, call or conversation land in the same place as filed ones, and a month of
them recorded nowhere is a month that cannot be recovered. Cheap enough to ride
along with another item rather than take its own branch.

**Asked for by Rob, 2026-10-15, from a real case.** A DinnerBears member told
him about three separate issues in conversation and filed no ticket. Two of the
three are fixed in `v2-33`. He expects the member to keep messaging him, and
reasonably wants that to keep working — he can ask follow-up questions, which a
form cannot.

**Credit is already a link, and that is why this is small.**
`system_reports.reported_by_user_id` plus `shipped_in_release_id` is where a
contributor is named (`v2-32`), and `describeReporters` renders it per reader —
their own community sees the name, another community sees "a member of another
community", the operator sees both. The operator `PATCH` can already set
`shippedInVersion`. **The only missing piece is naming a reporter other than
the caller**: `POST /system-bugs` takes it from the session
(`system-reports.service.ts`), so a report can currently only be filed by the
person reporting.

**No schema change.** `reported_by_user_id` and `reported_by_tenant_id` are
nullable columns on a global table.

**The shape (decided with Rob, 2026-10-15):**

- **One route taking an explicit target user**, exposed two ways rather than
  built twice.
- **From the root tenant: choose the community, then choose from its members.**
  This is an existing pattern, not new ground — `GET
  /system/tenants/:tenantId/users` already lists one community's people behind
  `SystemAdminGuard` (the role *and* `req.tenant.isRoot`), because a system
  admin holds no account in the communities they administer. Add the form to the
  operator board (`frontend/src/app/features/system/system-bugs.component.ts`).
- **A member picker scoped to a chosen tenant, never a search across all of
  them.** The operator legitimately takes a `runUnscoped` waiver in
  `describeReporters`, so a cross-community search would *work*; it would also
  be a browsable directory of every community's members, which is the exact
  shape `v2-14` was retitled to avoid. Selecting the community first gives the
  same capability and no directory.
- **The same form for a community's own admin, over their own members**, where
  ordinary tenant scoping restricts the picker with no extra code and no
  cross-tenant read. That is worth having for its own sake — admins hear things
  in person too — and it is also what makes "go to that community and file it
  there" work at all. **It only works where the actor holds an account in that
  community**, which is true of DinnerBears for Rob after the import (his v1
  account comes across) and false of any customer community.
- **Audited on the root tenant** when filed from root, per the existing rule for
  system-admin actions on other communities, so the trail shows who *recorded*
  it.

**The body is a paraphrase and must read as one.** The board would otherwise
present the operator's wording as the member's own. Mark it as reported verbally
and recorded by whoever typed it — a field or a required prefix, not a
convention nobody enforces.

**Until this exists, the one-off is three `system_reports` inserts** after the
import: his user id, the DinnerBears tenant id, `status = 'shipped'`, and
`shipped_in_release_id` from the matching `releases` row. Ordering matters —
the import must run first for the user to exist, and the release row must exist
in that deployment. Worth knowing because it also decides whether `1.6.1.md`
keeps a "Thanks, Larry!" line: with the rows, the link is the credit and the
note stays generic, which is `v2-32`'s rule. Without them the prose is the only
credit and it names a stranger to every other community.

**Definition of done:** a report can be filed naming another user as its
reporter — from root for any community, and by a community's own admin for its
own members — the reporter renders exactly as a self-filed one does for all
three audiences, the recorded-by-proxy distinction is visible on the board, and
the root-tenant audit entry names the actor.

## Journal & reference library track (REQ-JOURNAL-01)

Added 2026-10-18. The standalone `BookOfShadows` app was folded into this repo
as a coven-shaped community: private journals for each member, a shared
reference library with AI-drafted pages, and ordinary events for meetings. All
of it is **post-cutover** by the parity test. It is new tables and new modules
behind `feature_journal` / `feature_library`, so it can be built on a branch in
parallel with the cutover. It is **not** stage-tested while a cutover item
occupies `v2-stage`, because that image has one slot. Full requirements are in
`docs/REQ-JOURNAL-01.md`. Personal content for the first coven stays in the
private BookOfShadows repo and never enters this one.

### v2-36 — Private journal pages (REQ-JOURNAL-01.1)
**Status:** Not started. Depends on v2-6 (tenant scoping).
**Agent:** Codex — the first Codex trial. See `docs/CODEX.md`.

`journal_pages` + `journal_page_revisions`, owner-only access **even against
tenant and system admins** (the one new rule here), and autosave with a 409 on
a stale revision. Only the `freeform` template ships. **Definition of done:**
REQ-JOURNAL-01.1's — two members plus a member of another tenant, every
journal route 404s for a non-owner including admins, and a stale save 409s
without changing the stored content.

### v2-37 — Journal apps: page templates (REQ-JOURNAL-01.2)
**Status:** Not started. Depends on v2-36.
**Agent:** Codex — next in the queue, only if v2-36 goes well. See `docs/CODEX.md`.

A template registry (backend settings schema + frontend component), the same
shape as v2-19's block registry so the templates can become blocks later.
Templates: gratitude prayer, monthly intentions, guided prompts. Starter pages
are copied into a member's journal and never rewritten afterwards.

### v2-38 — Reference library: manual, Wikipedia, Gemini (REQ-JOURNAL-01.3)
**Status:** Not started. Depends on v2-36 (members' notes are journal pages).

A shared wiki for each tenant with search and revisions, in three layers that
each work without the next: **manual** pages; **Wikipedia lookup** (free, no
key: summary, citation, Commons image with attribution); **Gemini Flash-Lite
draft** grounded in that Wikipedia text when the tenant has a
`gemini_api_key`, falling back to the Wikipedia lookup on a 429 or a missing
key. Every Enrich result is a draft private to its creator until they publish
it. **Only the title, topic and public extract are sent to Google** (the free
tier's terms allow training on submitted content and human review), never
journal content. `enrichment_requests` is logged now; the per-member cap
(about 5% of the daily budget) is deferred. No paid AI key exists, by Rob's
decision (2026-10-18).

### v2-39 — Library illustrations (REQ-JOURNAL-01.4)
**Status:** Not started. Depends on v2-38; prefers v2-18 (media pipeline).
Commons images already come with v2-38. This item is for *generated*
graphite-style illustrations; Gemini image models are the candidate, with free
limits to check when the item starts.

### v2-40 — Calendar app + repeating events (REQ-JOURNAL-01.5)
**Status:** Not started. Depends on v2-37. The only item in this track that
touches existing event code, which is why it comes last.

### v2-41 — Location descriptions on Haiku 5.5
**Status:** Not needed (2026-10-18). No Anthropic key has ever been configured,
so `generateDescription` has never run and location enrichment is Google Places
only. Kept for the record in case a key is ever added: a bare swap to
`claude-haiku-5-5` breaks silently, because thinking is on by default and
`content[0]` becomes a thinking block. It would need thinking disabled, a
search for the text block, and more `max_tokens`.

### v2-42 — A per-community key for inbound mail

**Status:** Not started. **Decided by Rob 2026-10-18**, with the interim
position stated as part of the decision: *until this exists, we do not support
inbound mail from outside the operator's own Cloudflare account.*

**What it is.** A community may hold its own key for posting inbound email to
`POST /api/v1/calendar/rsvp-reply`; a community with none falls back to the
deployment's `CLOUDFLARE_EMAIL_SECRET`. The same most-specific-first shape as
`TenantSecretsService.resolve()`, the contact addresses and
`email_provider_config`.

**Why it is needed.** The endpoint compares a single env value today
(`calendar.controller.ts`), so **every Worker that posts to us must hold the
same secret**. That is fine while every Worker is the operator's. The moment a
community runs its own Cloudflare account, handing them that secret hands them
a credential that authenticates RSVP replies for *every* community on the
deployment — the same mistake as a platform-wide Brevo key (`v2-9`) or a
platform-wide OAuth app (REQ-TENANT-01.9), both already rejected here.

**The exposure is bounded but real**, and worth stating so nobody reasons from
"it's only RSVPs": the secret is the only check, and the **event UID decides
which community a reply is about** while the host merely narrows it (`v2-33`'s
#45). So a secret-holder can post a reply naming any event id in any community.
The attendee must still be a member of that community at that address, so it is
not arbitrary forgery — it is a cross-tenant write path gated by one shared
value.

**The fallback's condition is NOT `isOnDeploymentDomain`.** That predicate
answers "whose domain is this", which decides Brevo and Google fallbacks
(`v2-12`). This one asks **"who runs the Worker"** — a different question with a
different answer: a community on its *own* domain whose zone sits in the
operator's Cloudflare account is perfectly safe on the shared key, because the
key never leaves the operator. Nothing in the database answers that today. A
stored flag is defensible here for exactly the reason it was *not* in `v2-12`:
there, the domain already answered the question and a flag would have been a
second answer free to disagree. Here there is no first answer.

**We mint it and hand it over; it expires; they rotate it** (Rob,
2026-10-18). The community does not supply a key of their own — the deployment
generates one, shows it once, and the tenant pastes it into their own Worker.

**That puts it in `v2-9`'s *second* category, not its first**, and the
distinction is the whole reason rotation is manual here. The Brevo webhook
token rotates automatically because we hand it to Brevo *through Brevo's API*;
Brevo's own API key cannot, because they mint it and offer no reissue endpoint,
so it gets a **warning** rather than a schedule. This key is the second shape
for a different reason: the consumer is a Worker in somebody else's Cloudflare
account, and there is no API to push a new value into. **So the deployment can
expire a key but cannot replace one** — which makes the warning, not the
schedule, the load-bearing part.

**Reuse v1's Muse token shape rather than inventing a second idiom.** Phase 39
(`v2-29`) brings `cet_` + 32 random bytes, base64url, **stored as SHA-256
only**, shown once, 60-day expiry, with issuing or rotating revoking the rest.
The same deployment should not grow two different kinds of handed-out token.

**Storing a hash also removes the trap I would otherwise have to warn about
here.** An encrypted column cannot be filtered on, so a key kept in
`encrypted-columns.ts` could not be looked up by value; a SHA-256 is
deterministic, so `where: { inboundKeyHash }` resolves the community in one
query. Hash it, do not encrypt it.

**Resolve the tenant FROM the key, then make the UID agree.** That is the part
that earns the work beyond key hygiene: the endpoint knows which community is
posting before it parses anything, so a reply whose UID names a *different*
community can be refused. Defence in depth — the key says who, the UID has to
agree.

**Expiry is invisible to the people it affects, so the warnings matter more
than the term.** When a key lapses the Worker keeps posting and the API keeps
answering 401; nothing reaches a member, nothing bounces, and the only evidence
is in somebody else's Worker logs — the `v2-34` problem in a new place. So:
the expiry date on the community's own Admin → Email screen, the operator's
list showing every key and its age, warnings well before the date rather than
on it, and an **overlap window where the previous key still authenticates**, so
a community rotating on a Tuesday evening is not down until they finish.
`webhookSecretPrevious`/`webhookRotatedAt` on `email_provider_config` are the
existing precedent for that overlap.

**Warnings are specified, not left to the builder** (Rob, 2026-10-18). A
community whose inbound mail does **not** run through the operator's Cloudflare
account gets:

- **A warning at setup time**, when the external arrangement is configured —
  naming the expiry date and saying plainly that rotating before it is their
  job, since the deployment cannot do it for them.
- **An email at 2 weeks, 1 week and 1 day before expiry**, to **that
  community's admins and the root tenant's admins both**. The operator is on
  the list because the failure is invisible from the member's side and the
  community that owns the key is exactly the party who may have stopped reading
  their admin mail.

**Four things that decide whether this works, all of them already rules here:**

- **The sweep finds across tenants and composes inside one.** `runUnscoped` to
  select expiring keys, then `runWithTenant` per community to render — and
  again for the root copy, in the *root* tenant's context. Rendering the
  operator's copy inside the customer's context would mail root admins wearing
  the customer's branding and From address, which is the exact trap recorded
  against the seats reminder in `events.service.ts`.
- **Record what was sent, or a daily sweep sends it daily.** Three notices
  means three marks, not one `warnedAt` — and they must survive a rotation
  resetting the clock.
- **Give it its own `category`** (`v2-31`), so the email log says *why* it went
  out. Not a `templateId`, which is a dispatch instruction.
- **Exclude demo communities**, per `v2-32` — `demo.service` makes every demo
  requester an `ADMIN`, so "mail the community's admins" otherwise means
  "mail whoever filled in the demo form". They cannot send mail at all
  (`sendingIsBlocked` on `is_demo`), so the only effect would be noise in the
  operator's copy.

**One question left open deliberately:** whether a **fourth** email goes out on
the day a key actually lapses. The argument for it is that this is the only
message anybody receives *after* the thing has broken — until then every notice
is a prediction, and the lapse itself is silent on both sides. The argument
against is that three warnings were already ignored. Not decided here.

**Definition of done:** a community can be issued an inbound key, shown once
and stored as a hash, with an expiry date and an overlap window on rotation;
external setup warns at configuration time and mails that community's admins
and the root tenant's admins 2 weeks, 1 week and 1 day before expiry, once
each; a
Worker's POST authenticates against that community's key or, where none exists,
the deployment default; a reply whose UID names another community is refused
with the reason logged; expiry is visible to that community's admins and to the
operator, and warned about before it bites; `docs/TENANT_ONBOARDING.md` states
which Cloudflare arrangement a community needs, that bringing its own account
requires its own key, and that rotating before expiry is their job; and
`docs/CUTOVER_PLAN.md`'s interim restriction is removed in the same change.

### v2-43 — Link bugs & requests to a release

**Status:** Complete (2026-10-19). Built out of a stage session where Rob tried
to credit a bug he had filed and found there was no way to do it.

**v2-32's credit was unreachable by a human.** Credit is
`system_reports.shipped_in_release_id`, the read path renders it per community,
and the API accepted `shippedInVersion` on the triage PATCH — but **no screen
ever sent it**. Marking a report *Shipped* set a status and created no link, so
no credit line could appear. The release composer offered only `feedback`,
which is a different board: tenant-scoped, and therefore crediting whoever
happened to share the host the operator composed from.

**Feedback linking is gone from the composer** (Rob, 2026-10-19). A release
note is the product's artifact and `system_reports` is the product's board —
exactly the split v2-32 drew when it put bugs and requests on a shared board
and left general comments on the community's own.

**Linking never writes the note.** The old picker regenerated the body from the
ticked items on every toggle and overwrote notes typed by hand. Reports carry
no curated `releaseNote` field, and `addReportCredits` deliberately selects ids
only — a member's words must not become text every community reads — so there
is nothing to generate and the body is the operator's alone.

**What it adds:** `GET /admin/releases/report-candidates` (`resolved` **or**
`shipped`, each showing which release holds it), `POST
/admin/releases/:id/reports/:reportId` to link or move, `DELETE
/admin/releases/reports/:reportId` to unlink, and publishing stamps linked
reports `shipped` so status follows from linking rather than being set by hand
and stranded. All behind `OperatorGuard` — root tenant plus `system_admin` or
the service account, never the role alone — which is narrower than the rest of
`ReleasesAdminController` because this board carries every community's reports.

**`shipped` is a candidate on purpose.** A report marked shipped by hand had
left `resolved` and could never be offered again; including it also makes
"unlink from 2.0.0, link to 1.6.3" work, since the report stays shipped
throughout.

**Migration, not deletion** (`npm run credits:migrate`, dry-run by default).
Six credited feedback rows existed in DinnerBears and Rob confirmed by query
that all six are his own, which settles the consent question v2-32 would
otherwise raise about moving a member's words onto a shared board. Each becomes
a report pointing at the same release and the join row is deleted — a move, or
the same contribution is credited twice on one note. Private feedback is listed
and skipped regardless.

**Definition of done:** an operator can link, unlink and move a report between
releases from the composer; the note is never rewritten; a hand-marked shipped
report is still reachable; publishing ships what is linked; the migration runs
twice safely. Verified by `test/release-report-links.e2e-spec.ts` (6 cases).

---

### v2-44 — Feature setup guides with a live checklist

**Status:** Not started. Raised by Rob 2026-10-23 while scoping `v2-29`'s Muse
setup, and deliberately **not** built there: that item ships an account and a
token, and this is the pattern that would have made turning Muse on pleasant.

The idea is an instruction book per optional feature plus **an online checklist
that knows where you actually are**, with a way to verify each step rather than
asserting it. "If you want this feature, here is how, here is what is done, and
here is proof it works."

**Distinct from `v2-15` and `v2-16`, and the difference is what makes it worth
its own item.** `v2-15` is the operator's one-time fresh-install wizard
(deployment-level: Google, Meta, DNS, email) and `v2-16` is the handbook read
beforehand. This is per-*feature*, per-*community*, opt-in, and **stateful** --
a community admin turning one thing on, months after install, who needs to know
which of six steps they have completed. v2-15's prompting happens in the moment
of install; this persists and is returned to.

**Verification is the substance, not the checklist.** A checkbox an admin ticks
themselves records an intention and is worth little; the value is the deployment
*checking* -- is a token live and unexpired, does the mail domain publish an MX,
did an inbound message ever arrive, has Muse called us. Every v2 item that
reached stage found its real defects in exactly this gap between configured and
working: `v2-33` cost two days to unconfigured Email Routing and a blank
`CLOUDFLARE_EMAIL_SECRET`, and `v2-13`'s own notes record an afternoon lost to
a missing edge certificate. Each was silent on both sides.

Candidates to cover, in rough order of how badly they fail silently today: Muse
and the Facebook mirror, inbound mail (the `mail_domain`/MX trap recorded in
CLAUDE.md), per-community email sending and its templates, per-tenant OAuth,
and a community's own domain.

**Definition of done:** a community admin can open an optional feature, read
what it needs, see which steps are genuinely done as judged by the deployment
rather than by their own ticking, and be told what is wrong when something is
half-configured.

### v2-45 — Coordinates on a city, and a suggested city for a new venue

**Status:** Not started. Raised by Rob 2026-11-01 while stage-testing `v2-24`,
and deliberately not built there — `v2-24` is on the cutover path and
`v2-25`'s import brings real city assignments, so nothing downstream needs
this.

Cities carry no location today. `locations` already carries `lat`/`lng`,
geocoded whenever the address changes, so the missing half is the city end:
give a city coordinates and the venue form can suggest which city a new venue
belongs to instead of asking every time.

**Where the coordinates come from is the first decision.** Either geocode the
city's name when it is created (the geocoding and Places keys are already
per-community in `tenant_secrets`), or take the centroid of the venues already
filed under it. The centroid is self-correcting and needs no new
configuration, but it is empty for a brand-new city — so probably geocode on
create, centroid as a later refinement, with an admin override either way.

**Suggest, never assign.** Same rule REQ-CITIES-01.6 states for the backfill:
"a starting point, not an assignment." The suggestion belongs in the form, is
overridable with no friction, and the server never files a venue on geography.
A community may organise by something that is not geography at all; the cities
table is a label for a group of people.

**No "which of these two?" warning.** This was the first design and it is
wrong. Richmond, Indiana sits about 45 miles from Cincinnati and 40 from
Dayton, so if Richmond is not its own city row, *every* venue there is a coin
flip and the warning fires for a whole region rather than an occasional edge.
A warning that cries wolf over a cluster gets clicked through, which is worse
than no warning. Instead the distance ratio **gates whether to suggest at
all**: clearly nearest one city, prefill it; close between two, leave the field
empty exactly as today. It degrades to current behaviour precisely where
current behaviour is the only honest answer.

**Straight-line distance is a proxy that fails where it matters, and the
DinnerBears data is the proof.** Hamilton and Middletown sit in the
Cincinnati–Dayton corridor on I-75 — Middletown almost exactly midway — and
both are *Cincinnati* dinners, because the Cincinnati group drives there. The
city is a property of the **group**, not of the venue's position. No
coordinate maths produces that answer, which is why the feature is a
convenience for communities whose cities are far apart and will stay manual
for the corridor.

**Two alternatives were considered and rejected, both on Rob's own data.**
Defaulting to the creating admin's own city fails because one organiser runs
several cities — Rob creates for Cincinnati and Dayton both, so it is the same
coin flip wearing a different hat. Sticky-within-the-session (repeat the last
city picked, reset on reload) helps batch entry and cannot drift, since it only
repeats a choice made moments earlier; it is the one variant worth building if
the geographic suggestion proves not to earn its keep, and it needs no
coordinates at all.

**It must degrade to a plain pick.** Geocoding fails, and a residence entered
by hand may have no coordinates, so the form still has to let somebody choose.

**Definition of done:** a city can hold coordinates and an admin can set them;
adding a venue whose address geocodes clearly nearest one city prefills that
city, overridable; a venue between two cities, or with no usable fix, leaves
the field empty and is picked by hand; nothing on the server assigns a city
from geography.

### v2-46 — Split the admin menu: operator, admin, moderator

**Status:** Not started. Raised by Rob 2026-11-01.

One menu serves three audiences today. It is labelled `Admin` for an admin and
`Moderation` for a moderator (`app.component.html`), and inside it every entry
is individually gated — `@if (isAdmin())` around most of the Security and
Settings groups, `@if (isSystemAdmin())` around Communities, `@if (isAdmin() &&
brandConfig.isRoot())` around release composing. A moderator opens the same
tree and finds most of it missing.

**Three audiences, not three permission levels on one list.** An operator
administers the *deployment* — the registry of communities, the inbound-mail
log across all of them, the bug board — and holds no account in most of the
communities they run. An admin runs *one* community. A moderator does the
day-to-day on its members and content. The first is a different job rather
than more of the same one, which is the same argument that put tenant
management at `/api/v1/system/tenants` instead of under `admin/`.

**What moves to a System menu:** `/admin/tenants` (which is already the one
admin-prefixed route behind `systemAdminGuard`, and whose URL should move with
it), `/system/inbound-mail`, `/system/bugs`, and release composing — which is
`isAdmin() && isRoot()` today, an awkward way of spelling "the operator".

**What a Moderator menu holds:** the member list with vouch and the ordinary
ban, attendance and walk-ins, announcements, moderation. Everything a
moderator can already reach — the point is that it is a menu built for them
rather than an admin menu with the holes showing.

**The nav is not the permission.** Every route keeps its guard and every
handler keeps its check; this is about not offering what cannot be used.
`roles.util.ts` already states the rule for the in-handler half — ask
`hasAdminRights`/`isElevatedRole`, never `===` — and the menu should read the
same vocabulary rather than re-deriving it.

**Watch the mobile sidenav, which is a second copy.** The same entries are
listed again as `mat-list-item`s with their own `@if`s, and `isAdminMenuActive()`
matches on URL prefixes in a third place. Three lists that must agree is how
the Connect-button gap in `v2-12` happened; splitting the menu is a good moment
to make them one source.

**Definition of done:** an operator, a community admin and a moderator each
see a menu whose every entry they can use; no entry is hidden inside a group
labelled for somebody else; the desktop menu, the mobile sidenav and the
active-state matching are driven from one declaration; every route keeps the
guard it has today.

### v2-47 — Avatars and merch belong to a community, not to the deployment

**Status:** **Complete** (2026-11-09, tag `v2-47`). Raised by Rob 2026-11-09, from the v2-25 import.
**Blocks the production deployment** (Rob, 2026-11-09) — see the running
order above. Widened the same day to cover `merch_config` (Rob): same
misclassification, same fix.

`avatar` and `merch_config` are the two models still in `GLOBAL_MODELS` as
"reference data `seed.ts` wrote" — a preset avatar list and a store, both
shared by every community on the deployment. Scoping them is the same move
v2-24 made for `cities`, for the same reason: the admin page that manages the
avatar list is `@Roles(ADMIN)` over a table with no tenant filter, so one
community's admin adds and removes presets every other community sees, and
`merch_config` is a singleton pinned to id 1 whose `store_url` and
`founding_bear_product_url` point every community at DinnerBears' store.

**The category is the bug, not the two rows in it.** "Reference data written
by `seed.ts`" describes *when a row is created*, not *who owns it* — the seed
runs before any tenant exists, so everything it writes looks global whether or
not it is. `app_config` and `users` left that category in v2-6 and `cities` in
v2-24, each time for this reason. An audit of `GLOBAL_MODELS` on 2026-11-09
found these two are the last of it: every other entry carries a justification
that holds (`tenants` is circular; `releases`/`release_feedback` are the
platform's own notes; `email_suppressions` is a property of the address rather
than of whoever mailed it; `facebook_deletion_requests` arrives with no host to
resolve; `demo_requests` precedes its tenant and `demo_feedback` outlives it;
`system_reports`' audience is every community's admins; `inbound_emails` must
hold the row that resolved to nobody). **Moving both empties category (2)**,
which is the outcome worth having: nothing is left there to misclassify next.

**What surfaced it.** The DinnerBears import landed on stage with an empty
avatar chooser. Three things had to line up for that: the import skips the
table on purpose (`plan/index.ts` — importing v1's 32 rows would show bears to
every community), `bootstrap.ts` deletes `/avatars/bear-%` so a fresh fork does
not inherit them, and stage had been bootstrapped. Restoring the rows by hand
fixes stage and is exactly the wrong fix for prod, where the second community
to exist would find bears in its picker with no admin able to remove them.

**Member photos are not at risk.** `users.profile_photo_path` stores a path
string, not a foreign key onto `avatar` — which is why the import carries
presets across correctly today, and why scoping the catalogue cannot orphan
anybody's picture. The 32 static files ship in the frontend image
(`frontend/public/avatars/`); only the rows are in question.

**The workaround was the tell.** `bootstrap.ts` deletes `/avatars/bear-%` so
a fresh fork does not inherit DinnerBears' presets. A global table that needs
per-install deletion is a per-install table; that line is this bug wearing a
workaround, and it goes away here.

**The unique index has to move with it.** `path` is globally unique
(`uq_avatar_path`) and becomes unique per tenant, so two communities can both
present `/avatars/bear-wizard.png`. Uploaded avatars keep their own files under
`/api/uploads/avatars/`, and `AvatarsService`'s "static assets ship in the image
and are left alone" rule on delete is unchanged.

**Seeding moves to where the tenant exists.** `seed.ts` writes the 32 presets
and `bootstrap.ts` then deletes them — a round trip that only makes sense while
the table is global. (This said "the init migration seeds" them until the work
started; the init migration only creates the table, and `seed.ts` reads
`prisma/seed-data/avatar.json`. The round trip is the same either way.) Scoped, the seed cannot write the rows at all
(`seed.ts` runs before any tenant), so they move to `bootstrap.ts` and
`tenants-admin.service.create`, precisely as the cities rows did. Whether a new
community starts with the bears, with nothing, or with an operator-chosen
default set is the one open question in this item.

**Answered 2026-11-09 (Rob): one CommunityEvents placeholder, not the bears.**
A new community's picker holds a single neutral silhouette,
`/avatars/cep-default.svg`, shipped in the frontend image and written by
`bootstrap.ts`, `tenants-admin.service.create` and — for communities that
already exist — the migration. Empty was considered and rejected: the picker is
reachable from Profile the moment a community exists, and an empty one reads as
broken rather than as unconfigured. **It is a different file from
`/assets/default-avatar.svg`**, which is what member lists render when somebody
has no photo at all; if picking the only preset produced the same image as
picking nothing, choosing it would be invisible.

**Then the import should carry them.** The exclusion in `plan/index.ts` exists
only because the table is global; once it is not, v1's avatar rows are ordinary
tenant data and REQ-IMPORT-01 takes an amendment saying so. That is the second
half of this item and the reason it is worth doing before more communities
land, not after.

**Who may see a list, and who may edit it** (Rob, 2026-11-09): the rows belong
to the community, its own admin edits them, and only that community's people
see them.

Scoping delivers most of that for free — the host resolves the tenant, so a
visitor to one community's picker cannot be served another's rows. Two gaps
need closing by hand:

- **`GET /avatars/manifest` is public and unguarded.** Its comment explains
  why — the picker "needs the list before a member is fully authenticated,
  same as it did when this was a static `/avatars/manifest.json` file". That
  stopped being true: the only two callers are `profile-settings` and
  `admin-settings`, both behind a session, and nothing on the registration or
  login path touches it. So it takes `JwtAuthGuard` and the comment goes.
  Scoped-but-public would still leak one community's preset *labels* and file
  names to anyone who knows its host.
- **`merch` is already right** and is worth copying rather than re-deriving:
  `@Controller('merch')` is `JwtAuthGuard` at the class, with `RolesGuard` and
  `@Roles(ADMIN)` on the two `admin/config` routes. Members read, the
  community's admin writes. Once the table is scoped, that is exactly the rule
  asked for here.

**Watch the lookups by id.** `AvatarsService` reads and writes by primary key
— `findUnique({where:{id}})`, `update`, `delete` — and an id is globally
unique, so the extension has nothing to narrow and one community's admin can
edit another's row. These become find-then-act, the same correction the email
lookups took when `users` was scoped. This is the only part of the change that
is a security fix rather than a data-ownership one.

**Definition of done:** `avatar` and `merch_config` are both in the scoped list
and `GLOBAL_MODELS`' category (2) is empty; `avatar.path` is unique per tenant
and `merch_config` is one row per tenant rather than the id-1 singleton; a
migration assigns existing rows and no community loses its picker or its store
link; every by-id read and write in `AvatarsService` is tenant-narrowed; the
avatar manifest requires a session and serves only the host community's rows; the
seed writes neither table and bootstrap and tenant creation seed them instead,
with the init-migration round trip gone; the import brings v1's avatar rows
over and REQ-IMPORT-01 records the change.

**Outcome (2026-11-09).** All seven clauses met. 1283 e2e tests across 61
files, up from 1267/60: twelve new scoping cases, three in the import spec,
and one from splitting the manifest test into with- and without-session.
The migration was hand-tested against a populated probe first — a root
tenant, a tenant imported before the move, and an empty one — because the
e2e harness builds an empty database where every copy step selects zero rows.

**Three things the stage pass taught, none of them predictable from the
source:**

1. **Stage's root tenant had no bears to find.** The picker came up holding
   one row, and it was an upload of Rob's rather than the placeholder. The
   v1-era `bootstrap.ts` ran `DELETE FROM avatar WHERE path LIKE
   '/avatars/bear-%'` on every fresh install, deliberately, so a new fork
   would not inherit DinnerBears' set — so stage lost them at install, months
   before this item. The ids proved it: the table began at 36, and 32 of the
   missing 1–35 were the bears. **Step 4 copies from the root tenant's rows**,
   so with root empty there was nothing for any community to inherit, and the
   migration behaved correctly on a table that had already been emptied.
2. **The delete-and-re-import is what restored them**, and it is the only
   thing that could have: the import reads v1's *live* database read-only, and
   v1 still holds all 32 presets and its single `merch_config` row. That run
   also exercised both new import plans end to end for the first time, which
   is the rehearsal the production cutover needs and which no fixture
   substitutes for.
3. **A migration is frozen once `/v2-testing` deploys it**, even with the
   branch unmerged and everything else on it still cheap to change. Prisma
   checksums each applied migration, so an edit in place makes the next
   `migrate deploy` fail — and the stage entrypoint does not fail the
   container on a bad migration, so it would surface later as an
   unrelated-looking 500. A cosmetic defect found afterwards (`NOW()` writes
   MySQL server local time where the app writes UTC, ~5h of skew on
   `created_at`) is therefore left alone; nothing reads the column, since the
   picker orders by `sort_order` then `id`.

**Noted, not fixed:** `provision-tenant.ts` still does not seed the
achievement catalogue, unlike `tenants-admin.create`. Pre-existing and
unrelated to this item, but it is the same class of divergence that file has
had once before — the avatar and merch seeds were added to all three creation
paths here precisely because of it.

### v2-48 — Prove a community's mail and calendar chain without sending to members

**Status:** **Complete** (2026-11-15, tag `v2-48`). Proved end to end on stage: real invite, real mail client, Accept then Decline, both replies logged as `selftest_reply` with no event touched.
Raised by Rob 2026-11-13, from the provider-setup work. **Made a cutover
blocker 2026-11-14** (Rob): *"I will not cut over to dinnerbears until we can
validate email without testing in prod."*

**The problem is that every email defect so far was found in production, by a
member.** A community's mail chain has five independent legs — the Brevo key,
the verified sender, the template ids, the outbound DNS (SPF/DKIM), and the
inbound MX through Cloudflare Email Routing to `POST /rsvp-reply` — and the
only thing that currently exercises any of them is a real event mailing real
members. The admin screen can say a key is *set*; nothing can say it *works*.
The inbound leg is the worst of the five, because `v2-34`'s whole premise is
that it fails silently seven ways.

**The shape: one invite, to the operator's own address, that answers itself.**
An admin presses a button, gets a genuine calendar invite, and replies to it
from their own mail client. The reply coming back is the proof — it is the
only signal that traverses all five legs.

#### Definition of done

1. **Admin-triggered, to the acting admin's own address only.** The address
   comes off the session user, never from a request body: there is no field to
   aim the test at a member, and no way to turn it into a send tool.
2. **A real `METHOD:REQUEST` invite for a near-future event**, so the mail
   client renders Accept / Maybe / Decline. Default start **+1 hour, 30
   minutes long** — long enough to be a real entry, short enough not to
   clutter a day.
3. **The title names the sending domain and says it is a test**, e.g.
   `[Test] CommunityEvents setup check — dinnerbears.com` (Rob, 2026-11-14).
   The domain comes from `baseUrlFor()`, so a wrong host is visible in the
   subject line — that is the bug class this catches, not a cosmetic detail.
4. **Its own UID namespace, carrying a nonce and never an event id.**
   `communityevents-selftest-<nonce>@communityeventsproject.com`, parsed
   *before* `parseEventUid`. No `event_rsvps` row is ever written, so a test
   cannot appear in an attendee list or a count.
5. **Five states on the community's own config row:** `never_run` → `sent` →
   (`delivered`) → `passed`, plus `failed`. **`delivered` is an optional
   waypoint, not a required step** — see the Resend decision below.
6. **`passed` is driven by the reply, and the test stays replyable after it
   passes.** Accept *then* decline is a supported path, not an edge case (Rob,
   2026-11-14: "We should allow an Accept and then a decline also, so we can
   remove it from my calendar"). A later reply is logged and accepted, never
   rejected as unknown — otherwise the decline bounces and the event is stuck
   on the operator's calendar.
7. **The reply resolves its community from the nonce with no ambient tenant.**
   `runUnscoped` to find the row, `runWithTenant` to write it. The nonce is
   unique and **must stay out of `encrypted-columns.ts`**, because an encrypted
   column cannot be filtered.
8. **A distinct inbound-log outcome**, so `v2-34`'s log distinguishes a
   self-test reply from a member's RSVP and from a genuinely unknown UID.
9. **A suppressed address fails loudly.** If the operator's own address is on
   `email_suppressions`, the send is dropped — the test must report *"this
   address is suppressed"* rather than sitting in `sent` looking like a
   delivery fault. That is a real misconfiguration worth surfacing, not a
   false negative.
10. **Reset to `never_run` when the Brevo key changes**, via the existing
    `keyChanged` branch in `PATCH email/config`. A passing test against a
    replaced key is a lie.
11. **Admin-only, rate-limited, audited.**
12. **Tests:** unit on UID parse — a self-test UID, an unmatched nonce, a real
    event UID not mistaken for a self-test and vice versa; e2e on the reply
    branch — pass, a second reply *after* passing still accepted, and an
    unknown nonce recorded distinctly.

#### Decisions taken before any code

**State columns go on `email_provider_config`, not a new model.** It is
already tenant-scoped with exactly one row per community, which is the
cardinality a self-test has. A new model would mean a
`tenant-scoped-models.ts` change for no gain.

**Brevo only, and that is not a limitation of the round trip.** Confirmed
2026-11-14: **the reply leg is provider-independent.** Replies arrive at
`POST /api/v1/calendar/rsvp-reply` from the Cloudflare email worker, off the
domain's MX — Brevo and Resend are outbound-only. An invite sent through
Resend would reply on exactly the same path with no new plumbing. What Resend
lacks is only the *delivery confirmation*: there is no Resend webhook anywhere
in the codebase, and `webhookSecret` / `webhookSecretPrevious` / `webhookId`
are Brevo's despite the un-prefixed names. **Hence `delivered` must be an
optional enrichment rather than a step between `sent` and `passed`** — wired as
a strict chain, the Resend version could never pass, because nothing would
ever move it off `sent`. A provider field on the state is enough to drop
Resend in later.

**Quota is a non-issue.** Rob checked Brevo's own statistics 2026-11-14: the
busiest day ever recorded was **27 emails** against the 300/day free
allowance. A single self-test message needs no quota special-casing.

#### Found while scoping, and relied on

- **All three PARTSTATs are already handled** — `ACCEPTED`→going,
  `TENTATIVE`→maybe, `DECLINED`→not going — and a second reply with a
  *different* status updates rather than being refused. The accept-then-decline
  requirement needs no change to that path.
- **`eventUid()` hardcodes `@communityeventsproject.com` for every tenant**, so
  the UID namespace is the deployment's regardless of community. The self-test
  UID follows it. The *tenant's* domain appears in the title instead, which is
  where it is actually worth seeing.
- **`parseEventUid` matches only two literal event shapes**, so an
  unrecognised UID returns `UNKNOWN_UID` and is discarded. The self-test branch
  must therefore be checked first, not added as a third alternative to that
  regex.

#### As built (2026-11-14)

**State on `email_provider_config`, twelve columns and an enum.**
`selftest_state` is `never_run | sent | delivered | passed | failed`, beside the
nonce, the address, the provider's message id, the provider name, four
timestamps, the latest reply's status, a reply count and an error string.
Migration `20261114120000_email_selftest`, which also appends `selftest_reply`
and `selftest_unknown` to `inbound_emails.outcome` — appended, `ALGORITHM=INPLACE`,
for the reason `20261022090000_inbound_counter_proposal` sets out.

- **`selftest_nonce` is UNIQUE and deliberately not encrypted.** The reply
  resolves its community by filtering on it, and the secret cipher is randomised,
  so an encrypted column could not be filtered at all. It is also kept out of
  the HTTP response (`EmailConfigView`'s omit list), because the screen renders
  the state and has no use for the identifier — there is an e2e test for that.
- **`delivered` is wired as the optional waypoint the decision called for.**
  Brevo's `delivered` callback is matched on the provider **message id**, not on
  the address and subject: an operator's own mailbox receives this deployment's
  other mail too. That meant `BrevoService.send` had to stop returning `void` —
  it now answers `BrevoSendResult { messageId }`, and nothing may depend on the
  id being present. Only a row in `sent` moves, so a late callback cannot walk a
  passed test backwards.

**`EmailService.sendNowOrThrow`, new, is why a failed send is visible.**
`sendNow` falls back to the queue, which is right for a password reset and wrong
here — queued quietly, the test would sit in `sent` reporting a delivery fault
that is really a refused credential, which is the exact class of invisible
failure this item exists to end. Both now share one private `sendBranded`, so
`sendNow`'s behaviour is unchanged. Suppression is checked *before* the send,
explicitly, because the immediate path deliberately bypasses the suppression
list.

**`MailSelfTestService` lives in `EmailModule`, not beside the reply branch.**
CalendarModule already imports EmailModule, so the other direction would be a
cycle — and the Brevo webhook controller, which needs the `delivered` hook, is
in EmailModule too. It needs nothing from `CalendarService`.

**The reply branch is the first question `processRsvpReply` asks** after the
`METHOD:REPLY` check, before `parseEventUid`. `PARTSTAT_TO_RSVP` and
`parseAttendee` were hoisted out of the event path and are now shared by both,
rather than copied.

**Admin: `POST /admin/email/selftest`**, `@Roles(ADMIN)`, three an hour, audited
as `email.selftest_sent`. **No DTO and no body at all** — the address comes off
the session, and there is an e2e test asserting a `toEmail` in the body is
ignored. The config row is `upsert`ed, so a community that has never saved its
email settings can still run the check.

**Frontend:** a *Setup check* card on Admin → Email, between the credentials
accordion and the log — the order an operator works in. Three separate strings
rather than a status chip, because `sent` means "go and look in your mail",
`failed` means "fix this", and only `passed` says anything about the chain. A
400's message is shown verbatim, which is unusual on that screen and is the
point: the server worded it for whoever pressed the button. HTTP goes through a
new typed `MailSelfTestService` with no address parameter, rather than another
`HttpClient` call from the component.

**Tests:** 9 unit cases on the two UID namespaces (both directions — a self-test
UID must not parse as an event, and an event UID must not parse as a self-test),
and `test/mail-selftest.e2e-spec.ts`, 17 cases: the send, the body being
ignored, the subject naming the domain, the +1h/30m `METHOD:REQUEST`, a
non-admin refused, suppression and a refused key both failing loudly with
nothing queued, the pass with **no `event_rsvps` row written anywhere**,
accept-then-decline keeping `passed` and leaving `passed_at` alone, an unmatched
nonce logged as `selftest_unknown` against no community, the `delivered`
waypoint not walking back from `passed`, the key-change reset, and a reply to a
pre-change invite filed as unknown rather than re-passing.

**Not covered by this item, and not claimed:** the template-id leg. The invite
is sent with an HTML body and no provider template, deliberately — a template id
is per-account configuration that may not exist, and a diagnostic that cannot
run until the thing it diagnoses is configured is no use.

#### Found on stage, and fixed there (2026-11-14)

**The first real round trip came back `unknown_uid`, and the cause was a line
length.** Rob ran the check on stage, received the invite, pressed Accept, and
the card stayed on `delivered`. The inbound log told the whole story: two rows,
*"Unrecognised event reference"*, from his own address, subject
`Accepted: [Test] Community Events Project setup check — stage.commu…`. **The
reply had arrived.** MX, Cloudflare Email Routing, the Worker, the shared
secret, the endpoint and the log all worked on the first attempt — the UID
simply did not match.

`UID:communityevents-selftest-<32 hex>@communityeventsproject.com` is **87
octets**, and RFC 5545 §3.1 caps a CONTENT-LINE at 75. So the mail client
folded it across two lines when echoing it back, and `processRsvpReply` unfolded
the iCalendar *after* asking about the UID — the inline
`ical.replace(/\r?\n[ \t]/g, '')` sat in the ATTENDEE parse, several steps
further down.

**The latent half is the part worth keeping.** `parseEventUid` had exactly the
same defect and had never shown it, because an event UID is ~54 octets and never
folds. Nothing about the old code was safe; it was short.

Fixed in two places, deliberately:

- **`unfoldIcs` is now called inside both parsers**, not by their caller. A
  parser that is correct only when somebody else tidied its input first is a
  trap for whoever writes the next caller — which is precisely how this landed.
  `parseAttendee` uses the same helper instead of its own copy.
- **The nonce dropped from 16 bytes to 8**, putting the UID line at 72 octets so
  it cannot fold in the first place. 64 bits is ample for a value that
  identifies a test rather than authorising anything. This is belt and braces,
  not the fix: the parser change is what makes a folded UID from any client
  work.

Six more tests: four unit cases on folded UIDs (including a tab continuation,
a bare newline that must *not* join, and the event UID's latent case), an e2e
reply whose UID is folded mid-nonce, and an e2e assertion that the emitted UID
line stays inside 75 octets.

**This is the item justifying itself.** The defect is invisible to every test
that builds its own iCalendar — the suite passed 1301 cases against a UID
nothing had folded. It took a real mail client, which is exactly the gap the
self-test exists to close, and it was found on stage rather than by a member in
production.

### v2-49 — Tell a social-login member why their password reset never arrives

**Status:** Not started. Raised by Rob 2026-11-25.

**A member who signed up with Google and then uses "Forgot my password" is
sent nothing at all, and told that something was sent.**
`AuthService.forgotPassword` (`api/src/modules/auth/auth.service.ts`) returns
silently on `!user.passwordHash`, which a Google-only account never has:

```ts
// Always return success to prevent email enumeration
if (!user || !user.passwordHash || user.status !== UserStatus.ACTIVE) return;
```

The controller answers with the same reassuring message either way, by design.
So the member waits for a mail that was never queued, tries again, checks spam,
and concludes the site is broken — when their account is fine and the sign-in
button three inches above the link would have worked.

**The silence is deliberate and must stay.** That early return is the
anti-enumeration guard: answering differently for an address that exists would
turn the endpoint into a membership oracle for every community on the
deployment. **This item does not change the HTTP response.** It changes what
is *emailed* to an address that already proved it owns the account, which
leaks nothing to the person who typed it — exactly the reasoning behind the
reset mail itself.

**Shape of the work.** Split the one early return into its three cases. No
user, or a non-`ACTIVE` one, stays silent. A user with no `passwordHash` but a
row in `oauth_accounts` gets a *different* email: this account signs in with
Google (or Facebook — use the row's `provider`), here is the button, and if you
would rather have a password, here is how to set one. A user with neither is
the genuine edge case and stays silent as now.

**Points to settle while doing it.**

- **Name the right provider.** `oauth_accounts` is tenant-scoped and keyed
  `[tenantId, provider, providerId]`, so the lookup is naturally scoped and a
  member may hold both Google and Facebook rows. Name what they actually have
  rather than assuming Google.
- **A linked account is not a social-only account.** Somebody who registered
  with a password and later connected Google has a `passwordHash`, so they
  never reach this branch — correct, and worth a test so it stays that way.
- **This needs its own `EmailCategory`**, not `PASSWORD_RESET`: it is not a
  reset, it carries no token, and filing it under that category would corrupt
  the quota and log picture for real resets.
- **An invite-gated deployment makes the stakes higher.** Registration is by
  invite, so a member locked out this way cannot simply sign up again.
- **The e2e suite can cover this fully** — create a user with
  `passwordHash: null` and an `oauth_accounts` row, POST `/auth/forgot-password`,
  and assert both the unchanged 200 and the mail that was queued.

**Worth considering together:** the login screen could say the same thing at
the point of failure. A member whose email matches a social-only account and
who types a password gets "invalid credentials" today, which is the same dead
end one step earlier. Out of scope unless it falls out cheaply — the email is
what was asked for, and it reaches somebody who has already left the page.

### v2-55 — A graphic at the bottom of every email

**Status:** Complete
**Requested:** by Rob, 2026-12-02, while preparing the DinnerBears cutover.

A community could brand its emails with a logo in the header band, its own
palette and its tagline, but had nowhere to put a sign-off graphic. Adds a
seventh brand image slot, `emailFooter` → `brand_email_footer_url`, rendered
full-bleed at the card's 600px above the brand line.

**Empty is the normal case and means no graphic**, so a community that uploads
nothing keeps the footer it had. There is deliberately no compiled-in fallback:
one would mail a stranger's artwork from every community that had not replaced
it, which is the defect `brand_logo_url`'s DinnerBears fallback already caused
once (v2-10).

**The work was mostly an extraction.** The footer markup existed eight times —
seven hand-copied copies across the event templates in `events.service` and one
in `EmailService.wrapHtmlBody` — so adding a graphic meant eight near-identical
edits or one shared helper. `common/utils/email-footer.util.ts` is that helper,
pure and beside `emailPalette`, taking the resolved graphic rather than reading
config, so the dispatcher cron cannot render one community's footer onto
another's mail. The copies had already drifted: the invite template's brand line
carries `margin:0 0 6px` where the rest carry `margin:0`, because only it has a
second line beneath. That is now the helper's `note` argument.

**The slot is not on the public `/config/branding` payload**, unlike the other
six. No page renders it, so the admin screen reads it from site-settings rather
than widening what every unauthenticated visitor is served.

#### Stage check

Upload a banner in Site Settings → Images, then trigger any email — an invite
to yourself is enough. The graphic should sit across the bottom above the brand
line, scale down on a phone, and leave a community with no upload unchanged.

### v2-58 — Credit the platform in the footer, and tell Muse which build answered

**Status:** Complete (2026-12-04, shipped in the 2.0.0 cutover image `909dba5`)
**Asked for:** by Rob, 2026-12-04, preparing the DinnerBears 2.0 announcement —
"I think we do need to do a formal v2.0 initial release of DinnerBears 2.0
powered by CommunityEventsProject.com."

Two small things that both answer "where did this come from".

**The footer credits the platform.** Above the version line, a community now
shows `{brand} powered by www.communityeventsproject.com`, linked. The brand
name comes from `BrandConfigService`, so it reads in the community's own words.

**It hides itself on the platform's own domain.** `showPlatformCredit()`
lower-cases the host and strips a leading `www.` or `stage.` before comparing,
so `communityeventsproject.com`, `www.` and `stage.` variants all suppress it —
there is no point telling CommunityEventsProject that it is powered by itself.
Every other host shows it. Confirmed on stage 2026-12-04: present on
`stage.tippenhauerworks.com`, absent on `stage.communityeventsproject.com`.

**`/muse/me` reports the build.** `MuseIdentity` gained
`build: { version, gitCommit }` beside the existing `tokenExpiresAt` and
`community`. Muse runs on Glitch and cannot open the site, so before this there
was no way for him to say which build answered him — and during the cutover
that is exactly the question. Confirmed working by Glitch, 2026-12-04.

**`common/utils/build-info.ts` is the one source.** `APP_VERSION` reads
`package.json` once at module load and `GIT_COMMIT` reads the env var the image
is stamped with. `HealthService` and `MuseService` both import it rather than
each deriving their own, so the footer and Muse can never disagree.

#### Notes

`package.json` moved to **2.0.0** in the same image. It had tracked v1's version
through the whole rewrite so the two deployments stayed comparable; v1 has since
moved on to 1.6.4 independently, so 2.0.0 is above both. The displayed version
comes from `api/package.json` by way of `/health` — the root and frontend copies
are kept in step by hand.

`LEGAL_ENTITY_NAME` is still deployment-wide, so the copyright line reads
`Dinnerbear.Com LLC` under the new credit on every community. Correct for
DinnerBears, wrong for everyone else, and already on the cutover's
known-and-accepted list. Its own item eventually.

# Post-migration backlog

Everything known-broken as of the DinnerBears production cutover
(2026-12-05), gathered here as one phase rather than scattered through the
history above. **None of it blocked the migration** — that call was made
deliberately for each item, mostly on the night of 2026-12-04 — and none of it
is a parity regression unless the entry says so.

Items keep the numbers they were first given; nothing is renumbered, so a
commit, branch or tag naming `v2-56` still means this `v2-56`. Where an item
was found before the cutover its write-up has been moved here from its
original position in the history.

**Migration-only items have been dropped** (Rob, 2026-12-05): anything whose
window closed when the production import ran is not a backlog item. `v2-53`
(pre-cutover invite entries duplicating rather than updating — a one-time
population, and the 2.0 note already tells members to delete the old one),
`v2-54` (the email log not surviving the import — its own text said the
decision had a one-shot window), and the `CUTOVER_RUNBOOK.md` corrections
under `v2-70` went this way.

**v2-55 and v2-58 are not here** because they are done and shipped; they stay
in the history above with the rest of the completed work.

| Item | What | Found |
| --- | --- | --- |
| `v2-71` | ~~Member-only profile photos are cached by Cloudflare and served to anybody~~ — **deployed and the edge cache purged; done** | after |
| `v2-56` | **Disabling Brevo does not disable Brevo** — the toggle stops the queue and nothing else. `sendNow` never reads `brevoEnabled`, so password resets, security alerts and verifications keep going out through a provider the operator switched off | before |
| `v2-61` | ~~An uploaded file belongs to no community~~ — **merged, stage migrated and confirmed; production's migration still to run** | after |
| `v2-72` | A token can be issued that no route will ever accept | after |
| `v2-59` | A single +1 stops Muse removing anybody from a Facebook event | after |
| `v2-63` | A blocked email can never be retried | after |
| `v2-64` | An invitation cannot be re-sent | after |
| `v2-65` | Entering a provider's credentials does not turn the provider on | after |
| `v2-62` | Calendar entries are stamped five hours early | after |
| `v2-52` | Enabling push can report success and subscribe nothing | before |
| `v2-50` | Move and cancel the calendar entry an invite already created | before |
| `v2-51` | A guest who wants to join has nowhere to go | before |
| `v2-57` | The email log calls Resend "gmail" | before |
| `v2-66` | Every community's app installs as "CommunityEvents" | after |
| `v2-67` | The push error names a setting that does not exist | after |
| `v2-69` | Every community's Terms names the same legal entity | after |
| `v2-68` | The releases screen shows all 33 releases at once | after |
| `v2-70` | Documents and tooling still describe the pre-cutover world | after |
| `v2-60` | ~~The root tenant's front door tells nobody the story~~ — **deployed; done** | after |
| `v2-73` | A community can give Claude an account of its own — **wanted, not a defect** | after |
| `v2-74` | Both containers report `(unhealthy)` forever — cosmetic | after |
| `v2-75` | The promote script tells you to deploy in a way that does nothing | after |
| `v2-76` | A self-test keeps passing after the provider that passed it is switched off | after |
| `v2-77` | Resend sends get no delivery, bounce or suppression feedback | after |
| `v2-78` | Nothing checks Resend's account allowance, and the daily limit matches no plan | after |
| `v2-79` | Email Admin's panel headers overlap at phone width | after |

Ordered by how much being wrong costs, not by number. "Found" says whether the
item predates the cutover or came out of it.

---

### v2-50 — Move and cancel the calendar entry an invite already created

**Status:** Complete
**Reported:** from v1 DinnerBears prod, 2026-11-25. Not being fixed in v1.

A published dinner was moved from Tue Dec 1 to Wed Dec 2. The website moved.
Members' calendars did not, and pressing resync did not help — resync refreshes
the *subscribed feed*, which is a different calendar entry from the one the
invite email created. Nothing in this repo has ever updated or withdrawn an
entry an invite put there.

**Confirmed against this repo at `c6f9e18`**, read-only, rather than taken from
the v1 analysis:

| Claim | Verified |
|---|---|
| Only two senders carry a `METHOD:REQUEST` | `events.service.ts:1071` (publish invite) and `:1170` (RSVP confirmation), both via `calendarService.buildInviteAttachment` (`calendar.service.ts:449`) |
| Update mail carries no `.ics` | `sendUpdateEmails` (`events.service.ts:675`) queues with no `attachments` |
| Update mail reaches only RSVP holders and guest links | same method; auto-invited non-responders get nothing at all |
| Cancellation mail carries no `.ics` | `sendCancellationEmails` (`:591`), same shape |
| No `METHOD:CANCEL` exists anywhere | `grep -rn "METHOD:" api/src` — only PUBLISH, REQUEST and inbound REPLY/COUNTER |

Two things that make the fix cheaper than it looks. `eventUid` is derived from
the event **id** alone, so the UID is stable across a date or venue change and
a new REQUEST updates the entry rather than creating a second one. And
`update()` already branches exactly where the work belongs
(`events.service.ts:572-580`): cancelled-and-was-published, versus
was-published-and-still-published with `changedDate || changedTime ||
changedLocation`. No new trigger logic is needed — only new content on two
paths that already fire at the right moments.

#### The blocker the report did not find: the queue drops attachments

`sendUpdateEmails` and `sendCancellationEmails` both use `emailService.queue()`,
and **`queue()` never persists `dto.attachments`** — `email_queue` has no such
column (`email.service.ts:411-431`). Only the direct path passes them to the
provider (`:483`). So attaching an `.ics` to either method as written is a
silent no-op, and no test would catch it, because the queue row looks correct.

It is already biting the working path too: `sendNow` falls back to `queue()`
when the immediate send throws (`email.service.ts:446`), so a provider hiccup
during a publish turns an invite email into the same email **without its
invite**, and logs it as a successful queue.

**Recommendation: give `email_queue` an attachments column and have the
dispatcher pass it through**, rather than routing these two through `sendNow`.
It is the only option that also closes the existing hazard, and a publish-time
mass send is exactly when a provider hiccup is likely.

#### Who receives the update or cancellation

**Record invite sends in their own table. Do not recompute.** Recomputing from
current auto-invite settings is not merely approximate, it is wrong in three
directions at once, and the third is not in the report:

1. It misses anyone who has since turned auto-invite off, and mails anyone who
   turned it on after publish.
2. The publish sweep excludes members who had already RSVP'd at publish time
   (`events.service.ts:1041`), and RSVP rows change afterwards.
3. **It assumes the invite was sent.** `sendNow` is gated by `sendingIsBlocked`
   (demo communities, suppression), so some targeted members never received a
   REQUEST and have no calendar entry to correct.

There is no existing record to lean on: `sendNow` writes an `email_queue` row
only when the send **fails**, so a successful invite leaves no trace at all.

Shape: `(tenantId, eventId, userId, email, lastSequence, sentAt)`, unique on
`(tenantId, eventId, email)`, written after a REQUEST is accepted by the
provider. Tenant-scoped, so it must be classified in
`common/tenant/tenant-scoped-models.ts` or the build fails.

The table also makes the next two questions answer themselves: the sweep sends
to whoever is recorded, and never has to reason about current state.

#### Guest links — excluded, and here is why

**A guest link holder has never received a REQUEST.** Both senders address
`users` rows: `sendPublishInvites` queries `users` directly, and
`sendRsvpConfirmation` takes a `userId`. Nothing builds an invite for
`event_guest_links`. So there is no entry in a guest's calendar to move or
withdraw, and sending them a CANCEL would withdraw nothing.

They keep receiving the HTML update and cancellation emails they already get.
If guest invites are ever added, they will appear in the record table and the
sweep picks them up with no further change — which is the main argument for
keying the table on email rather than on `userId`.

#### Members who are Not Going — send it

The question is not what they answered, it is whether an entry is sitting in
their calendar. `sendRsvpConfirmation` fires only on a **new** GOING
(`events.service.ts:956-958`), so declining never produced a REQUEST by that
route — but the publish auto-invite does not consider RSVP status beyond "has a
row", so a member who was auto-invited and then declined **does** have an entry.

Leaving it stale shows them a dinner on a night it is not happening. A REQUEST
with a higher SEQUENCE updates the time while clients keep the existing
PARTSTAT, so this corrects the entry without re-prompting in the clients that
matter. A wrong entry is worse than a declined one.

#### Private locations

`buildInviteAttachment` already takes a `locationAddress` override defaulting to
`event.locationAddress` (`calendar.service.ts:449-453`), so the rule is
expressible — but **the publish sweep's version of it must not be copied.**
`sendPublishInvites` uses a blanket `addressVisible = !event.location?.isPrivate`
(`:970`), which is sound only because every recipient there is, by construction,
a non-responder. The update sweep's recipients include Going members, who have
earned visibility. It must use the per-recipient rule `sendUpdateEmails` already
applies — `locationVisibility.canViewAddressSync(..., rsvp.status === GOING)` —
and pass the result into the builder. Getting this backwards leaks a private
address into a calendar entry, where it persists long after the email.

#### Definition of Done

- `buildCancelAttachment` on `CalendarService`: `METHOD:CANCEL`,
  `STATUS:CANCELLED`, the same UID, `icsSequence(now)`, ORGANIZER and ATTENDEE.
- `email_queue` carries attachments, dispatcher included.
- Invite sends recorded; both sweeps send to the recorded set.
- Update: `text/calendar; method=REQUEST`, new DTSTART/LOCATION, higher SEQUENCE.
- Cancel: `text/calendar; method=CANCEL`, higher SEQUENCE.
- Private-location visibility computed per recipient, not per event.

#### Tests

e2e, asserted per recipient group (RSVP holders, auto-invited non-responders):

- Move a published dinner's date: every recipient's mail carries a REQUEST with
  the same UID, the new date, and a SEQUENCE above the original invite's.
- Cancel it: every recipient's mail carries a CANCEL with the same UID and a
  higher SEQUENCE.
- Negative: a private-location dinner's update invite carries no address to a
  recipient who cannot see one.
- Regression for the queue defect: an attachment survives `queue()` and reaches
  the dispatcher. Without this the other three can pass against a no-op.

#### Stage check

Publish a dinner to yourself, move it a day — the entry should move in Google
Calendar. Then cancel it — the entry should disappear or show as cancelled.

---

### v2-51 — A guest who wants to join has nowhere to go

**Status:** Not started
**Reported:** by Rob, 2026-11-29, while seeding `stage.dinnerbears.com` for the
DinnerBears import rehearsal. Deferred deliberately until after the cutover.

A member shares a guest link for a dinner. The guest opens it, RSVPs, and the
confirmation page offers a **Join** button — "Want to discover future dinners
and join the group?". It is the one moment the app has a non-member who has
just demonstrated interest and whose email address it already holds.

**The button is a dead end.** It is a plain
`<a href="/login">` — no invite token, no event, no email
(`guest-rsvp/guest-rsvp.component.ts:138` and `:174`, on the `confirmed` and
`used` states). Registration is invite-gated, so the guest lands on the login
page, tries to sign up and is refused: `auth.service.ts:169` throws
`no_invite` whenever no token is present and the caller is not the admin
bootstrap. Nothing on the page explains why, and the guest has no way to ask.

The only route through is for an admin to notice unaided and send a member
invite by hand. That is what happened on stage on 2026-11-29 — invites 9 and 10
in `dinnerbears_stage` were issued manually from the admin screen, which is why
they are `type = member` with a NULL `event_id`, and why user 6 carries
`invite_source = 'direct'` and `invited_by = 2` (the admin) rather than any
trace of the guest link they actually came from.

**Confirmed against this repo at `8ea5f08`**, read-only:

| Claim | Verified |
| --- | --- |
| Join carries no token | `guest-rsvp.component.ts:138`, `:174` — `href="/login"`, no query |
| Registration refuses a tokenless signup | `auth.service.ts:169-170` — `AuthFlowError('no_invite')` |
| A guest link knows the email | `event_guest_links.recipient_email`, set at issue |
| No invite is minted anywhere in the guest flow | no `invites.create` under the guest-RSVP paths |
| The correct pattern already exists | `events.service.ts:2355-2375` — the venue reservation path mints an `EVENT_INVITE` with `eventId`, `boundToEmail`, flavor, a 30-day expiry, and sends `/login?token=…` |

**The fix is mostly a copy of a method one screen away.** The reservation path
is the shape: mint an `EVENT_INVITE` bound to `recipient_email` with the
event's id and city, then point Join at `/login?token=…`. `eventId` on the
invite is what makes the rest of the item possible, and it is the field the
manual workaround loses.

**Which flavor is a product decision, and it is not neutral.**
`create-event-invite.dto.ts:6` defaults an event invite to
`InviteFlavor.NON_VALIDATED`, and the event's share dialog already offers both
as badges — "Guest Member" and "Full Member"
(`share-invites-dialog.component.ts:42`, `:55`). Only an `EVENT_INVITE` can
produce a `non_validated` user at all: `auth.service.ts:193` requires
`type === event_invite` **and** `inviteFlavor === non_validated` together. So
today's dead end is also why no guest has ever become a Guest Member — the
role is unreachable from the guest path, not merely unused.

#### The second half: joining does not connect you to the dinner you attended

Even when a guest does become a member by the manual route, nothing ties the
new account to what it came from:

- **No RSVP is created for the event they are attending.** On stage, event 8's
  RSVPs are users 4 and 5 only. User 6 — `rtippenhauer+post@gmail.com`, a real
  member, physically coming — is counted solely inside user 5's
  `additional_guests = 2`. They cannot change their own attendance, and an
  organiser reading the list sees a guest name and a member who appears to be
  going to nothing.
- **`event_guest_links` gains no reference to the user it became.** Row 1 keeps
  `recipient_email` and `used_at` and stops there. The guest and the member are
  two unrelated records that happen to share an address.
- **Attribution lands on the wrong person.** The guest link was created by user
  5; the new member is credited to user 2.

This is the same family as the deferred attendee-count problem — guest rows and
RSVP rows tallied separately, so the two never reconcile. Worth fixing together
rather than twice.

**Definition of Done.** A guest who clicks Join completes registration without
an admin touching anything; the invite they redeem carries the event; the
resulting member holds their own RSVP for that dinner; `event_guest_links`
records which user the link produced; and the attendee list counts them once.

---

### v2-52 — Enabling push can report success and subscribe nothing

**Status:** Not started
**Found:** 2026-11-29, seeding the DinnerBears import rehearsal. Three attempts
to enable push on an iOS home-screen PWA produced no row and no error; the
fourth, minutes later, worked. The difference was elapsed time, not anything
Rob did.

The service worker is registered with
`registrationStrategy: 'registerWhenStable:30000'` (`app.config.ts:29-32`), so
it is not available immediately after launch — it registers when the app goes
stable, or 30 seconds in, whichever comes first. Until then
`swPush.isEnabled` is `false`, and `requestSubscription()`
**returns silently** rather than failing:

```ts
if (!this.swPush.isEnabled || !vapidPublicKey) return;   // push.service.ts:38
```

Both call sites treat that quiet return as success
(`profile-notifications.component.ts:342-343` and
`profile-settings.component.ts:769`):

```ts
await this.pushService.requestSubscription();
this.snackBar.open('Push notifications enabled!', 'OK', { duration: 3000 });
```

So a member who taps Enable in the first seconds after opening the app is told
push is on, no subscription is created, and nothing anywhere records a problem.
They then do not get notifications and have no reason to try again — the app
already told them it worked. This is the same silence the cutover smoke test is
built around, except it is ours rather than the import's.

**Confirmed against this repo at `8ea5f08`**, read-only. Verified on v1 stage by
observation and on this repo by reading; the code is identical in both.

| Claim | Verified |
| --- | --- |
| SW is not ready at launch | `app.config.ts:29-32`, `registerWhenStable:30000` |
| A missing SW returns quietly | `push.service.ts:38` |
| Both call sites claim success anyway | `profile-notifications.component.ts:342`, `profile-settings.component.ts:769` |
| VAPID absence takes the same path | same line — an unconfigured deployment also reports success |

**Fix shape.** Have `requestSubscription()` throw a distinguishable error
instead of returning (`SW_NOT_READY`, `PUSH_UNCONFIGURED`), and have the
handlers either await readiness — `swPush.isEnabled` resolves once the worker
registers — or say "still starting up, try again in a moment". A success
message should only follow a POST the server accepted.

#### Two smaller things found alongside it

**Turning push off is a no-op.** `unsubscribe()` locates the current
subscription with `requestSubscription({ serverPublicKey: '' })`
(`push.service.ts:51-55`); an empty key cannot resolve it, so the call rejects,
`.catch(() => null)` returns `null`, and the method returns before unsubscribing
or sending the DELETE. The row stays on the server and the browser keeps its
subscription. On iOS the only way out is deleting the home-screen app.

**`manifest.webmanifest` is served as `application/octet-stream`**, on both
stage deployments, where it should be `application/manifest+json`. iOS accepted
it, so this is not the cause of anything above, but it is a one-line nginx fix
and the wrong type is the kind of thing a future browser version stops
tolerating.

---

### v2-56 — Disabling Brevo does not disable Brevo

**Status:** Complete — merged to `main` 2026-12-06, tag `v2-56`. Confirmed on
stage by Rob the same day. Superseded detail follows:
**Was:** code complete on `v2-56-email-provider-controls` (`7e5d79e`),
**awaiting the stage pass** — not yet built into a v2-stage image
**Reproduced live on stage, 2026-12-06**, which is the clearest evidence
this item has. Stage tenant 1 has `brevo_enabled = 0`, and two password
resets went out through Brevo anyway, minutes apart:

```
276  password_reset  sent  brevo  created 05:23:25  sent 05:23:25  (immediate)
275  password_reset  sent  brevo  created 05:22:47  sent 05:22:47  (immediate)
277  invite          sent  gmail  created 05:24:17  sent 05:24:35  (queued)
```

`created_at = sent_at` marks the immediate path. The invitation a minute
later went through the queue and correctly fell through to Resend, so the
toggle was working for queued mail and ignored for everything else —
exactly the split this item describes. **The fix is on the branch and has
never been deployed**, so this is still live on both deployments.

**Found:** by Rob, 2026-12-04, during the DinnerBears stage cutover.
**Does not block the prod migration** (Rob, 2026-12-04) — the cutover is
protected by `docs/CUTOVER_RUNBOOK.md` step 9b, which says to enable the
provider explicitly and to prove a *queued* message sends rather than trusting
the Setup check.

The Setup check reported **"Passed — mail works both ways"** on
`stage.dinnerbears.com` at the same moment an invitation to a new member sat in
the email log at `blocked`. Both were true, and that is the defect: the one
feature built to answer *"can this community send mail?"* answered yes when the
answer was no.

**The two paths gate on different things.** An immediate send —
`EmailService.sendNowOrThrow` → `sendBranded` → `brevo.send` — checks
`sendingIsBlocked` and `BrevoService.isConfigured()`, which is the API key plus
the From address. It never reads `brevoEnabled`. The dispatcher, which carries
everything queued, requires `providerConfig.brevoEnabled` as well. The self-test
takes the immediate path deliberately (`mail-selftest.service.ts` gates on
`isConfigured()` so a refused credential surfaces as a finding rather than as a
message queued and forgotten), so it cannot see the flag that stops the queue.

**This is the import's normal landing state, not an exotic one.** The import
forces `brevoEnabled: false` with the credentials withheld, and entering a key
on Admin → Email does not flip the toggle. So every imported community is in
exactly this configuration until somebody notices, and the check actively
reassures them while they are.

**The same gap has a second, worse face, found the same night.** Rob switched
Brevo **off** and Resend on, then registered two accounts. The invitation went
through the dispatcher, honoured the flag, and sent via Resend. Both
verification emails went via **Brevo**, which was switched off, and the email
log says so.

`EmailService.sendNow` — password resets, password-changed notices, security
alerts, email verification, and several event mails — calls `sendBranded` →
`brevo.send()` and consults only `sendingIsBlocked` and, inside BrevoService,
`isConfigured()`. It never reads `brevoEnabled`. So the toggle stops the queue
and nothing else.

That is not only a misleading check, it is a control that does not control. An
operator disabling Brevo because a key leaked, or because the account is over
budget, keeps sending through it — and the one screen they would look at to
confirm reports `brevo` beside each message while displaying the provider as
off. **The fix therefore has to reach `sendNow`, not only the self-test.**
Deciding what "off" should mean for a password reset is the real question: most
likely fall through to Resend as the dispatcher does, and fail loudly if neither
provider is permitted, rather than silently using the disabled one.

**Rob is happy with either fix, and both are small** (2026-12-04): have the
check assert `brevoEnabled` as well as `isConfigured()`, or reword it so it
claims only what it proves. The first is better — a green check that means less
than it says is worse than no check at all. Doing both is better still: assert
the flag, and have the failure message name the toggle rather than the
credentials, since that is the cause it will now be catching.

**Deferred until after the DinnerBears cutover** at Rob's call. The cutover
risk is covered by `docs/CUTOVER_RUNBOOK.md` step 9b, which now says to enable
the provider explicitly and to prove a *queued* message sends rather than
trusting the check.

#### Stage check

On a community with a Brevo key and From address set, switch the provider off.
The Setup check must now fail, and say so in terms of the toggle. Switch it back
on, re-run, and confirm it passes — then send an invite and watch the queue row
reach `sent`, which is the thing the check is standing in for.

**Stage tenant 44 will still read `passed` from before the fix**, earned
through Brevo while Brevo was switched off — see `v2-76`. Re-run the check
there so the recorded pass describes the provider that now sends.

**On a community that falls through to Resend, expect `sent` and not
`delivered`.** Stage tenant 44 is exactly that shape — Brevo off with a key,
Resend overflow on — so it is the one that will show this. The self-test's
delivered leg comes only from `recordDelivered`, which matches on a provider
message id, and the sole webhook route is `@Post('brevo')`. The test still
**passes**, because `recordReply` keys on the nonce alone and sets `passed`
whatever the prior state — it simply skips the middle state. So a stalled
Resend self-test cannot distinguish "not delivered" from "delivered, not
replied to", which is a real loss of signal and not a regression: the
dispatcher's Resend path always behaved this way, and `v2-56` is only what
makes the self-test able to reach it.

**This is our gap and not Resend's** — see `v2-77`. Resend does report
delivery events, and `sendBranded` returning `messageId: null` for a Resend
send is a choice this codebase makes, not a limit it is under.

---

### v2-57 — The email log calls Resend "gmail"

**Status:** Not started
**Found:** by Rob, 2026-12-04, while testing Resend overflow on the DinnerBears
stage cutover. **Explicitly not a blocker for the prod migration** (Rob,
2026-12-04).

**Reproduced live on stage, 2026-12-06.** Rob sent an invitation from the
root tenant with Brevo off and Resend overflow on. `email_queue` row 277:
`category=invite`, `status=sent`, **`provider=gmail`**, created 05:24:17 and
sent 05:24:35. Gmail's own headers on the delivered message read
`mailed-by: rsend.communityeventsproject.com`, which is the Resend Forge
Return-Path. So the row says Gmail, the message went via Resend, and no
Gmail transport was involved at any point.

**Confirmed to go ahead, 2026-12-05**: "adding another provider, let's fix the
enum, we will keep both." This closes a sequencing worry raised the same day.
A provider comparison had put Resend's replacement in question, and `v2-57`,
`v2-77` and `v2-78` all commit to Resend more deeply — renaming the stored
value to `resend` and then dropping the provider would have left a third
fossil beside the `gmail` value and the 500 limit, both of which came from
exactly that. Resend stays, so the rename is safe to run.

**A third provider is a later enum value, not a reason to redesign this.**
Adding one costs a migration whether the enum holds two values or three, so
there is nothing to pre-build here; what matters is that the two values it
holds name the providers that exist.

With Brevo switched off, an invitation went out through Resend and the admin
Email Log recorded its provider as **`gmail`**. The send itself is correct and
`resend_sent_today` increments properly; only the label is wrong.

**Two call sites write it**, as of `v2-56`. `EmailDispatcherService.sendOne`
was the only one when this was found:

```ts
await this.resend.send({ ... });
patch.provider = EmailProvider.GMAIL;
providerConfig.resendSentToday += 1;
```

and `EmailService.recordImmediateSend` now does the same for the immediate
path, which before `v2-56` could not reach Resend at all. **Both must change
together**, or the rename fixes the queued sends and leaves every password
reset, verification and invite still filed under `gmail`.

The cause is that `enum email_queue_provider` still holds only `brevo` and
`gmail`. v1's migration `1749000019000-ReplaceGmailWithResend` swapped the
*service* and left the enum value alone, and v2 inherited it — so every
Resend send ever made, in both versions, is filed under a provider neither
codebase has.

**Worth fixing for when it is read.** The Email Log is the screen an operator
opens during a mail problem, and it currently names a provider that does not
exist here — sending whoever is debugging at 1am hunting for Gmail SMTP
settings that were deleted a year ago.

**It is a data-moving migration**, so it needs hand-testing against a populated
database: the e2e harness only ever builds an empty one, and existing rows must
be rewritten. Add `resend` to the enum, backfill `gmail` → `resend`, drop
`gmail`, then change both call sites above. `docs/DATABASE_SCHEMA.md` and
[[hand-testing-data-migrations]] cover the scratch-database procedure.

**Dropping the value is safe, and is safest now** (confirmed with Rob,
2026-12-05, who chose the pure rename over keeping `gmail` for a future Gmail
sender). There is no Gmail transport anywhere in v2 — `GMAIL_USER` and
`GMAIL_APP_PASSWORD` are classified in `env-classification.ts` but read by
nothing, as `tenant-secret-keys.ts` says — so **no `gmail` row in either
database is a genuine Gmail send**, and the backfill cannot mislabel one. Both
v2 databases were checked on 2026-12-05: the only `gmail` rows are ids 268 and
273 on stage tenant 44, both Resend. That stops being true the moment a real
Gmail path writes a row, which is the argument for doing this before adding
one rather than after.

#### Stage check

Switch Brevo off with Resend configured, send anything, and confirm the Email
Log row reads `resend`. Then confirm older rows that said `gmail` now also read
`resend` rather than being left behind by the backfill.

---

### v2-59 — A single +1 stops Muse removing anybody from a Facebook event

**Status:** Not started
**Found:** by Rob, 2026-12-05, within an hour of the DinnerBears cutover. Muse
added him to the Winterfest event (87) to prove the sync wrote through, then
could not take him off again. He read it correctly on sight: "if there's a +1
Muse can't remove someone from the list. It showed a mismatch on the counts."

**The guard is right and its arithmetic is wrong.**
`facebook-sync.service.ts` refuses to remove anybody from a list it believes it
only partially received, which is correct — a dropped page of guests must never
silently delete the people it failed to see. It decides completeness like this:

```ts
const complete =
  entry.going_count === undefined || entry.going_count === entry.guests.length;
```

**`going_count` counts heads; `guests.length` counts accounts.** A member
bringing one guest is 2 in Facebook's going count and 1 entry in the payload,
carrying `plus_ones: 1`. So on any event where a single person has a +1 the two
numbers can never agree, `complete` is false on every sync forever, and
`clearSourceForMissing` is never reached. The feature does not error — it
reports a warning nobody is required to read and quietly stops removing people.

**Event 87 is the worked example.** `last_going_count` 5, the site counting 4
going (three members plus Jason Foltz as somebody's +1), and one
`facebook_sync` RSVP carrying `facebook_guest_count: 1`. That single guest is
the whole discrepancy, and it was enough to disable removal for the event.

**Definition of done**

- Compare like with like: `going_count` against `guests.length` plus the sum of
  `plus_ones` across the payload, so a complete list with guests reads as
  complete. Keep the guard itself — only the right-hand side changes.
- Decide this at ONE place. The count arrives from Muse and is interpreted
  here; a second interpretation elsewhere is how the two drift apart again.
- A spec with a payload of three accounts where one carries `plus_ones: 1` and
  `going_count: 4`, asserting that `complete` is true and a missing account is
  removed. The regression this fixes is invisible without it, because nothing
  throws.
- The warning text should say which number it compared and what it got.
  "going_count didn't match the guests sent" is true but does not tell an
  operator that a +1 caused it, which is why this took a cutover to find.

**Not to be fixed by dropping the guard.** Rule 12 exists because a partial
read that removes everyone is worse than a stale list: the people it deletes
are really going, and the dinner loses its headcount with no error anywhere.

---

### v2-60 — The root tenant's front door tells nobody the story

**Status:** **Done.** Merged to `main` 2026-12-05 (PR #74) and deployed the
same day in commit `8d0ce48`.
**Found:** by Rob, 2026-12-05, hours after the cutover. He had just rewritten
the root tenant's Our Story and uploaded a story image, saw neither on
communityeventsproject.com, and asked the right question: "Why is the image not
showing up? It's a different page since I'm not logged in?" It is.

**One tenant is the exception, and it is the one visitors see.** On every
community, a signed-out visitor to `/` gets `HomeComponent`, which renders
`home_hero_html`, `about_story_html`, `home_howitworks_html` and the story
image — all editable from the admin panel. On the root tenant `rootLandingGuard`
hands `/` to `LandingComponent` instead, and that page is compiled into the
image: its only dynamic value is `brandName()`. So the operator's own front door
is the one page in the product its operator cannot edit, and the story they
wrote has nowhere to appear.

**It also forked the narrative.** The CEP origin story now exists twice — once
as prose in `landing.component.html`'s `.origin` section and once in the
`about_story_html` row — free to disagree the moment either is touched.

**Definition of done**

- The story band is ONE component, mounted by both pages. Extracted to
  `shared/components/story-section/`, content passed in, nothing fetched
  inside it — which is also the shape REQ-CMS-01.3 needs a block to have.
- `LandingComponent` renders the operator's `about_story_html` and story image
  when there are any, and the existing compiled-in `.origin` copy when there
  are not. A fresh deployment must never show a gap where the section is.
- `hasContent` moves to `shared/utils/` — the rich-text editor stores
  `<p><br></p>` for "empty", so every surface that hides a block needs the same
  test rather than its own.
- `HomeComponent` renders identically to before. The markup and styles move
  verbatim; this item changes what the landing page shows, not what members see.

**Deliberately NOT in this item.** The signed-out root `/` still goes to the
landing page rather than the member home page — showing a prospective customer
the operator's own test community's events, stats and leaderboard is worse than
the problem being fixed. Generalising editable pages beyond this one band is
REQ-CMS-01.2/.4, and Rob has already said he wants the same treatment for
tippenhauerworks.com and future app pages, so the band being shared is the
down payment on that rather than a workaround for it.

---

### v2-61 — An uploaded file belongs to no community

**Status:** Complete — merged 2026-12-13, tag `v2-61`. Migration run on stage
the same day and confirmed by Rob; **production's run is still outstanding**,
see "Run on stage" below. See "How it was fixed" below.
**Found:** by Rob, 2026-12-05, reasoning from the tenant purge to the thing
underneath it: "that means we can't scope the photos to a tenant, you can see
other tenants photos."

**Uploads are partitioned by category, never by community.** `main.ts:130-142`
mounts seven directories — `locations`, `achievements`, `custom-icons`,
`branding`, `avatars`, `reports`, `feedback` — through `useStaticAssets`.
Nothing in the path or the filename records which community a file belongs to,
and `useStaticAssets` applies no guard: these are served to anybody who asks,
signed in or not, tenant resolved or not.

**So the only index of who owns a file is the database rows that point at it.**
Every other scoping rule in this codebase is enforced by
`tenant-scope.extension.ts`; uploads sit entirely outside it, because they are
not rows.

**Two consequences, and the second is the one that makes it urgent.**

1. **A URL is the whole authorization.** A member of one community holding a
   URL from another can fetch it, as can anyone who has never signed in. Files
   cannot be enumerated — names are `<timestamp>-<random>.<ext>` and Express
   serves no directory listing — so this is not a browsable archive. But it is
   security by unguessable URL, and URLs leak the ordinary ways: a forwarded
   mail carrying a story image, a cached page, a shared link, browser history.
   `reports/` and `feedback/` are the sharp end — those are screenshots members
   attached to bug reports, which is precisely the material most likely to show
   somebody else's name or address.
2. **Deleting a community orphans its files instead of erasing them.**
   `tenant-purge.ts` performs no filesystem operations whatsoever — it deletes
   rows, in a carefully worked out order, and stops. The rows it deletes are the
   only record of which file belonged to the community being erased. So after a
   deletion the files remain on disk and remain publicly fetchable, with nothing
   left anywhere that could identify them for cleanup. A community erased at its
   own request still has its members' photographs on the server.

**Definition of done**

- A file's owning community is recoverable **without the database row** — the
  storage path is the obvious answer (`<category>/<tenantId>/<name>`), and it
  is what makes the purge possible at all.
- Serving goes through something that can refuse: resolve the tenant, compare
  it with the file's, and 404 on mismatch rather than 403, which confirms
  existence. `useStaticAssets` cannot do this, so these paths stop being static
  mounts.
- `tenant-purge.ts` deletes the community's upload directory in the same
  operation that deletes its rows, and says in its own comment why it must.
- **Existing files must be migrated, not left behind.** Every stored URL in
  the database points at the old flat path; a change that only affects new
  uploads breaks every photograph taken before it. This is a data-moving
  migration and needs hand-testing against a populated database
  (`docs/DATABASE_SCHEMA.md`, and the standing rule that the e2e harness only
  ever sees an empty one).
- Decide deliberately whether `branding/` is public. A community's logo appears
  in mail that Brevo mirrors from its own servers, so it probably must be — but
  that should be a decision in a comment, not an accident of the current mount.

#### Orphan sweep, done 2026-12-05

The first half of this item — finding what the missing ownership record has
already cost — was run by hand on the production uploads volume.

**57 files, 47.1 MB, quarantined** to
`/mnt/user/appdata/communityevents/uploads-orphaned-2026-12-05/`, a sibling of
`uploads/` and therefore outside every served path. Moved, not deleted, at
Rob's call: **review for a week or two, then remove.**

- `(root)` 10 · `branding/` 21 · `locations/` 22 · `profiles/` 4
- Oldest 2026-06-07, newest **2026-11-23** — nothing from the cutover or
  after, which is what made it safe to touch a live volume.
- The 10 root-level files are the bug `main.ts` documents in its own comment:
  attachments written to the uploads root and returned under a URL nothing
  serves. They were never reachable.

**How "orphaned" was established**, since a wrong answer deletes a member's
photograph: a full `mysqldump` was searched for every filename-shaped token
rather than a hand-listed set of columns — `about_story_html` and announcement
bodies embed upload URLs in rich text, so a column list would have missed them.
Three independent passes agreed on the same 57: raw match, a second pass with
quoted-printable soft breaks unwrapped (stored mail splits long URLs across
lines), and a stem search across the whole dump, which found zero hits. The
detection was re-run immediately before the move and agreed exactly — no file
newer than the first pass was swept up.

**Verified after the move:** 1066 files on disk, 1066 referenced paths, zero
referenced files missing. Every branding and custom-icon URL was fetched from
the origin with a cache-buster and returned 200.

The reverse check found no broken images: 35 referenced names had no file, and
all 35 were benign — 34 `bear-*` avatar assets shipped in the frontend bundle,
and one Google Fonts URL inside an email body that the pattern split on a line
break.

**This sweep is not the fix.** It cleans up what the missing ownership record
has cost so far; the item stays open until a file's community is recoverable
without the database row.

#### How it was fixed, 2026-12-13

**A file's community is in its path, and the stored URL did not change.** That
pairing is the whole design. Files move to `<category>/<tenantId>/<name>`;
every upload URL in the database stays exactly as it is, and the serving route
resolves a file inside the directory belonging to the tenant the **Host header**
resolved to.

Three things follow from not putting the tenant in the URL, and each is worth
more than the tidiness of a self-describing URL:

- **A cross-tenant request is a 404 by construction.** The file is looked for
  in the asking community's directory, where another community's file is not.
  Nothing compares two ids, so nothing can forget to; and nothing answers 403,
  which would confirm the file exists somewhere.
- **The migration touches no rows.** Upload URLs live in columns *and* inside
  rich text — `about_story_html`, announcement bodies — which is why the orphan
  sweep searched a whole `mysqldump` for filename-shaped tokens instead of a
  column list. A migration that rewrote references could miss one, and a missed
  reference is a broken photograph with nothing to say which.
- **Old URLs keep working.** The seven static mounts answered on
  `/api/uploads/...`, outside the `api/v1` prefix; `ProfilePhotosController`
  answered on `/api/v1/uploads/profiles/...`. Both shapes are in the database.
  One rewrite in `main.ts` maps the legacy prefix onto the route's path.

**`useStaticAssets` is gone.** Serving is one route, `UploadsController`, over a
registry (`common/uploads/upload-categories.ts`) where each of the eight
categories declares two separate things: whether it is partitioned by tenant,
and who may read it. Conflating those is how the original bug reads — "served
to anybody" and "belongs to nobody" are different faults that shared a cause.
`ProfilePhotosController` was folded in, so the one category that already had a
guard, a `private, no-store` header and the right idea is now the same code as
the other seven rather than the one place that got it right.

**Eight `diskStorage` blocks became one factory.** They were identical twelve
lines in eight files, which is why the fault was uniform: not one of them
recorded the community, because none of them was where the question got asked.
An upload with no resolved tenant now **fails** rather than landing somewhere
unreachable — which is exactly what the ten root-level files in the sweep were.

**Decisions the definition of done asked for, each argued in a comment:**

- **`branding/` stays public.** Brevo re-hosts a logo out of a sent mail with no
  session, and the login and invite pages render one before there is a session.
  Both readers are unable to authenticate, so the category cannot require it.
  What it can require, and now does, is that the request arrive on the
  community's own host. Branding is published material; nothing a member
  supplied about themselves is in there.
- **`feedback/` stops being public.** It was the worst of the seven: pictures
  members took of their own screens, fetchable by anyone holding the URL. Now a
  signed-in member of the owning community. This is the audit `v2-71` asked for.
- **`reports/` is the one category NOT filed under a community**, because
  `system_reports` is in `GLOBAL_MODELS`: the row outlives the community that
  filed it and is read by every other community's admins. Partitioning it would
  be wrong twice — a purge would erase the directory while the report needing it
  survived, and the admins who are its audience could not resolve it. It gets
  authentication instead of partitioning (any signed-in user, any community).
  The residual exposure is chosen: admin-only would break the compose form,
  where the member who attached the screenshot sees it previewed back.

**The purge now deletes the files, and this was the half that was missing.**
`purgeTenantUploads` runs after the row transaction commits, in all four places
that erase a community — the real delete and the demo's three. Rows first, not
files first, deliberately: a rolled-back transaction that had already deleted
the files leaves a live community with every image broken and no way back,
where a failure after the commit leaves one directory to `rm -rf`, which is
precisely the capability the flat layout did not have. It never throws — the
community is deleted whether or not a directory unlinked — and the directories
it removed, and any it could not, go into the audit entry on the root tenant.

**Two prefix assumptions elsewhere would have broken quietly.**
`SetAvatarDto`'s regex accepted only `/api/uploads/avatars/...`, so a newly
uploaded preset avatar would have been rejected as malformed; and
`toAnonSafeUser` keyed "is this a safe-to-show preset" on the same literal, so
anonymous pages would have started blanking avatars. Both now ask the registry
which category a path names.

#### The migration, hand-tested 2026-12-13

`api/src/migrate-uploads-to-tenants.ts`. Dry run by default; `--confirm`
moves. **Not in the container entrypoint, deliberately** — the entrypoint
starts the app even when a migration fails, so a failure there would serve a
deployment whose every photograph 404s while reporting itself healthy. It is an
operator step inside the deploy window, between `migrate deploy` and letting
traffic in.

Run it **inside the container**, from `ssh root@192.168.2.241` — the containers
are on Unraid and a dev machine's Docker does not have them:

```sh
# Stage -- dry run first, read the orphan list, then --confirm
docker exec CommunityEvents-v2-Stage node /app/dist/migrate-uploads-to-tenants.js
docker exec CommunityEvents-v2-Stage node /app/dist/migrate-uploads-to-tenants.js --confirm

# Production, after stage is confirmed good
docker exec CommunityEvents-v2-Prod  node /app/dist/migrate-uploads-to-tenants.js
docker exec CommunityEvents-v2-Prod  node /app/dist/migrate-uploads-to-tenants.js --confirm
```

No env to pass: **neither container sets `UPLOAD_PATH`** (checked 2026-12-13),
so the script's `/app/uploads` default is the real mount in both —
`…/communityevents_stage/upload` on stage and `…/communityevents/uploads` on
prod, which differ on the host and not inside. `DB_*` come from the container's
own environment, which is what makes running it in there the right call rather
than a convenience. `npm run uploads:migrate` is the same thing for a local
database.

Ownership comes from one query per reference site: the five columns holding an
upload path, the two holding a JSON array of them, `achievements.icon`'s
`img:<path>`, and a **pattern scan** of `app_config.config_value`,
`announcements.body` and `announcement_comments.body` — the sweep's lesson
applied forwards, since a column list would declare a file orphaned while an
announcement still displayed it.

**A file no row claims is left exactly where it is** — not moved, not deleted,
not guessed at, and listed at the end for quarantine by hand. A wrong answer
here deletes a member's photograph.

**Hand-tested against the current stage backup**
(`C:\Users\rtipp\Claude\SQL\communityevents_stage`, the per-table dump taken
2026-12-13 14:26; Rob pointed at it after a first pass against the older
`communityevents_stage-pre-v2-98` single file, which gave identical counts).
Eight tenants, loaded into a scratch database on the dev container, with a flat
uploads tree built from exactly the filenames those rows reference plus four
planted orphans.

136 referenced files across six categories -- 92 `locations`, 34 `branding`, 6
`reports`, 2 `custom-icons`, 1 `avatars`, 1 `profiles`. 109 moved, 21 copied, 6
left flat in `reports/`, 4 orphans untouched; all 157 resulting paths verified
present, nothing left flat that should have moved. A second `--confirm` run
reported 151 already in place and moved nothing.

Two things the real data settled that a synthetic fixture would not have:

- **Four `users.profile_photo_path` values are Google OAuth URLs**
  (`lh3.googleusercontent.com`). `parseUploadUrl` answers null for them, which
  is what stops the deletion call sites unlinking a path derived from an
  off-site URL. The same answer protects the 69 `/avatars/bear-*.png` rows that
  ship in the frontend image -- only 1 of the 70 `avatar` rows is a real upload.
- **Two tenants (21, 28) have no upload directories at all.** A community that
  uploaded nothing still has to delete cleanly, which is why
  `purgeTenantUploads` uses `rm --force` and has a spec for it.

#### What the real volumes hold, measured 2026-12-13

Read off both containers before deploying, because the hand test's synthetic
tree was nothing like them.

| | Stage | Production |
|---|---|---|
| Files on disk | 1,288 | 1,067 |
| Referenced by the database | 136 | — |
| Would move or copy | 151 destinations | — |
| Left flat in `reports/` | 8 | (no `reports/` yet) |
| **Orphans, left in place** | **1,138** | — |
| Root-level files | 12 | 0 |

**Stage's dry run will print 1,138 orphan paths, and that is not a failure.**
It is this bug's cost, at the scale a volume reaches when communities really
are deleted: stage has had demos created and destroyed repeatedly and carried
two import rehearsals, and every one of those deletions orphaned files because
nothing recorded whose they were. Production's equivalent number was 57,
swept by hand on 2026-12-05, and production has never had a community deleted.
Per category on stage: 1,043 `locations`, 68 `branding`, 15 `profiles`, 8
`feedback`, 4 `custom-icons`.

The counts reconcile exactly — 151 destinations + 8 flat + 1,138 orphans + 12
root-level accounts for all 1,288 files plus the 21 extra copies — which is the
check worth repeating against the real dry run.

Two things on disk that the registry does not know about, both harmless and
both left alone:

- **`restaurants/`, on stage and prod, empty on both.** A directory from before
  locations were called locations. Nothing writes it and nothing serves it; it
  is not in `UPLOAD_CATEGORIES`, so the migration ignores it and the purge
  never touches it. Worth deleting by hand one day, not by this script.
- **12 root-level files on stage**, the same bug `main.ts` used to document:
  written to the uploads root by two upload routes and returned under a URL
  nothing served. Never reachable. Production's ten were quarantined by the
  2026-12-05 sweep; stage's twelve are still there and the migration does not
  move them, because nothing can say whose they are.

**21 files are claimed by two communities, and it is not a hypothetical.** All
21 are tenant 44 (`stage.dinnerbears.com`) and tenant 48
(`demo.dinnerbears.com`), its demo clone — 20 restaurant photographs and one
profile photo. The demo seed copied rows pointing at the same files rather than
copying the files. A move would break one of the two references, so the script
**copies** into each claiming tenant and reports it. Worth knowing separately:
it means a demo built from a real community shares its files, so deleting the
demo would have taken the parent's photographs with it had the purge been
written to follow references instead of the directory.

**Why it did not block the cutover.** The deployment ran one real community
until 2026-12-05. Cross-tenant reads need a second community whose files are
worth reading, and the orphaning only matters once a community is deleted,
which has never happened in production.

#### Run on stage, 2026-12-13

`--confirm` on `CommunityEvents-v2-Stage`: **moved 130, extra copies written
21, failed 0** — 151 destinations, exactly the projection, and the disk
afterwards reconciled to the file: `locations` 1/45, 10/20, 44/27, 48/20;
`branding` 1/6, 10/5, 26/5, 35/6, 44/6, 48/6; `custom-icons` 1/1, 10/1;
`profiles` 44/1, 48/1; `avatars` 1/1. `reports/` stayed flat at 8, the 12
root-level files were untouched, `restaurants/` stayed empty, and the 1,138
orphans were left in place. The 20+1 files tenant 48 shares with its parent
appear under both, which is the copy branch firing on real data.

**Rob's testing pass then added ten files**, which is the better evidence: they
landed directly in `branding/44`, `locations/44` and `profiles/44` rather than
flat, so new uploads are partitioned at write time and not merely migrated
ones.

**Not a regression, raised during testing:** `/feedback` asks for a login on
both stage and `www.dinnerbears.com`. The three feedback routes have carried
`validatedMemberGuard` since well before this item and the branch touches no
frontend file; production proves it independently, being on `:v2-prod` and
having none of this work. What the item *did* change there is that the
screenshots under that gated board stopped being public — the page was
protected and its images were not.

**Still open.** Stage's 1,138 orphans have not been quarantined; the question
of whether to sweep them to a sibling of `uploads/`, as the 2026-12-05
production sweep did with 57, is Rob's and unanswered. Production has not been
migrated.

#### Regression found by Rob's testing, fixed 2026-12-13

**A screenshot could be uploaded but the ticket could not be submitted** --
*"images must be uploaded here first"*, on both the feedback board and the
reports board. `CreateFeedbackDto.ATTACHMENT_PATH` and
`CreateSystemBugDto.SCREENSHOT_PATH` matched only `/api/uploads/<dir>/`, the
pre-item prefix, while the upload route now answered `/api/v1/uploads/<dir>/`.
The upload succeeded and the URL came back correct, so nothing failed until
`@Matches` rejected the value the app itself had just produced.

**Why the sweep missed it, and the lesson worth keeping.** This item removed
hand-written prefixes from `SetAvatarDto` and `toAnonSafeUser` after grepping
for `/api/uploads`. That grep cannot match `\/api\/uploads\/`: **a regex
literal hides from a search for the thing it contains.** The rule this item
wrote -- never write an upload prefix as a literal -- was checked with a
method structurally unable to see two of its violations. Search for the
escaped form too, or better, give the shape one owner.

`attachmentPathPattern(category)` in `upload-paths.ts` is now that owner, and
accepts **both** prefixes: a ticket may cite an older screenshot, so rejecting
the legacy shape rejects the history. The spec that fails next time asserts the
validator against what `storedUrlFor` actually returns, for every category --
a check a hand-written copy of either side cannot make.

**The e2e suite passed with the bug present.** It exercises the upload route
and the create route separately and never the handoff between them, which is
the gap that let this reach stage. Not closed by the fix.

---

### v2-62 — Calendar entries are stamped five hours early

**Status:** Complete, with `v2-98`. The conversion was written backwards in
`ics.util.ts`; it now lives in `wallClockToInstant`, in one place, because a
timestamp five hours early is a sign the rule is misunderstood rather than
that one line was typed wrong. On `v2-stage` as `8179840`.
**Found:** by Rob, 2026-12-05, comparing calendar feeds either side of the
import.

v2 writes `LAST-MODIFIED:20261118T174237Z` where v1 wrote `224237Z`, and
`SEQUENCE` is low to match. **The stored values are identical in both
databases**, so nothing was lost in the import — this is the rendering of a
stored timestamp, and the server stores local Eastern time rather than UTC,
which is a five-hour difference in November.

**Low impact today only by accident.** Every UID changed at the cutover, so
calendars treated every entry as new and never had to compare sequences. The
bug bites the next time an event is edited and a calendar has to decide which
version is newer.

**Definition of done**

- Fix the conversion where it happens, not at the call site.
- **Audit every other place the same conversion is made.** A timestamp written
  five hours early in one file is a sign the rule is misunderstood, not that
  one line was typed wrong; `DTSTAMP`, `CREATED` and the reminder arithmetic
  all deserve the same look.
- A spec that pins a known local time to its expected `Z` value, so the next
  person cannot "fix" it back.

---

### v2-63 — A blocked email can never be retried

**Status:** Complete — merged to `main` 2026-12-06, tag `v2-56`. Confirmed on
stage by Rob the same day. Superseded detail follows:
**Was:** code complete on `v2-56-email-provider-controls` (`7e5d79e`),
**awaiting the stage pass** — not yet built into a v2-stage image
**Found:** by Rob, 2026-12-05, trying to re-send Don's invitation after
enabling the provider. It had been queued while sending was off, so it sat at
`blocked`, and the retry button did not touch it.

`EmailService.retryFailed` (`email.service.ts:969`) updates only
`status: FAILED`:

```ts
where: { status: EmailQueueStatus.FAILED },
```

`BLOCKED` is the status a message takes when the provider was off at queue
time — which, per `v2-56`, is the normal landing state of every imported
community. So the one status most likely to need a retry is the one status
retry ignores, and the only way out was to revoke the invitation and have
somebody send a new one.

**Definition of done**

- Retry covers `BLOCKED` as well as `FAILED`, or the screen offers a separate
  action that does and says what it will send.
- The count reported back distinguishes the two, because retrying a blocked
  message is an operator saying "the provider is fixed now", which is a
  different claim from "try that failure again".

---

### v2-64 — An invitation cannot be re-sent

**Status:** Complete — merged to `main` 2026-12-06, tag `v2-56`. Confirmed on
stage by Rob the same day. Superseded detail follows:
**Was:** code complete on `v2-56-email-provider-controls` (`7e5d79e`),
**awaiting the stage pass** — not yet built into a v2-stage image
**Found:** by Rob, 2026-12-05, same incident as `v2-63`.

`InvitesService` (`invites.service.ts:61-71`) refuses a second invitation to an
address that already has a live one — correct, or an admin pressing a button
twice sends two. But there is no path that re-sends the existing invitation
either, so when the first send fails for a reason outside the invitation
(provider off, as here), the only route forward is to revoke the row so the
duplicate guard stops matching, and ask somebody to create it again from
scratch.

**Definition of done**

- A **Resend** action on an existing live invitation that re-queues the mail
  without minting a new token, so links already sent keep working.
- It must be visible where the failure is visible. An admin who sees an invite
  stuck at `blocked` should be able to act on it there.
- Resending does not extend the expiry silently — if it should, say so on the
  button, because `v2-51`'s 48-hours-means-48-hours work is in the same area.

---

### v2-65 — Entering a provider's credentials does not turn the provider on

**Status:** Complete — merged to `main` 2026-12-06, tag `v2-56`. Confirmed on
stage by Rob the same day. Superseded detail follows:
**Was:** code complete on `v2-56-email-provider-controls` (`7e5d79e`),
**awaiting the stage pass** — not yet built into a v2-stage image
**Found:** by Rob, 2026-12-05: "adding a new email provider should either turn
it on or pop up a message that it needs turned on."

Saving a Brevo key and From address leaves `brevoEnabled` exactly as it was,
and nothing on the screen says so. The import sets it false deliberately, so
for an imported community the natural sequence — paste the credentials, run
the Setup check, see it pass (`v2-56`), send an invitation — ends with the
invitation `blocked` and no indication why.

**Definition of done**

- Either saving credentials for a provider that is off offers to enable it, or
  the screen states plainly that the provider is still off and will not send.
  Silently saving half a configuration is the thing to stop doing.
- Pairs with `v2-56`. That item makes the check tell the truth; this one stops
  the operator needing the check to find out.

**Explicitly not auto-enabling without saying so** (Rob, 2026-12-05). He
enabled it by hand at 19:44 on 2026-12-04 after testing and expects that to
stay a decision, not a side effect.

---

### v2-66 — Every community's app installs as "CommunityEvents"

**Status:** Not started
**Found:** by Rob, 2026-12-05, adding DinnerBears to his iPhone Home Screen
and being offered "CommunityEvents" with the DinnerBears icon.

`public/manifest.webmanifest` and `index.html`'s `apple-mobile-web-app-title`
are static files served before Angular boots, so they carry the deployment's
name and icons rather than the community's. `frontend/CLAUDE.md` already warns
that these two files have no CSS-variable indirection and do not follow admin
branding; the consequence nobody had met until today is that the installed app
— the icon on a member's phone — wears the wrong name.

**Definition of done**

- The manifest is served per tenant, resolved the way every other tenant
  decision is, rather than shipped as a static asset.
- `apple-mobile-web-app-title` and the icon set follow it.
- **Members who already installed the app keep working.** An existing Home
  Screen web clip holds the old manifest, and `v2-52`'s push findings came out
  of exactly that staleness — so the item is not done until re-adding is
  either unnecessary or clearly signposted.

---

### v2-67 — The push error names a setting that does not exist

**Status:** Not started
**Found:** by Rob, 2026-12-05, after an announcement did not reach his phone.

Enabling notifications failed with **"Could not enable push notifications.
Please try again."**, and the in-app settings screen said notifications were
blocked — pointing at a browser permission. On iOS, Web Push only works inside
a standalone Home Screen PWA; the permission the message implies is not where
the user is being sent, and "try again" does not describe the fix, which was to
re-add the app to the Home Screen.

**Definition of done**

- On iOS, detect that the page is not running standalone and say that
  specifically: this must be opened from the Home Screen icon.
- Stop saying "try again" for a condition that repeating will not change.
- Related to `v2-52`, which is about the subscription silently not happening;
  this one is about what the member is told when it does not.

---

### v2-68 — The releases screen shows all 33 releases at once

**Status:** Not started
**Found:** by Rob, 2026-12-05, after the release history rebuild restored v1's
full list.

The screen was written when there were eight entries and renders every release
in full. There are now 33, and 2.0's note alone is long.

**Definition of done**

- Collapse to a list of versions with the newest expanded, or paginate — either
  is fine, as long as a member can find a version without scrolling past every
  one that came after it.
- The unread/last-seen behaviour (`last_seen_release_id`) must survive it.

---

### v2-69 — Every community's Terms names the same legal entity

**Status:** Not started
**Found:** 2026-12-05, reviewing what the cutover made visible.

`LEGAL_ENTITY_NAME` is a deployment-wide environment variable, but the Terms
of Service and Privacy Policy it fills in are per-community documents. A
community on its own domain, with its own mail and its own members, publishes
legal documents naming somebody else's entity.

**Definition of done**

- The entity is a per-community setting, falling back to the deployment value
  when blank — the same most-specific-first shape `AppConfigService` already
  uses for contact addresses.
- A community that has not set one must not silently publish the operator's.

---

### v2-70 — Documents and tooling still describe the pre-cutover world

**Status:** Not started
**Found:** 2026-12-05, during and after the cutover.

Small, but each one misleads somebody doing something consequential:

**Corrected 2026-12-05:** this item originally claimed `CLAUDE.md` and the
`/stage` skill were stale because stage had been renamed to `demo.`. They are
not, and the rename was temporary.

Rob switched the stage deployment's DinnerBears tenant from
`stage.dinnerbears.com` to `demo.dinnerbears.com` **to test images in email**,
then flipped it back. The reason it works is the reason it cannot stay: NPM's
`$lan_only` map matches any host containing `stage.` and returns 444 to
anything not from home, the office, WireGuard or Cloudflare-with-a-home-client.
Brevo mirrors email images from its own servers at send time, so on a `stage.`
host that fetch is refused and every image in the mail renders broken. A host
without `stage.` in it is reachable publicly — which is exactly what the lock
exists to prevent, so it is a deliberate temporary swap, not a fix.

**Stage is LAN-only again as of 2026-12-05, which is the intended state.** The
cost is that email images cannot be verified on stage without repeating the
swap. The root tenant was never renamed: `communityevents_stage` holds
`stage.communityeventsproject.com` for it, confirmed against the database. A
404 from `demo.communityeventsproject.com` is the correct answer for a host no
tenant claims, not a broken `domain` row.

**This is worth a real item rather than a note.** Proving a community's mail
chain on stage requires either the swap above or an exemption in the
`$lan_only` map, and `v2-48`'s self-test is the feature that most needs it.

- `/v2-done` step 2 instructs an edit to CLAUDE.md sections that no longer
  exist ("Completed v2 Items", "Current v2 Work Item", "V2 Rewrite Status"),
  so the command cannot be followed as written and was skipped on 2026-12-05.

---

### v2-71 — Member-only profile photos are cached by Cloudflare and served to anybody

**Status:** **Done.** Fix merged to `main` 2026-12-05 (PR #75) and deployed
the same day in commit `8d0ce48` to stage and both production hosts. All 11
production profile-photo URLs were purged at the edge and re-checked: each now
answers `401` with `cf-cache-status: BYPASS`. Closed.
**Found:** 2026-12-05, while inventorying orphaned uploads for `v2-61`. An
unauthenticated `curl` of a profile photo returned `200 image/jpeg`.

**The code gets this right and the CDN undoes it.**
`ProfilePhotosController` exists precisely so profile photos are not public —
its own comment says "streamed through this route so they're only viewable by
signed-in members, not the open web" — and `main.ts` deliberately leaves
`profiles/` out of the static mounts for the same reason. The guard works: a
request for a file that does not exist returns **401**.

But the response for a file that *does* exist carries

```
cache-control: max-age=49586
expires: Sun, 06 Dec 2026 05:30:00 GMT
```

with no `private` and no `no-store`, because it is `res.sendFile`'s default.
Cloudflare caches image extensions by default, so the first signed-in member to
view a photo puts it in the edge cache, and from then on **anyone** with the
URL gets it without credentials, for roughly fourteen hours, renewed on every
hit.

**Proved, not inferred** (2026-12-05):

| Request | Result |
| --- | --- |
| `GET /api/v1/uploads/profiles/<real>.jpg` | `200 image/jpeg`, `cf-cache-status: HIT`, `age: 9019` |
| the same URL with `?cb=<random>` | **401** — cache bypassed, guard enforced |
| `GET .../profiles/<nonexistent>.jpg` | **401** |

The query string is the whole difference, which is why this survived: every
test anyone would run by hand, and the app itself, request the bare URL.

**Definition of done**

- The response sets `Cache-Control: private, no-store` (and no `Expires`)
  before the body is sent. `res.sendFile` will not do this on its own.
- **Purge the existing Cloudflare cache for this path** — fixing the header
  does not evict what is already at the edge.
- Decide whether an edge rule should refuse to cache `/api/v1/uploads/profiles/*`
  regardless, as defence in depth: a header is one `sendFile` away from being
  lost again, and the next private category added will inherit the same trap.
- **Audit every other authenticated route that returns a file.** The report and
  feedback attachment mounts are the ones to look at first, since those are
  screenshots members attached to bug reports.
- A spec asserting the header on this route, because nothing else in the
  system will ever notice its absence.

**Relationship to `v2-61`.** That item is about uploads having no owning
community. This one is narrower and worse: a category the code *does* protect
is unprotected in production anyway. Fixing `v2-61` by moving everything behind
a guard does not fix this — a guarded response with a public cache header is
still public.

---

### v2-72 — A token can be issued that no route will ever accept

**Status:** Not started
**Found:** by Rob, 2026-12-05, after issuing a token on Admin → Automation
Accounts for the Claude automation account imported from v1. The screen
reported it connected, correctly — the token is real, stored, unrevoked and
good until 2027-02-03. It authenticates nothing.

**Issuing and verifying disagree about what an integration account is.**

```ts
// integrations.service.ts — requireIntegrationAccount
account.role !== UserRole.MUSE && account.role !== UserRole.AUTOMATION
    -> "That account is not an integration account."

// api-token.service.ts — verify
if (row.user.role !== UserRole.MUSE) return null;
```

An `automation`-role service account passes the first and fails the second, so
a token issued to it is refused on every route that accepts one — and the only
routes that accept one are `muse/{*splat}`, the single place
`MuseTenantMiddleware` is mounted.

**Neither half is wrong on its own, which is why this survived.** `verify`'s
restriction is deliberate and commented: Claude's automation account is a
service account too, and must not be able to drive the Muse endpoints. The
issuing check is the looser, older idea of "an integration account". The defect
is that nothing reconciles them, so the admin UI offers a credential the API
cannot honour, and the operator finds out by a 401 that says only "A valid
integration token is required."

**Definition of done**

- One answer to "may this account hold an integration token", used by both
  sides. If `muse` is the only role a token can authenticate as, then it is the
  only role a token may be issued to, and the screen should refuse — saying
  why — rather than minting one.
- If `automation`-role tokens are meant to be useful, they need a route that
  accepts them; that is a larger decision and should be made explicitly rather
  than implied by an issuing check.
- The 401 should distinguish "no such token" from "this token's account cannot
  use this route". The present message sends an operator to check the token,
  which is the one thing that is fine.
- A spec asserting that whatever `requireIntegrationAccount` permits,
  `verify` accepts. The two live in different modules and nothing today
  connects them.

**Related:** the account's role is deliberately mutable — automation login flips
it up to `admin` and back to browse role-gated pages — so any reconciliation
must survive that flip rather than reading the role once at issue time.

---

### v2-73 — A community can give Claude an account of its own

**Status:** Not started. **Wanted** (Rob, 2026-12-05): "I would like tenants to
be able to create a claude account for their tenant only."

**This is the answer to the question `v2-72` leaves open.** That item records
that an `automation`-role account can be issued a token no route accepts. The
reason not to simply delete the issuing path is this: a per-community Claude
account is wanted, and once it exists those tokens have somewhere to go.

**It also resolves a tension rather than weakening it.** Automation login is
refused for non-root tenants in production, and the comment explains why:
`CLAUDE_AUTOMATION_SECRET` is **one platform-wide value**, so accepting it on
any community's host would be "the operator silently acting as someone inside
their community". That objection is about a *platform* credential reaching
*into* a community. It does not apply to a credential a community's own admin
creates, holds and can revoke — that is the community deciding for itself, which
is the opposite relationship.

So the shape is already right: the token names its own tenant,
`MuseTenantMiddleware` establishes the tenant from it, and `api_tokens` is a
scoped model. What is missing is a role whose tokens verify, and routes that
accept them.

**Definition of done**

- A community admin can create a Claude account on their own Automation
  Accounts screen, issue a token, see the prefix, and revoke it. No operator
  involvement, and nothing platform-wide.
- **The token reaches that community and nothing else.** This is the whole
  requirement. It must be impossible for a token issued by one community to
  resolve anywhere but that community — proved by a spec that presents a
  community's token to another community's host and asserts a 401, which is
  the test that would have caught the `v2-72` class of mistake too.
- **It must not be able to drive the Muse routes.** `verify`'s role check
  exists for exactly that reason and should survive: Muse's integration and a
  community's Claude account are different things that both happen to be
  service accounts.
- Decide what it *can* reach, explicitly and narrowly, rather than by
  inheriting an existing guard. "Whatever an admin can do" is the easy answer
  and the wrong one — an automation credential sitting in a config file should
  not be able to delete the community.
- **Its actions are attributable.** `audit_log` already records the actor;
  a Claude account's writes must be distinguishable from a person's, or the
  log stops answering "who changed this".
- The platform-wide `CLAUDE_AUTOMATION_SECRET` path stays as it is — root
  tenant only, stage only for anything else. This item does not relax it; it
  makes it unnecessary for the case people actually want.

**Decided** (Rob, 2026-12-05): **the community's admin creates it themselves**,
and it behaves like v1's single-tenant Claude account. No operator-created
variant, so no consent record is needed and the 2026-08-18 rule is untouched —
the only way a Claude account exists inside a community is that community's own
admin making one.

"Functions like the one in v1" is the behavioural spec: v1 had exactly one
community, so its Claude account had the run of it. The v2 reading of that is
*the same capability, bounded by the tenant* — which is what the scoping
extension already gives any correctly-scoped caller, and why the test that
matters is a token from one community presented to another's host.

---

### v2-74 — Both containers report `(unhealthy)` for ever

**Status:** Complete (2026-12-06, shipped with `v2-75`, `v2-91` and `v2-92`
in the build that holds 2.0.1; live on production 2026-12-07 as 6c3805f).
The probe names `127.0.0.1`. No IPv6 listener was added, for the reason the
Definition of Done gives.
**Found:** by Rob, 2026-12-05, during the `8d0ce48` deploy. **Cosmetic** — the
containers are healthy, and nothing acts on the status: there is no `depends_on:
condition: service_healthy`, no orchestrator restart policy keyed on it, and
NGINX Proxy Manager routes by hostname rather than by health. The only cost is
that `docker ps` has been lying since the first v2 image, which makes it
useless for the one question it exists to answer.

**The probe asks the wrong address.** `Dockerfile:68`:

```
CMD wget -qO- http://localhost:8080/nginx-health || exit 1
```

The endpoint itself is fine — `docker/nginx/nginx-combined.conf:50` returns a
flat `200 healthy`. The mismatch is one layer below. The image is Alpine, where
`localhost` resolves to `::1` first, and nginx is listening IPv4-only:
`nginx-combined.conf:2` is a bare `listen 8080;` with no `listen [::]:8080;`
beside it. So `wget` connects to `[::1]:8080`, gets nothing, and the probe has
failed three times in a row on every container that has ever run this image.

**Definition of done**

- The probe names `127.0.0.1` rather than `localhost`. That is the whole fix,
  and it is preferable to adding an IPv6 listener: a loopback health probe has
  no reason to care which stack it crosses, and a second `listen` directive
  would be a new surface added to make a diagnostic work.
- Confirm `docker ps` shows `(healthy)` on stage before promoting, since that
  is now the only thing that reads it.

**Related:** `scripts/promote-v2-prod.sh` is the other half of the same lesson
from this deploy — see `v2-75`. Both are cases of a deploy-time signal that
reads as reassuring while meaning nothing.

---

### v2-75 — The promote script tells you to deploy in a way that does nothing

**Status:** Complete (2026-12-06, shipped in the build that holds 2.0.1; live
on production 2026-12-07 as 6c3805f). The closing message now
says what `docker restart` actually does and points at the Force Update link
in the Docker tab's **Version** column -- which is where it lives, and not in
the container's icon menu, a distinction that cost Rob a search on the 2.0.1
deploy.
**Found:** by Rob, 2026-12-05, deploying `8d0ce48` to production. **This cost
real time**, and the reason it did is the point: the advice looks like it
worked. `docker pull` reports the new image, `docker restart` returns `0`, the
container comes up, and it is running the old bytes.

`scripts/promote-v2-prod.sh` closes with:

```sh
echo "    Production does not restart itself. Pull the new tag on Unraid:"
echo "      docker pull $PROD_IMAGE && docker restart CommunityEvents-v2-Prod"
```

**`docker restart` cannot pick up a new image.** A container is bound to the
image **ID** resolved when it was created, not to the tag. Re-pointing the tag
leaves that binding alone, so restarting replays the same layers; the container
must be recreated. On Unraid that means an **Apply** on the container's template
in the GUI (or `docker rm` plus a recreate, which on Unraid means losing the
template's own argument list unless it is dumped first). The health line the
script prints next — `curl /api/v1/health` and compare `gitCommit` — is what
eventually exposes it, but only to somebody who does not trust the step above
it.

**Definition of done**

- The closing message says to recreate, not restart: Unraid GUI → the
  container → **Apply**, which pulls and recreates in one action.
- It keeps the `gitCommit` check, and says explicitly that the check is how you
  know the recreate took — the one place in the deploy where a verification
  step earns its line.
- The same instruction is corrected wherever it has been copied. It is in
  `docs/CUTOVER_RUNBOOK.md` twice: lines 64-65, as the way to correct a
  `gitCommit` that reads wrong — the very check that is supposed to catch
  this — and again at line 537 as **image rollback**, which is the worst
  instance of it. Rolling back a bad deploy by retagging a known-good digest
  and restarting leaves the bad image running, while the operator believes the
  rollback is in. (`v2-70` covers the runbook's other post-cutover drift; this
  line is a correctness fix, not drift, so it belongs here.)

**Not an Unraid quirk.** Plain Docker behaves the same way, which is why the
instruction has survived review: it is wrong everywhere, uniformly, and silent
everywhere too.

---

### Also deferred, not yet an item

- **The email footer banner may read better as a header** (Rob, 2026-12-05,
  on first seeing it in a real message). `v2-55` shipped it at the bottom; the
  question is placement, not mechanism.
- **The root tenant still wears DinnerBears' tagline.** `brand_tagline` on
  tenant 1 is "Good food. Great company.", publicly visible in the landing
  page footer. This is a settings change rather than code, left for Rob to
  word.
---

### v2-76 — A self-test keeps passing after the provider that passed it is switched off

**Status:** Not started
**Found:** by Claude, 2026-12-05, while confirming with Rob that
`brevo_enabled = 0` on stage tenant 44 was deliberate — he had turned Brevo off
to test Resend overflow. Related to `v2-56`, which is what makes the stale pass
consequential, and `v2-48`, which owns the self-test.

`AdminController`'s email-config save resets the self-test, but only in the
`keyChanged` branch:

```ts
const keyChanged = body.brevoApiKey !== undefined && body.brevoApiKey !== config.brevoApiKey;
...
if (keyChanged) {
  // **A passing self-test against a replaced key is a lie** (v2-48).
  await this.selfTest.resetForKeyChange();
```

**The same reasoning applies to the toggles and nothing acts on it.** A pass
recorded against a provider that is now switched off is a lie by the identical
argument: it attests to a chain — credentials, sender verification, templates,
delivery, reply — that the next send will not use. Stage tenant 44 is the
worked example. It reads `selftest_state = passed`, `selftest_provider = brevo`,
passed 2026-12-05 00:15, with `brevo_enabled = 0` since 2026-12-03. Post-`v2-56`
its mail goes out through Resend, a path that recorded pass has never exercised.

**The rule is not "reset on any toggle change".** Turning overflow *on* does not
invalidate a Brevo pass — Brevo is still primary and still what sends. What
invalidates it is the passing provider no longer being the provider that would
be used, which `v2-56` made directly expressible:

```ts
const provider = await this.emailService.resolveImmediateProvider();
if (updated.selftestProvider && provider !== updated.selftestProvider) { ... }
```

**Definition of done.** A toggle change that re-points sending away from the
provider that earned the pass resets the state to `never_run`, in the same place
and for the same stated reason as the key-change branch. `resetForKeyChange` is
then named for only half of what it does and should say "chain changed" instead.
`EmailService` is not currently injected into the branch of `AdminController`
that would need it — check before assuming this is a five-line change.

#### Stage check

On a community with a Brevo key, passed self-test and overflow configured:
switch Brevo off and confirm the state drops to `never_run` rather than
continuing to claim a pass. Then switch overflow on with Brevo still on and
confirm the pass is **kept**, since nothing about what sends has changed.
---

### v2-77 — Resend sends get no delivery, bounce or suppression feedback

**Status:** Not started
**Wanted, confirmed by Rob 2026-12-05**: "I do want to add the web hook for
resend."

**Proven from the account, 2026-12-06**, with an admin key Rob minted for
this work: `GET /webhooks` returns `{"object":"list","has_more":false,
"data":[]}`. Not "we could not find one in the code" — the account has never
had a webhook registered, in either version's lifetime. The domain
`dinnerbears.com` has existed since 2026-06-10.

**Confirmed again, visually, the same day.** Rob's Resend dashboard shows
both stage invitations with status **Delivered**, and the page carries a
**Suppressions** tab. Resend is tracking exactly the two things this item
says we discard — delivery outcome and suppressions — and has been all
along. Our self-test stops at `sent` only because nothing here listens. The
data is already on the other side of a webhook we have never registered.
**Found:** by Claude, 2026-12-05, after asserting to Rob that "Resend reports
nothing back" and being asked to check. **The claim was wrong.** Resend has had
webhooks all along; this deployment has never registered or implemented one, so
the Resend half of the mail system is write-only.

**What is missing is ours.** Verified against Resend's own documentation on
2026-12-05:

- The send endpoint returns `{"id": "<uuid>"}`. `ResendService.send` is
  `Promise<void>` and never parses the success body, so that id is **discarded
  at the moment it arrives**. That is why `sendBranded` answers
  `messageId: null` for a Resend send — a choice, not a constraint.
- Resend emits `email.delivered`, `email.bounced`, `email.complained`,
  `email.failed`, `email.delivery_delayed`, `email.suppressed`, `email.sent`,
  `email.opened`, `email.clicked` — a superset of what this codebase already
  consumes from Brevo.
- Requests are Svix-signed, verified against the **raw** body (re-stringifying
  the parsed JSON breaks the signature) using headers `svix-id`,
  `svix-timestamp`, `svix-signature`. The signing secret is per endpoint and is
  returned by Resend's create/retrieve/list webhook API calls.

**The consequence is worse than the self-test leg.**
`email-webhook.controller.ts` holds the only webhook route, `@Post('brevo')`,
and it is the sole writer of delivery events and the suppression list. So a
community sending on Resend overflow accrues **no bounce handling and no
suppressions at all**: dead addresses are mailed again indefinitely, and
nothing records a complaint. For stage tenant 44, which Rob deliberately
switched to Resend, that is its current state.

Pre-existing — the dispatcher has always been able to send via Resend — and
`v2-56` widens the exposure by letting the immediate path reach Resend too.

**There is nothing to port: v1 never built it either.** `../DinnerBears`
has the same single `@Post('brevo')` route and the same
`ResendService.send(): Promise<void>` discarding the response. Resend went in
as a send-only overflow at the Gmail swap and the feedback half was never
written, in either version. This is greenfield work, not a transcription.

**The belief was load-bearing, which is why it survived.** Two `///` comments
in `schema.prisma` stated it as a property of the providers — "Only Brevo
reports deliverability" and "Resend reports nothing" — and the second was the
stated justification for `delivered` being an optional waypoint rather than a
required step in the self-test chain. Both corrected 2026-12-05. **The design
decision itself stands and should survive this item**: the reply is the only
leg that proves all five, so requiring `delivered` would tie the test to
whichever providers happen to be integrated. It was right for a reason nobody
had written down, and defended with one that was false.

**A small thing noticed alongside:** Resend's API reference says a
`User-Agent` header is required and a request without one gets a `403`.
`ResendService.send` sets only `Authorization` and `Content-Type`, and sends
work because Node's `fetch` supplies `User-Agent: node` of its own accord
(checked 2026-12-05). We meet a documented requirement by runtime default
rather than by intent. Not a defect and not urgent — but a generic client
name set explicitly would cost one line and stop a runtime change from
turning every send into a 403. It must stay generic: a User-Agent naming
the deployment or its operator would leak it to a third party.

**Registration has an API, so this can mirror `BrevoWebhookService.register`
rather than being a dashboard step.** `POST https://api.resend.com/webhooks`
takes `endpoint` and `events` and answers `{ object, id, signing_secret }`,
the secret prefixed `whsec_`. List, Retrieve, Update, Delete, Rotate Signing
Secret, List/Retrieve/Replay Event and List Attempts are all documented
under `api-reference/webhooks/` — including the rotation this codebase
already does for Brevo.

**Definition of done.** `ResendService.send` returns the response `id` and
`sendBranded` stores it; a `@Post('resend')` route verifies the Svix headers
against a per-endpoint signing secret and maps the delivery, bounce, complaint
and suppression events onto the same tables the Brevo route writes. The secret
is a credential, so it belongs in the encrypted-column list and must never be
returned by the admin view — `email-config.view.ts` is a deny-list and a new
secret column has to be decided about explicitly. The self-test's delivered leg
then works on Resend as a by-product.

**Verify the id mapping before relying on it.** The docs show the send response
as `id` and the webhook payload as `data.email_id`, both UUID-shaped, but they
never state the two are the same value — and `data.message_id` is a different
thing entirely, an RFC Message-ID like `<111-222@email.example.com>`. Matching
`selftestMessageId` against the wrong one of those fails silently, which is the
same class of bug as `v2-57`. Confirm empirically on stage first.

#### Stage check

On tenant 44, send to a known-bad address and confirm a suppression row appears,
as it would for Brevo. Then run the setup check and confirm it reaches
`delivered` rather than jumping `sent` → `passed`.
---

### v2-78 — Nothing checks Resend's account allowance, and the daily limit matches no plan

**Status:** Not started
**Found:** by Rob, 2026-12-05 — "I think resend has a larger daily limit"
— and checked against Resend's own pricing and rate-limit pages the same day.
He is right about a paid plan and the opposite of right about the free one,
which is what makes the stored default wrong either way.

**Settled by the account itself, 2026-12-06.** `resend.com/settings/usage`
reads, for Transactional on **Free**: *Monthly limit* **2 / 3,000** and
*Daily limit* **0 / 100**. So the ceilings this item needs are 100 a day and
3,000 a month, confirmed by the account rather than inferred from pricing
copy — and the two sends in the monthly figure are the tests Rob described.
The same page shows **Domains 1 / 3** and a **rate limit of 10 req/s**,
which matches the `ratelimit-limit: 10` header seen on every response and
confirms that header is requests per second, not volume.

**The page is not an API.** It displays remaining, which is exactly what
this item wanted and could not get programmatically — there is still no
public account, usage or quota endpoint, so whatever backs that page is not
in the published reference. The gate stays built on the send response
headers; the page is where a human checks the plan, and where the
configured ceiling should be reconciled against reality when it drifts.

**Nothing on prod can send through Resend today, which is why none of this
has bitten yet.** `RESEND_API_KEY` is unset and all eight prod tenants have
`resend_api_key` NULL. The reason is cutover provenance, not a defect: the
import withholds both credentials unless `--with-email-credentials` is
given, and it ran without it, so DinnerBears arrived with its From address,
sender name and 500 limit — none of them credentials — and neither key.
`brevo_api_key_set_at` on tenant 11 is 2026-12-05 15:46, which only the
admin screen writes: Brevo was restored by hand after the cutover and Resend
never was. **v1's key is still in the retired `dinnerbears` database**,
`email_provider_config.resend_api_key`, 36 characters, `re_` prefix, and in
**plaintext** — v1 predates `v2-7`'s column encryption. Worth rotating on
restore rather than copying forward.

**Restoring it is what arms everything above.** The 500/day on tenant 11 is
five times the Free plan's 100, and the moment a key exists the unbraked
overflow path becomes reachable on prod. The limit should come down before
the key goes in, not after. The key must be written through the admin screen
or the admin API, never by SQL: `resend_api_key` is in
`encrypted-columns.ts`, so a raw write would store plaintext in a column the
extension will try to decrypt.

**The headline is not the default, it is that the Resend branch has no account
gate at all.** `EmailDispatcherService.sendOne` reads, with the comment intact
above it:

```ts
// Two independent budgets, and both have to allow the send.
// ... Two communities each under their own limit of 300 will spend 350 of one
// 300/day account between them and be cut off having never exceeded what
// either believed was its budget. Only the account number can see that coming.
const accountHasRoom = room.remaining === null || room.remaining > 0;
const useBrevo = ... && providerConfig.brevoSentToday < providerConfig.brevoDailyLimit && accountHasRoom;
const useResend = !useBrevo && ... && providerConfig.resendSentToday < providerConfig.resendDailyLimit;
```

`useBrevo` ends in `accountHasRoom`. `useResend` does not, and no Resend
equivalent of `room.remaining` is ever fetched. **The admin screen already
shows the hole**: the Brevo block renders "This community sent 3 / 300" and
"Account has left 293", and the Resend block renders only "Sent today
0 / 500" — there is no account line because there is no account figure to
put in it. So the paragraph describing the
failure sits directly above the branch that has it — Brevo was fixed and the
overflow provider was not. It is the fallback path, so it is unbraked at
exactly the point it is the only path left.

**Measured on 2026-12-05**, summing the stored per-community limits:

| | rows | Σ resend/day | Σ brevo/day |
| --- | --- | --- | --- |
| prod | 8 | **7,500** | 2,400 |
| stage | 7 | 6,000 | 2,100 |

Prod has provisioned 7,500 Resend sends per day against an account allowance of
**3,000 per month** — two and a half months of budget, available daily.
Seven of the eight rows hold the 1000 default and tenant 11, DinnerBears,
holds 500. **Nobody chose that 500** (Rob, 2026-12-05: "I did not see the
limit"). It is Gmail's old daily cap, surviving as data — and still Google's
published figure, checked 2026-12-05: Gmail Help's "Limits for sending &
getting mail" gives "more than 500 emails sent in a day" for a free account,
with no separate SMTP figure. v1's migration
`1749000019000-ReplaceGmailWithResend` renamed `gmail_daily_limit` to
`resend_daily_limit` and set the column default to 1000 — its `down` shows
the previous default was 500 — and `CHANGE COLUMN` rewrites the default for
future rows without touching existing data. So the single existing row kept
the Gmail figure, and v2's import copied it to tenant 11 and to stage tenant
44. **The same migration left the `gmail` enum value behind**, which is
`v2-57`: one swap, two fossils, both still describing a provider that was
removed. So fixing
`EMAIL_PROVIDER_DEFAULTS` alone changes nothing for any community that exists;
existing rows need a decision too. The Brevo column over-commits the same way
(2,400/day against roughly 300), but there `accountHasRoom` catches it at send
time, which is the difference.

**What Resend actually publishes** (resend.com/pricing and
`docs/api-reference/rate-limit`, read 2026-12-05):

| plan | monthly | daily |
| --- | --- | --- |
| Free | 3,000 | **100**, resetting at **midnight UTC** |
| Pro, $20/mo | 50,000 | none |

`EMAIL_PROVIDER_DEFAULTS.resendDailyLimit` is **1000**, which is neither.

**On the free plan it is 10x too permissive, in the worst place.** The
dispatcher's gate is `resendSentToday < resendDailyLimit`, so 900 sends that
Resend will refuse are counted as available. Overflow is by definition what
runs when Brevo is exhausted — so the ceiling is imaginary at exactly the
moment it is the only ceiling left. On Pro it is the reverse and merely
wasteful: 50,000/month is about 1,600/day, and the guard stops at 1000.

**Resend's real constraint has nowhere to live.** The schema has
`resendDailyLimit` and no monthly field, because Brevo's allowance is daily and
the model was built around it. Resend's is monthly on every plan and daily only
on Free. A community can sit under 100/day and still exhaust 3,000/month, and
**several communities on one account will do it much sooner** — the
account-versus-community distinction CLAUDE.md already names for allowances and
template ids, in the dimension nothing currently measures.

**And the reset window is the other provider's.** `quota-day.ts` exists
precisely to stop our day and the provider's day diverging — its comment
records the stage incident where four invites either side of UTC midnight read
`1 / 300` while Brevo had counted all four. But `EMAIL_QUOTA_TIMEZONE` is one
deployment-wide zone applied to **both** providers, and Resend's free daily
quota is fixed to UTC: "a UTC calendar day (00:00–24:00 UTC) … not a rolling
24-hour window".

So the file's own advice, followed, breaks the provider it was not written for.
Set the zone to `America/New_York` so Brevo's counter lines up — which is the
documented reason the setting exists — and Resend's counter is then five hours
out, reintroducing the exact bug for the second provider.

**This is live on prod, not latent.** Corrected 2026-12-05 from a screenshot
Rob sent: the Email Admin screen reads "The sending day rolls over at midnight
America/New_York", so `EMAIL_QUOTA_TIMEZONE` is set on the host even though it
is blank in `.env.example` and the repo `.env`. Resend's free quota resets at
midnight UTC, which is 7pm or 8pm in New York, so the two windows are five
hours apart right now.

**And the screen states the false version to the admin.** The copy is
unconditional — "and **both** counts start again then" — while only Brevo's
does. Whoever reads it is being told the overflow counter rolls over at a time
it does not.

**Definition of done.** The Resend branch consults an account-level allowance
the way the Brevo branch does; the daily limit defaults to 100, matching the
Free plan, with a decision recorded about the existing rows that hold 1000;
Resend's quota day is computed in UTC regardless of `EMAIL_QUOTA_TIMEZONE`
(the zone describes the Brevo account, and the comment should say so rather
than implying it is provider-neutral); and the monthly allowance is
representable — or, if deferred, the admin screen stops implying the daily
number is the whole budget.

**Answered 2026-12-05, from `resend.com/docs/llms.txt` and the pages it
indexes. Resend has no account endpoint**, so `room.remaining` cannot be
mirrored. There is no `/account`, `/usage`, `/quota`, `/limits` or `/me`;
`GET /emails/metrics` is analytics (sent, delivered, bounced, opened,
clicked), carries no allowance or plan, and is cached up to 15 minutes.

**It reports the quota in response headers instead, and they say used, not
remaining:**

- `x-resend-daily-quota` — the used daily count. **Free plans only.**
- `x-resend-monthly-quota` — the used monthly count.
- Separately, `ratelimit-limit` / `ratelimit-remaining` / `ratelimit-reset`
  / `retry-after` are about **requests per second** (10/sec per team), not
  volume. Do not read one for the other.

The docs do not say which responses carry the quota headers, so confirm they
appear on an ordinary send before building on them.

**So the gate is built from the send response, which is the same change
`v2-77` needs.** `ResendService.send` discards the response whole; it holds
the `id` that `v2-77` wants and these headers. Capture both and the
Brevo-shaped `accountHasRoom` test becomes expressible without a second API
call. Summing `resendSentToday` across tenants is then unnecessary and would
be worse: it counts only what this deployment sent, while the header counts
the account.

**The counter is per account, and the account is not the deployment** (Rob,
2026-12-05: "I don't want it to be global limit because there might be
multiple accounts"). An earlier draft of this item said to persist it
deployment-wide, which is wrong for the same reason per-tenant is wrong.
Neither is the unit the quota belongs to:

- **Per tenant** undercounts. Two communities on one key each see only their
  own share of an allowance they are spending together — the failure the
  dispatcher's own comment describes.
- **Deployment-wide** overcounts once any community brings its own key. A
  community on its own Resend account would be braked by sends made from an
  account it has no part in, and would stop sending while its own allowance
  sat unused.

**So key the counter on the account, identified by the API key that was
used.** Tenants sharing a key share one row and see the true shared figure;
a tenant with its own key gets its own. This also needs no extra call: the
header came back on a response to that key, so the value and its owner
arrive together.

**Identify the account by a fingerprint, never by the key.** `resend_api_key`
is in `encrypted-columns.ts` under a randomised cipher, so it cannot be
filtered, grouped or joined on — the constraint CLAUDE.md states, and the one
that makes a key column useless as a grouping key. Note this is unrelated to
the encryption key id already carried in each envelope, which names the key
that encrypts, not the account that sends.

**Can the digest be consistent without weakening the token?** (Rob,
2026-12-05.) Yes, and the house already has the pattern. `keyIdFor` in
`secret-key-ring.ts` does the same job for encryption keys:

```ts
createHash('sha256')
  .update('communityevents:secret-key-id:')
  .update(bytes)
  .digest('hex')
  .slice(0, 8);
```

Domain-separated, deterministic, truncated. Two shapes are available, and
they differ in one assumption:

- **A bare SHA-256**, exactly as above with its own prefix. Consistent
  forever, no key material involved, nothing to rotate. Its safety rests on
  the token being high-entropy: a digest of a *guessable* secret is a lookup
  table, which is why `password_hash` is bcrypt and is called out in
  `encrypted-columns.ts` as not belonging there. Resend's keys are long
  random strings, so this holds today — but it is an assumption about a
  third party's key format, renewed every time a provider is added.
- **An HMAC-SHA-256 peppered with the key ring's primary**, which does not
  rest on that assumption at all. Somebody holding the database cannot
  confirm a guessed key without also holding the encryption key, which by
  design is not in the database. Same determinism, same truncation.

**Prefer the HMAC**, because the thing it protects against is the case we
cannot audit: a future provider whose keys are short, structured or derived
from something guessable. The cost is that the pepper rotates.

**And rotation is already handled, twice over.** `npm run secrets:rewrap`
exists to rewrite every encrypted column under a new primary, and it
decrypts each value on the way past — so recomputing a fingerprint there is
free and keeps the pair in step. More importantly the transient does not
matter: because the counter stores **Resend's own account-wide used figure**
rather than a tally of our sends, a fingerprint that changes mid-rotation
creates a second row that re-learns the true number from the very next
response header. It cannot under-count. A sum-of-our-sends counter would
have restarted at zero and over-permitted — another reason to mirror the
provider's number rather than keep our own.

**Compute it in the extension, not in a service.** The same rule as the
cipher: writing `resendApiKey` should write its fingerprint, so the two can
never drift and no caller has to remember. `encrypted-columns.ts` is the
natural place to declare the pairing, since it already owns the column.
Watch for `encrypted-columns.spec.ts`, which walks the schema for
secret-looking column names and fails unless each is registered or waived
with a reason — a `resend_api_key_fingerprint` column will trip it, and the
waiver is the right answer rather than registration, since a fingerprint
must stay filterable.

**The account is shared across deployments, not just tenants** (Rob,
2026-12-05: "I will most likely use that same token for stage and we are
back to the 2 database problem"). He added the v1 key to prod tenant 11 the
same day, and stage tenant 44 already holds one. Stage and prod are separate
databases by design, so no row in either can see the other's sends.

**Measured 2026-12-05.** prod 11: key set, overflow on, limit 500, Brevo
**on**. stage 44: key set, overflow on, limit 500, Brevo **off** — so every
stage email falls through to Resend, spending the allowance prod's password
resets and verifications depend on.

**Updated 2026-12-06.** Rob added a second key, `communityeventsproject`,
to the root tenant of **both** deployments. Stored correctly — the column
reads as a 104-character envelope rather than a `re_` prefix, so it went
through the admin path and not SQL. `resend_from_email` is
`admin@communityeventsproject.com` on both, which is the Forge domain.
**Overflow is off on both**, so the key is inert until the toggle moves —
which is `v2-65` working as intended, and worth saying out loud because a
stored credential that does nothing looks like a bug from the screen.

**The limits are now four rows and all four are wrong.** prod 1 is 1000,
stage 1 is 500, prod 11 is 500, stage 44 is 500 — **2,500 a day configured
against an account ceiling of 100**, shared across both deployments. None
of them can be right, and the sum being twenty-five times the real ceiling
is the clearest statement of why the per-community limit cannot be the gate
on its own.

**The counter design survives this; the fingerprint does not reach across.**

- **Survives, and this is why the header mattered.** `x-resend-daily-quota`
  reports the **account's** used count, not ours. The response stage
  receives already includes prod's sends and vice versa, so each database
  caches the same account-wide truth and neither needs to see the other.
  The decision to mirror the provider's number rather than sum our own is
  exactly what makes two databases safe; a local tally could not have been
  made correct here at all.
- **Does not reach across.** The fingerprint is an HMAC peppered with the
  deployment's own encryption key, and stage and prod hold different keys,
  so one token fingerprints differently in each database. That is harmless
  — each only ever groups within itself — but it must be written down, or
  somebody later compares the two and concludes they are different
  accounts. **Fingerprints are deployment-local by construction and are not
  comparable between deployments.**

**The residual risk is staleness, and it fails cleanly.** Each deployment's
cached figure is only as fresh as its own last send. If prod burns 95 of
100 while stage is idle, stage still believes there is room and attempts a
send — and gets `429 daily_quota_exceeded`, which this item already
requires the dispatcher to tell apart from a rate limit. Worst case is one
wasted attempt per deployment per window, refused rather than lost.

**But the sharing is itself the problem, and no counter fixes it.** With
stage's Brevo off, a morning of stage testing can consume the whole 100/day
and leave prod unable to send a password reset until UTC midnight. An
accurate counter would only explain why. The real options are a separate
Resend account for stage, or a stage limit small enough that stage cannot
starve prod — and the second works today, before any of this is built:
setting stage 44's `resend_daily_limit` to something like 10 caps stage at
a tenth of the shared allowance using the per-community limit that already
exists. **Both deployments currently carry 500 against a 100/day account**,
which is the v1 Gmail cap and is wrong in both.

**The arithmetic is the plan's ceiling minus the header's used count**
(Rob, 2026-12-05: "if we KNOW the plan and can add the limit, then we should
be able to calculate what is left on either side before sending"). Correct,
and "either side" is the point — the used count is account-wide, so prod and
stage each subtract from the same number and reach the same answer without
talking to each other. Two ceilings are needed, not one: Free is 100 a day
**and** 3,000 a month, and the paid plans have no daily cap at all, so the
stored plan must be able to say "no daily limit" rather than a large number.

**The ceiling is configuration, and configuration drifts.** An upgrade to a
paid plan that nobody mirrors here would throttle sending at 100 while
50,000 sat unused. The header catches it for free: if the used count ever
exceeds the ceiling we believe in, the ceiling is wrong, and that should be
logged loudly rather than clamped silently. It is the one check that cannot
be fooled by a stale setting, because it comes from the account itself.

**What it cannot do is see sends made since our last response.** The figure
is only as fresh as this deployment's last send, which is the staleness
noted above — a bounded, cleanly-failing error, not a reason to prefer a
local tally.

**Measured from the account, 2026-12-06.** `GET /api-keys` returns three:
`dinnerbears production` (created 2026-06-10, last used 2026-12-06 00:37
UTC), `Onboarding` (created 2026-06-10, **last used the same day and never
since**), and `claude` (minted for this work). So the single
`dinnerbears production` key is what both deployments hold — the shared
token in the flesh.

**Two things follow.** `Onboarding` is a credential nobody has used in six
months and is worth revoking on general principle; nothing here needs it,
and the key list does not expose permissions, so it cannot be assumed
harmless. And **minting a separate key for stage is now a clean move**: it
gives the dashboard per-key attribution and lets stage be revoked without
touching prod, and the counter design tolerates it, because over-splitting
the fingerprint is harmless where under-merging would not be.

**The fingerprint groups by key, and a key is not an account.** Resend's
dashboard filters by "All API keys", so several keys on one account is the
normal shape — and giving stage its own key is a good idea on its own, for
revocation and attribution. But two keys on one account would fingerprint
differently and take separate counter rows while sharing one allowance,
which is the undercount this item exists to stop.

**It does not actually break, for the same reason the two databases do
not.** Each row caches the **account-wide** figure the header reports, not a
tally of what that key sent. Two rows then hold the same number rather than
two halves of it. So the fingerprint may over-split freely, and the only
thing it must never do is merge two genuinely different accounts into one
row. That is a much weaker requirement than "identify the account", and it
is worth saying plainly: the fingerprint does not have to be right, only
conservative.

**And the measured volume is tiny.** The dashboard shows **two sends in
fifteen days**, both stage invitations, both delivered. The shared-allowance
risk above is real but not currently biting, and the earlier framing of it
here overstated the urgency. It becomes real the day prod falls through to
Resend in volume — a Brevo key failing or its 300/day running out — which
is an argument for the stage cap as cheap insurance rather than as a fix for
something happening now.

**It is not Resend-specific.** Several communities already share one Brevo
key — that is how "Account has left 293" counts sends this deployment did
not make — so the Brevo allowance lookup wants the same grouping.

**Keep it server-side.** It is not a credential and a dump of it is not a
dump of the keys, but it does reveal which communities share an account, and
nothing in any response needs it.

**And handle the refusal, because Resend will not.** A quota refusal is
`429` with `daily_quota_exceeded` or `monthly_quota_exceeded`, distinct from
`429 rate_limit_exceeded`, and the knowledge base is explicit that **Resend
does not queue or retry the refused email**. The dispatcher must tell the
three apart: a rate limit is worth retrying shortly, a quota is not worth
retrying until the window turns.

**The Free figures are confirmed** by a dedicated page,
`knowledge-base/account-quotas-and-limits`: 100 a day on a UTC calendar day
resetting at midnight UTC, 3,000 a month, **and both sent and received
emails count toward them**. Paid Pro, Scale and Enterprise have no daily
limit, only the monthly one. Overage is off by default.

**Brevo's 300 is confirmed, by Brevo.** The pricing page served only a title
to a plain fetch and the help centre answered 403, so this was logged as
unverified on 2026-12-05 and then settled the same day by Rob's screenshot:
the Email Admin card read "This community sent 3 / 300" and "Account has
left 293", and that second figure is `providerRemaining`, fetched from
Brevo's own account endpoint. Three sends from DinnerBears and four from the
other communities on the same key account for the seven. So
`brevoDailyLimit: 300` matches what the provider itself reports, and the
Brevo half of this item needs no further checking.

#### Stage check

Set `resendDailyLimit` to 3 on a community, send four messages through overflow,
and confirm the fourth is held rather than refused by Resend. Then, with
`EMAIL_QUOTA_TIMEZONE` set to a non-UTC zone, confirm the Resend counter still
rolls over at UTC midnight while Brevo's follows the configured zone.
---

### v2-79 — Email Admin's panel headers overlap at phone width

**Status:** Done — fixed on `v2-56-email-provider-controls`, confirmed by Rob
on stage 2026-12-06 (`ce7edc3`). Picked up mid-testing because it was the same
class of defect as two others found the same day, not because it was planned.

**The cause was a fixed height, not a margin.** Material gives an expansion
header 48px collapsed and 64px expanded and lays title and description out in a
row with `overflow: hidden` on the content. Measured against Material's own
rules at a 347px panel, "Brevo Template IDs" plus "Numeric IDs from your Brevo
template library" needs 51px — so the text was clipped inside its own box,
which is what read as one panel sitting on the next.

The height is set through Material's custom properties
(`--mat-expansion-header-collapsed-state-height` and its expanded twin) rather
than overridden, so there is no specificity fight and no drift if Material
changes a default. Title now sits above description: side by side each got
about half of 300px and both wrapped.

**Found:** by Rob, 2026-12-05, in a screenshot of prod Email Admin on his phone
while asking about the Resend limit. Cosmetic, and on a screen only admins see.

The three credential panels collide: "Resend Credentials / API key and sender
address for overflow" sits on top of the panel below it, whose title shows as a
clipped "Brevo" above an orphaned "Template IDs".

```html
<mat-expansion-panel-header>
  <mat-panel-title>Brevo Template IDs</mat-panel-title>
  <mat-panel-description>Numeric IDs from your Brevo template library</mat-panel-description>
</mat-expansion-panel-header>
```

Nothing styles the header, so it keeps Angular Material's fixed collapsed
height of 48px. At 390px both the title and the description wrap to two lines,
the content outgrows the box, and the overflow is drawn over the next panel
rather than pushing it down. Desktop is fine, which is why it has not been seen
— the strings fit on one line there.

**Definition of done.** The header grows with its content — `height: auto` with
`min-height` keeping the 48px floor, and padding restored, since Material's
header relies on the fixed height for its vertical centring. Check the
**expanded** state too, which has its own 64px height, and check the other
`mat-expansion-panel` headers in the admin area for the same thing rather than
fixing this one screen.

**Verify in a browser at 390px**, per [[check-ui-in-a-browser-before-pushing]].
This was found in a photograph of a phone and the cause is inferred from the
markup; it has not been reproduced locally.

#### Stage check

Open Email Admin at phone width and confirm all three panel headers are legible
and separate, collapsed and expanded.

---

### v2-80 — Changing to Maybe inside the RSVP window cannot be undone

**Status:** Done (on `v2-56-email-provider-controls`, 2026-12-05)
**Found:** by Rob, earlier, and asked again on 2026-12-05: "someone able to
mark maybe within 2.5 hours of the event but you can't change back to going."
**Checked the same day: not fixed.** Both layers still behave as described,
and nothing was logged about it before this entry.

**The rule is one-way by construction.** `events.service.ts` blocks the
upgrade and leaves the downgrade open:

```ts
// Block upgrading to GOING after cutoff — applies to new RSVPs and existing
// non-Going RSVPs
if (status === RsvpStatus.GOING &&
    existing?.status !== RsvpStatus.GOING &&
    isPastCutoff && !isPrivileged) {
  throw new ForbiddenException('RSVP is closed — the deadline has passed');
}
```

So a member who is Going inside the window may move to Maybe or Not Going
freely, and the moment they do, the condition that let them back in is false.
There is no record that they were ever Going, so nothing can distinguish an
accidental tap from somebody who genuinely was never coming.

**The frontend mirrors it exactly, which is what makes it a trap rather than
a refusal.** `event-detail.component.ts` disables only the Going toggle:

```html
<mat-button-toggle value="going" [disabled]="
    !isAdminOrMod() && isPastCutoff() && myRsvp()!.status !== 'going'" >
<mat-button-toggle value="maybe">
<mat-button-toggle value="not_going">
```

Maybe and Not Going stay enabled after the cutoff with no warning, and the
toggle is bound to `myRsvp()!.status`, so Going greys out in the same frame
the change lands. A member sees three live buttons, presses one, and watches
the one they came from go dead. Nothing told them beforehand, and the only
way back is an organiser using `addToGoing`, which exists precisely to skip
this gate.

**Why it is not simply a missing `else`.** The asymmetry is deliberate for
guest counts directly below — "already-Going users can decrease but not add"
— and the cutoff exists so an organiser can hold a headcount to a
restaurant. Letting any Maybe become Going after close would hand back the
guarantee the cutoff is there to give. The defect is that an *accidental or
reconsidered* change is irreversible, not that the gate exists.

**Rob chose a third shape, and a simpler one** (2026-12-05): "do not allow
any changes except admin/moderator." The cutoff becomes a hard close rather
than a one-way door. A member cannot move the headcount in either direction
once the deadline passes, which is a stronger guarantee for the organiser
holding a reservation than the old rule gave — and it ends the trapdoor by
removing the move that opened it, with no need to record a prior state.

**What changed.**

- `upsertRsvp` has one gate where it had two: past the cutoff, an
  unprivileged caller is refused whatever they are changing. The old pair
  blocked only the moves that *raised* the headcount.
- `removeRsvp` has the same gate, and had none at all before. This was the
  worse half: the frontend's Not Going is a `DELETE`, not a status change, so
  a confirmed attendee could delete themselves out of a held reservation
  minutes before the dinner. `removeRsvp` now takes the caller's role, and
  takes it as a required argument so a future caller cannot omit it and
  silently reopen the hole.
- The event-detail toggle group is disabled as a whole rather than one
  button, with a `rsvpLocked()` computed naming the rule once.
- `guestsCtrl` and `bringingCtrl` are disabled through the control rather
  than a template binding, since a `[disabled]` binding fights the reactive
  form directive. It is an effect, so a member with the page open when the
  deadline passes watches the controls lock rather than learning from a 403.
- The guest panel's edit and remove-guest buttons lock too — saving a guest
  name goes through `upsertRsvp`, and removing a link drops the headcount.
  Copying an existing link is a read and stays available.
- A banner inside the has-RSVP branch says the deadline has passed and to ask
  an organiser. The no-RSVP branch already had one.

**One consequence worth naming:** on a residence event, "what are you
bringing" also locks at the cutoff. It moves no headcount, so it could be
carved out, but the instruction was no changes and a carve-out is easier to
add later than to take back.

**Account deletion is the one exception, and it already was** (Rob asked,
2026-12-05: "that should be the only delete/change in that time frame").
`softDeleteSelf` cancels RSVPs on upcoming events itself, in raw SQL:

```sql
DELETE FROM event_rsvps WHERE user_id = ? AND tenant_id = ?
  AND event_id IN (SELECT id FROM events WHERE event_date >= CURDATE() AND tenant_id = ?)
```

It never calls `removeRsvp`, so the new gate cannot see it and nothing had
to be carved out. Deleting your account is now literally the only way a
member leaves tonight's list after the deadline -- and it is self-limiting,
since the price is the account itself. Note the rule there is whole-day
(`CURDATE()`, on the database clock), deliberately coarser than the
2.5-hour cutoff. Admins cannot self-delete at all (`hasAdminRights` refuses)
and there is no admin-initiated delete route, so this cannot be turned on
somebody else.

**But nobody tells the organiser**, and that is worth its own look. The
member gets an email and an audit row is written; the reservation goes from
eight to seven with no signal to anyone holding it. That is the exact
outcome the cutoff exists to prevent, so if the loophole is closed anywhere
it is here -- a notification to admins and moderators when a deletion drops
somebody from an event already inside its cutoff window -- rather than by
refusing the deletion. Not logged as its own item yet.

**Not touched.** Guest *links* already expire at this same instant
(`invites.service.ts` shares `computeRsvpCutoffAt` precisely so the two
agree), and the Facebook sync writes RSVP rows directly rather than through
`upsertRsvp`, so neither is affected. `addToGoing` and the attendance dialog
still skip the gate, which is the organiser's route back in.

**Verified.** `rsvp.e2e-spec.ts` covers both directions, the delete, and a
moderator's exemption; four tests there used to pin the old asymmetry and now
pin the new rule. Checked in a browser at 390px as an ordinary member against
a local event past its cutoff: all three toggles disabled with Going still
showing as the chosen state, the guest select disabled, and the banner
legible — per [[check-ui-in-a-browser-before-pushing]].

#### Stage check

As an ordinary member with a Going RSVP, inside 2.5 hours of an event, switch
to Maybe and try to switch back. Then repeat as a moderator and confirm the
window does not apply.

---

### v2-81 — Account deletion leaves tonight's RSVP in place

**Status:** Not started
**Found:** by Claude, 2026-12-05, verifying `v2-80` — Rob deleted a test
member's account on a local instance and asked to check the count. The
account was anonymised correctly and **the RSVP survived**, so the member
stayed in the headcount for an event two hours away, listed as "Deleted
Member".

**It is a timezone bug in a predicate that was written to avoid one.**
`softDeleteSelf` cancels upcoming RSVPs in raw SQL, with a comment saying
why it is raw:

```
// Cancel RSVPs on upcoming events. Kept as raw SQL: CURDATE() is
// evaluated by the database, and expressing this as a nested relation
// filter would need the cutoff computed in Node, which reintroduces the
// server-vs-database clock difference the original avoided.
```

```sql
DELETE FROM event_rsvps WHERE user_id = ? AND tenant_id = ?
  AND event_id IN (SELECT id FROM events WHERE event_date >= CURDATE() AND tenant_id = ?)
```

`events.event_date` is an Eastern wall-clock date. `CURDATE()` is whatever
day it is on the **database server**. The two agree only while the database
runs in the same zone the events are written in, and the comment's reasoning
is backwards: it trades a clock *skew* of seconds for a timezone difference
a whole day wide.

**Measured, 2026-12-05 22:50 EST.** The local dev MySQL runs UTC, so
`CURDATE()` was already `2026-12-06` while the event was that evening at
22:50 on `2026-12-05`. `'2026-12-05' >= CURDATE()` is false, the subquery
matched nothing, and the RSVP was left behind.

**Prod and stage are not broken today, and that is a coincidence.** The
Unraid MySQL answers `CURDATE()` as `2026-12-05` — it runs on local time,
so Eastern events line up. Nothing records that this is load-bearing, and
[[unraid-rebuild-container-gotchas]] is the reason to care: a rebuild from
the console sets `TZ` empty, which is how a container ends up on UTC. The
day that happens, every evening deletion silently stops cancelling, and
nothing fails loudly.

**The window is every evening event.** UTC midnight is 7pm EST, so from 7pm
onward the database already calls it tomorrow — which covers essentially
every dinner this platform exists to run.

**And the line below it has the same predicate**, revoking event invites the
departing member created, so those are not revoked either.

**The codebase does this correctly everywhere else.** `upsertRsvp` computes
`todayEastern` with `Intl.DateTimeFormat` in Node before comparing, and
`rsvp-cutoff.util.ts` converts Eastern wall clock to UTC explicitly. This
one site trusts the database clock instead.

**Definition of done.** The cancellation selects the same events the rest of
the application calls upcoming, independent of the database server's zone.
Note the wider question this sits inside: `rsvp-cutoff.util.ts` hardcodes
Eastern for every tenant, which is wrong for a platform meant to host
communities anywhere — a fix here should not quietly make that assumption
harder to remove later.

#### Stage check

With the database on a zone ahead of the community's, delete a member's
account while they hold a Going RSVP for an event later that evening, and
confirm the RSVP is cancelled and their event invites revoked.

---

### v2-82 — Resend's "legacy infrastructure" notice, and what Forge would cost

**Status:** Not started
**Found:** by Rob, 2026-12-05, in his Resend dashboard, and raised as
follow-up work alongside `v2-77`: "maybe look at what it takes to upgrade to
their new API."

The dashboard carries a banner: **"1 domain still sends through our legacy
infrastructure. Resend Forge is faster, with better deliverability."** with
an Activate action.

**The first question is answered, and it is the uncomfortable answer.**
`GET /domains` on 2026-12-06 returns exactly one: `dinnerbears.com`,
verified, `us-east-1`, sending enabled, receiving disabled, both tracking
flags off. So the "1 domain" on legacy infrastructure is the only domain
there is, and it is the one prod's overflow sends from. There is no second
domain to try this on.

**Which makes the stage check below a prerequisite rather than a step.**
Stage and prod share this account *and* this domain, so "test it on stage
first" is not available until a stage-only domain exists. Adding a
subdomain for stage is the cheap way to buy that, and it is worth doing
before Activate is clicked rather than after.

**Answered from Resend's own documentation, 2026-12-06** (`docs/forge.md`,
the `enable-forge` and `verify-domain` API references, and the 2026-12-03
changelog; the dashboard's own `domains/forge` page 404s).

**It is irreversible, and that is the headline.** The FAQ "Can I turn Forge
off or move back to the previous engine?" answers: *"There's no option to
switch a domain back, and you won't need one."* Domains that move to Forge
stay on it, and removing the DNS record does not move one back. The one
mitigation offered is automatic: if Forge cannot complete a delivery, the
mail *"automatically goes out through the engine Resend has used for
years."*

**What it is.** *"Resend's next-generation email infrastructure"*, fully
managed, on Resend's own IPs and their own sending and receiving engine.
Free on every plan. Runs only in `us-east-1`, which is where
`dinnerbears.com` already is.

**What it needs from DNS: one CNAME, and that is all for sending.** A
Return-Path label such as `forge.dinnerbears.com` pointing at
`send.forge.rmta.net`. Two constraints matter here: it must be **DNS only,
not proxied** in Cloudflare or it will not verify, and *"a CNAME can't
coexist with other records at the same name"* — `forge.dinnerbears.com` is
free today, so no collision.

**Existing records stay.** *"Your existing DNS records stay untouched.
Don't remove them."* The domain keeps sending through its current records
while the Forge record verifies, so the change is additive.

**The MX step does not apply to us, and must not be applied anyway.** The
MX record is a *receiving* concern, and `dinnerbears.com` has
`receiving: disabled`. The instruction says to replace the MX pointing at
Resend (`inbound-smtp.<region>.amazonaws.com`) — **we have no such
record**. What the apex does have is Cloudflare Email Routing
(`route1/2/3.mx.cloudflare.net`), which is what carries inbound calendar
replies to the Worker — the reply leg of `v2-48`'s self-test and of
calendar RSVPs. Resend's existing MX sits on `send.dinnerbears.com`, not
the apex. **Applying that step literally to the apex would silently kill
inbound mail**, and the docs do not state what a receiving-disabled domain
is offered, so the response has to be read rather than assumed.

**Tracking would have blocked it, and does not.** Open and click tracking
are unsupported on Forge; a domain with either on stays "Ready" and keeps
using the old infrastructure. Both are `false` on `dinnerbears.com`.

**One possible blocker to find out about from the call itself.** Forge
returns `forge_unavailable` for dedicated-IP domains, domains with **legacy
DKIM**, and domains claimed by another team. Our DKIM is a short
`resend._domainkey` RSA key from June; whether that counts as legacy is not
something the docs let us determine in advance.

**It migrates gradually, and that is the risk to `v2-78`.** Status runs
Disabled → Pending → Ready → Active, with *"no fixed timeline"*, and it
*"can't be sped up, paused or limited"*. During it, *"part of your email
still goes out the usual way"* — the FAQ exists to answer *"I have
activated Forge but I'm still seeing the old headers."* The docs **do not
state** whether `x-resend-daily-quota` and `x-resend-monthly-quota` survive
on Forge. `v2-78`'s whole gate reads those headers, so a quota counter
built mid-migration could see them intermittently and draw the wrong
conclusion.

**Webhooks are said to be unaffected** — *"your API calls, SMTP
credentials, and webhook events keep working exactly as today"*, and
receiving keeps *"the same `email.received` webhook events, API, and
retention"*. Svix signature verification specifically is **not stated**.

**Receiving is opt-in, not forced** (Rob asked, 2026-12-06, remembering it
as compulsory). *"Receiving moves to Forge only once you replace your
current MX record with it. Until then, inbound email keeps arriving the way
it does today, so you can activate Forge for sending first and move
receiving later."* Activation presents the record; replacing it is our
action and ours alone.

**And we should never take it, because received mail is metered.** The
quotas page: *"Each received email counts as 1 email against your daily and
monthly limits, just like sent emails."* The pricing FAQ agrees, and
Inboxes are the same — *"Inbox emails use your transactional quota."*
Inbound currently arrives through Cloudflare Email Routing and the Worker,
free and unmetered. Moving it to Resend would spend the 100/day allowance
on every calendar reply — the same allowance members' password resets draw
on. **So the apex MX stays with Cloudflare as a standing decision**, not
merely as a thing to avoid breaking during a migration.

**That also argues the inbound path is not a "provider" concern at all**,
which `v2-83` should take account of: a tenant choosing its sending
provider does not imply routing its inbound mail through that provider, and
conflating the two would hand a metered bill to something that is free
today.

**Unknown: whether bounce and Return-Path traffic counts.** Not stated
anywhere. It matters because Forge's CNAME *is* the Return-Path. Weak
evidence that it does not: a Return-Path already exists on legacy
(`send.dinnerbears.com` to `feedback-smtp.us-east-1.amazonses.com`), and
after exactly two sends the usage page reads **2 / 3,000** rather than
more. Suggestive, not proof.

**A new domain IS created on Forge. Rob was right and this item was
wrong.** Recorded here because the docs do not say so anywhere — they
describe Forge as opt-in throughout ("Under Configuration, click Activate
Resend Forge"), which is what the earlier draft of this paragraph reasoned
from. Observation beat the documentation.

**Measured 2026-12-06**, minutes after `communityeventsproject.com` was
added through Resend's Cloudflare integration. `GET /domains/{id}` returns
`status: verified` with three records, all `verified`:

```
DKIM  TXT    resend._domainkey  -> p=MIGfMA0GCSqGSIb3...
SPF   CNAME  rsend              -> rsend.forge.rmta.net
SPF   CNAME  send               -> send.forge.rmta.net
```

Those CNAMEs are the Forge records — Forge status is read from the entry
pointing at `send.forge.rmta.net`, and it is `verified`. No
`POST /domains/{id}/forge` was called and no choice was offered. Compare
`dinnerbears.com`, added in June, whose `send` record is an **MX** to
`feedback-smtp.us-east-1.amazonses.com` with a TXT SPF beside it: the
legacy shape.

**So the account now holds one Forge domain and one legacy domain**, which
is exactly the arrangement this item wanted and could not safely create —
`v2-78`'s header question is now answerable by sending from
`communityeventsproject.com` while DinnerBears stays untouched.

**It is already sending through Forge at "Ready", measured 2026-12-06.**
The first real message from `admin@communityeventsproject.com` arrived at
Gmail with `mailed-by: rsend.communityeventsproject.com` — the `rsend`
Forge CNAME, not a legacy `send.` host — and `signed-by:
communityeventsproject.com`. So the caution below is weaker than it looked:
traffic is on Forge now, and a header capture today would be measuring
Forge rather than a coin toss. Still worth repeating once the dashboard
reads Active, since the docs say the split is gradual.

**But it reads "Ready", not "Active", and the difference matters.** The
dashboard shows a `RESEND FORGE` field — `Ready` — eight minutes after the
domain was added (added 12:09, DNS verified 12:10, domain verified 12:11).
Per the guide the progression is Disabled → Pending → Ready → Active, the
last step has *"no fixed timeline"* and *"can't be sped up, paused or
limited"*, and during it *"part of your email still goes out the usual
way"*. So a send today measures **whatever path that message happened to
take**, not Forge's behaviour. The experiment is still worth running — it
establishes what we see during the transition — but it does not answer
"does Forge keep the quota headers" until the domain reads Active.

**And the API cannot tell us when that happens.** `GET /domains/{id}`
exposes no Forge field; status is read from the `send` CNAME record, which
already reads `verified` while the dashboard says Ready. Ready and Active
are dashboard labels the API does not appear to distinguish, so watching
for the flip is either a manual check or an inference from the headers
themselves — which is circular if the headers are the thing being measured.
Worth confirming against a second send later rather than assuming.

**`Enable receiving` is a toggle sitting directly below `Enable sending`
on that screen, and it is off.** Keep it off. Received mail counts 1:1
against the same 100/day, and inbound already arrives free through
Cloudflare. It is one click, which is reason enough to write down that it
should never be clicked.

**A receiving-disabled domain is offered no Receiving MX at all.** The docs
were silent on this; the record set above settles it. The MX step in the
pasted prompt is a non-event for both our domains, rather than a hazard to
be careful around.

**And the Cloudflare integration did not touch the apex MX.** Verified
against the zone: `communityeventsproject.com` still has
`route1/2/3.mx.cloudflare.net`, and the Email Routing rules are intact —
`calendar@` and `calendar-stage@` to the `communityevents_calendar` Worker,
`admin@` forwarded, catch-all drop. Inbound calendar replies are unaffected.
Worth having checked, because that zone *does* receive: prod's
`inbound_emails` holds replies to `calendar@communityeventsproject.com`.

#### Plan, if it is done

1. **Not on `dinnerbears.com` first.** It is irreversible and it is the
   live community's only sending domain. `v2-84` adds
   `communityeventsproject.com`, shared by prod and stage — Forge that one
   and let it reach Active while DinnerBears keeps sending as it does
   today. It is not a throwaway, since the root tenant will send through
   it, but it carries no members' mail, which `dinnerbears.com` does. The
   third domain slot is free if a genuinely disposable trial domain is
   preferred.
2. **`POST /domains/{id}/forge`** on that domain, and read the response
   rather than assuming it — specifically whether any Receiving MX record
   appears at all for a receiving-disabled domain.
3. **Add only the CNAME**, DNS-only, unproxied. **Touch no MX record.** The
   apex MX belongs to Cloudflare Email Routing and is not Resend's to
   replace. Adding the record via the Cloudflare API is possible here but
   is a live-DNS change on a real domain and wants saying out loud first.
4. **`POST /domains/{id}/verify`** with `{"scope": ["forge"]}`, then poll
   `GET /domains/{id}` until verified; stop at 30 minutes and report which
   records are pending.
5. **Watch the send headers on that domain** through Pending → Ready →
   Active, and record whether the quota headers persist. That is the
   question `v2-78` needs answered and the reason to do this on a domain
   that does not matter yet.
6. **Only then consider `dinnerbears.com`**, with the self-test's full
   round trip (`v2-48`) as the acceptance test, not an accepted send.

**Sequence against the other items.** Either finish `v2-77` and `v2-78`
against the current infrastructure and move afterwards, or move the
throwaway domain first and build against Forge. Not both at once: the
migration is gradual, so a half-migrated domain is the one state in which
neither answer is stable.

**Sequence it after `v2-77` and `v2-78`, or deliberately before — not in the
middle.** Building the webhook and the quota gate against one sending stack
and then migrating the domain underneath them is how a working integration
quietly stops matching its documentation.

**Volume makes this unhurried.** Two sends in fifteen days.

#### Stage check

Whatever it turns out to be, a stage-only domain goes first and sends a
self-test through it before `dinnerbears.com` is touched. That domain does
not exist yet — see above.

---

### v2-83 — Email providers should be rows, not columns

**Status:** Not started (its own phase — this is the largest item here)
**Proposed:** by Rob, 2026-12-06: "I think we should support multiple email
providers (the more the better) and let each tenant determine which ones
they want to use and priority. If we are storing the email information as
`<provider>_api_key`, I think we need to do that in a different fashion with
a set of values that any provider might use. For Resend, we could include
the ability to specify the plan or the limit. We can default but allow them
to update. This gives us enough flexibility to support tenants using their
existing email services."

**The current shape does not survive a third provider.**
`email_provider_config` has a column per provider per concern —
`brevo_api_key`, `brevo_enabled`, `brevo_daily_limit`, `brevo_sent_today`,
`resend_api_key`, `resend_overflow_enabled`, `resend_daily_limit`,
`resend_sent_today` — and the dispatcher hardcodes the order between
exactly two of them. Adding Mailjet means eight more columns, another
branch, another `isConfigured`, another fallback copy, and another entry in
every screen that renders them. The cost is linear and the code is already
showing it.

**Three things fall out for free once it is rows.**

- **Priority is data.** `useBrevo` / `useResend` becomes a loop over a
  tenant's providers in their chosen order, and the "overflow" concept
  stops being a special second slot. A tenant with one provider has a list
  of one.
- **The three-copy fallback rule collapses.** CLAUDE.md records that the
  deployment-credential fallback has three copies — `BrevoService`,
  `ResendService`, `BrevoWebhookService.register` — and that a new one must
  be gated too. One resolver over a registry is one copy.
- **A tenant brings its own service**, which is the actual requirement
  behind this and the thing the current shape cannot express at all.

**A measured example of the cost, found 2026-12-06.** The sender address is
per provider, not per tenant: `brevo_from_email` and `resend_from_email`
are separate columns. Stage tenant 44 holds `no-reply@dinnerbears.com` for
Brevo and `hello@dinnerbears.com` for Resend, so **the same community sends
from a different address depending on which provider happened to carry the
message**. Prod tenant 11 has them in step only because somebody kept them
in step by hand.

That is worse than untidy. A recipient's reply goes wherever the From or
Reply-To points, and the inbound path is routed per address — so a calendar
reply or a self-test reply could land on an address nothing is listening
to, depending on which provider sent the invitation. **Worth checking
against the Cloudflare Worker's routing before `v2-83` lands**, because if
it only routes one of those two addresses the bug exists today on stage.
One sender identity per tenant, with the provider as a carrier rather than
an identity, is the shape to aim for.

**Shape that fits this codebase.** The provider *catalogue* stays in code —
one descriptor per provider naming its required fields, its webhook
payload, its quota semantics — and the database holds only a tenant's
choices against it. That keeps the property the codebase relies on
everywhere else: adding a provider is a code change the compiler checks,
not a free-form blob a typo silently breaks. `tenant-scoped-models.ts` is
exhaustive over `Prisma.ModelName` for the same reason.

**Constraints any design here has to respect.**

- **One encrypted column, not per-provider ones.** `encrypted-columns.ts`
  registers model-and-column pairs at the type level, so a single
  `credential` column on a per-tenant-per-provider table works and scales;
  a column per provider does not. The randomised cipher still means that
  column cannot be filtered or grouped on — see the fingerprint discussion
  in `v2-78`, which this design inherits rather than replaces.
- **New models must be classified** in `tenant-scoped-models.ts` or the
  build fails. Deliberately.
- **Template ids belong to the account, not the community** (CLAUDE.md), so
  they travel with the credential row, not the tenant.
- **It is a data-moving migration on two populated databases**, which the
  e2e harness never exercises — it builds an empty one. Hand-testing per
  [[hand-testing-data-migrations]].

**Where it collides with work already queued.**

- **`v2-57` is the sharp one.** It renames the `email_queue_provider` enum
  value `gmail` → `resend`, as a migration against populated data. If
  providers become rows, that column becomes a reference to one, and the
  rename is a migration performed twice. **Fold `v2-57` into this item, or
  run it knowing it is interim** — the thing to avoid is doing it, then
  redesigning, which is how the `gmail` value and the 500 limit became
  fossils in the first place.
- **`v2-77` should be built provider-shaped.** A webhook route of
  `/webhooks/:provider` with the descriptor supplying payload and
  signature handling costs little more than `/webhooks/resend` and does not
  have to be unpicked later. Rob wants that item sooner rather than later,
  so this is the cheap way to have both.
- **`v2-78` survives intact.** Its account-level quota gate, the
  header-derived counter and the fingerprint all become properties of a
  provider descriptor rather than of Resend specifically — which is what
  "specify the plan or the limit, defaulted but editable" asks for.

**Not urgent.** Two sends in the last month, both tests. The argument for
doing it is that every item above gets cheaper after it, not that anything
is failing now.

#### Stage check

A tenant with two providers configured, reordered so the second is first,
sends successfully through the new first. Then disable it and confirm the
fallthrough reaches the second. Then a tenant with one provider, and a
tenant with none, both behave as they do today.

---

### v2-84 — Domains and API keys for the deployment's own sending

**Status:** Not started
**Raised:** by Rob, 2026-12-06: "we should setup communityeventsproject.com
with a token, and I like having a separate token for stage.<domain>.com,
but not sure if there was a limit on the number of tokens we can generate.
Today Resend is not active on any other tenant, so no urgency."

**Verified from Resend's own documentation, 2026-12-06.**

- **API keys: no stated maximum.** Nothing in the dashboard docs, the API
  reference or the pricing page caps the count; the docs only advise
  deleting a key "that hasn't been used in the last 30 days". So mint one
  per domain per deployment freely.
- **Domains are capped, and the cap binds.** Free allows **3 verified
  domains**; Pro 10, Scale 1,000, with a $20/month add-on for 100 more on
  Pro and Scale only. Free has no add-on.
- **A sending key can be restricted to one domain**, but only when its
  permission is `sending_access` rather than `full_access`. Permission and
  domain restriction are **dashboard-only** — the API can change a key's
  name and nothing else.

**One domain for both deployments** (Rob, 2026-12-06: "I would only setup 1
domain for both prod/stage, not 2"). So `dinnerbears.com` plus
`communityeventsproject.com` is **2 of 3**, with one slot spare — better
headroom than a separate stage host would have left. The account's usage
page confirms **Domains 1 / 3** today.

**What that costs, stated plainly.** Stage and prod then share the sending
domain as well as the account, so a domain-restricted key no longer
separates them — restriction buys nothing where the domain is common.
Separate keys still buy per-key attribution in the dashboard and
independent revocation, which is most of the value. And stage's test sends
land on the same domain reputation prod depends on; at two sends a month
that is noise, and it is worth knowing it is the trade rather than
discovering it later.

**The third slot is still the pressure point.** The next community wanting
to send from its own domain through *our* Resend account takes it, and the
one after that forces Pro.

**And it is already past that, measured.** Stage alone has five tenants
with sender addresses on **four distinct mail domains** —
`communityeventsproject.com`, `rtippenhauer.com`, `tippenhauerworks.com`,
`magickmusings.com` and `dinnerbears.com`. Prod has two. Resend covers one
of them, and only works today because DinnerBears is the sole tenant using
it. Three domains does not cover what exists, let alone what is coming.

**Resend's own subdomain guidance sharpens this rather than softening it**
(Rob, 2026-12-06, quoting their docs). They recommend sending from
subdomains such as `updates.example.com` to isolate reputation and signal
intent, and warn that lookalikes (`example-alerts.com` rather than
`alerts.example.com`) read as phishing. But: *"You must add each subdomain
individually, and they will be displayed in the Domains Dashboard page as
separate entries."* **A subdomain is a domain for billing.** So the
recommended practice costs more slots, not fewer.

**For a multi-tenant platform that is the whole question.** Communities
sharing one sending domain share one reputation, so one community's spam
complaints degrade delivery for every other. Isolating them is exactly what
subdomains are for, and it costs a domain slot per community — Pro's ten,
then the $20/month hundred. That is the real price of reputation isolation
here, and it is worth deciding deliberately rather than discovering at the
third community.

**DinnerBears should not move to a subdomain**, and Resend says so: *"If
you're moving email from another provider that already sends from an
address with an established reputation, keep that address instead."* Prod
tenant 11 sends as `rob@dinnerbears.com` on both providers. That address
has the history; it stays.

**One benefit does apply to us later.** Tracking is per domain, so a
marketing or announcement subdomain could enable open and click tracking
while transactional mail keeps it off — which is also the thing that
currently blocks Forge for any domain with tracking on. Today every domain
has it off, which is correct for transactional-only sending.

**And that is an argument for `v2-83` rather than for Pro.** A community
bringing its own email service does not consume our domain allowance at
all. The redesign is what keeps this from becoming a per-tenant cost.

**Shape to aim for.** One `sending_access` key per domain per deployment,
restricted to that domain, so stage cannot send as prod and a leaked key
costs one domain rather than the account. The full-access key stays a
short-lived administrative tool, not a stored credential.

**Housekeeping, done the same day.** Rob removed the `Onboarding` key,
unused since June. It held `sending_access`, not full access — so the risk
it carried was smaller than this item first implied, since the key list the
API returns does not show permissions and the worst case had to be assumed.
Removing an unused credential is still right; the correction is to the
severity, not the action. The `claude` key minted for this work should go
the same way once `v2-77` is registered, and that one *is* full access.

**There are only two permission levels**, confirmed by Rob and by the API
reference: `sending_access` and `full_access`. There is no middle tier, so
"scope it narrowly" means send-only plus a domain restriction, or nothing.

**Watch `BASE_DOMAIN` for the stage host.** CLAUDE.md: a deployment below
the apex must set `BASE_DOMAIN` to the apex, because with no MX a sender
falls back to the A record and replies time out rather than being refused.
`stage.communityeventsproject.com` is exactly that case.

#### Stage check

Send a self-test from the stage domain with its own restricted key, and
confirm the reply leg arrives — the full round trip, per `v2-48`, not just
an accepted send.

---

### v2-85 — An invitation reads "Pending" whether or not its email was sent

**Status:** Not started
**Raised:** by Rob, 2026-12-06, while testing v2-56 on stage: "maybe give
the time it actually sent, show pending send. Add status queued then
pending once sent." Deferred to the next phase in the same session.

**The invite chip is derived from the invite row alone** — revoked,
redeemed, expired, else "Pending" — on both `features/invite` (the member's
"Your Invites") and `features/admin/invites` ("All Invites"). The
invitation email is handed to `emailService.queue()` in
`InvitesService.sendMemberInviteEmail` and **nothing links the two rows
back together**, so the screen cannot tell a delivered invitation from one
whose email is still queued, or from one that never left.

**This is not hypothetical.** With both providers switched off on stage,
Rob's invitation showed "Pending" while its `email_queue` row sat
`blocked`. "Pending" is the same word the screen uses for a healthy
invitation waiting to be accepted, so the failure is invisible on the one
screen somebody would check. The admin email log knew; the invite screen,
which is where an inviter actually looks, did not.

#### Proposed states

| Chip | Condition |
| --- | --- |
| **Queued** | the email row is `pending` or `sending` |
| **Pending** | the email row is `sent`, shown with "Sent <time>" |
| **Not sent** | the email row is `blocked`, `failed` or `cancelled` |
| Joined / Revoked / Expired | unchanged |

"Sent \<time\>" is Rob's "time it actually sent": `email_queue.sent_at`,
not the invite's `created_at`, which is what both screens show today.

A link invitation has no address and queues no email, so it keeps a plain
"Pending" with no time. The chip must not imply a send that was never
attempted.

#### Linking the two rows

**Add a nullable `invites.email_queue_id`**, written when the invitation is
queued — in `sendMemberInviteEmail`, so `create` and `resend` both set it,
the resend repointing it at the newer row. Additive nullable column plus an
index; safe on populated data, and a new migration rather than an edit to
one stage has already applied.

**The alternative was considered and rejected.** Matching the newest
`invite`-category `email_queue` row by address needs no migration, and
`to_email` is not encrypted so it is expressible — but it is a correlation
standing in for a fact. It reads correctly today only because `create`'s
duplicate guard allows one live invitation per address, and it starts
lying as soon as the queue's retention pass removes the row it depends on.
An invitation would then silently fall back to "Pending", which is the
defect this item exists to remove.

#### Definition of Done

- `invites.email_queue_id` exists, is written on create and on resend, and
  the invites API returns the email's status and `sentAt` alongside it.
- Both invite screens render the five states above, with the send time on
  a sent invitation and no time on a link invitation.
- An invitation queued while every provider is off reads **Not sent** on
  both screens, and reads **Pending** with a time once a provider is turned
  on and Retry releases it.
- Phone width checked on both screens — `features/invite`'s row already
  overflowed once (fixed in v2-56's branch) and this adds to it.

#### Deferred alongside

`features/invite/invite.component.ts` calls `HttpClient` directly, against
CLAUDE.md's typed-services rule, and carries colour literals (`#222`,
`#f0f0f0`) against the palette rule. Both predate this work and were left
alone rather than widening v2-56's branch; this item touches that file
anyway, so it is the natural place to fix them.

---

### v2-56 testing round, 2026-12-06 — what the stage pass turned up

Recorded here rather than in the items themselves because most of it was found
by **using** the build, not by reading it, and the pattern is worth keeping.

**Confirmed working on stage** (Rob, 2026-12-06): the provider toggles and
Retry releasing a `blocked` row; the both-off notice; a used invitation no
longer offering Revoke; a member re-sending their own invitation; the member
invite row at phone width; the stage banner; the credential hints; the panel
headers; the invite cards.

**v2-56 reproduced live before the fix shipped.** With Brevo off, a password
reset went out through Resend at 9:59; with both off, the next one queued
`pending` and the five-minute sweep moved it to `blocked` with "no provider was
on". Both halves observed on stage, not inferred.

#### Seven defects found by looking at a phone

None of these came from a failing test, and all five gates were green
throughout. They are listed because they share a shape.

1. **The stage banner covered the navigation button.** It and `.app-header`
   were both `position: sticky; top: 0`, so once the page scrolled they pinned
   to the same corner. Measured at 390px: banner 0–23px, toolbar 0–60px, button
   5–45px — 18 of its 40px underneath. `elementFromPoint` at the centre still
   returned the icon, which is why it read as intermittent rather than broken.
2. **The admin Revoke button was offered on used invitations**, and the route
   behind it had no guards at all while `revokeOwn` had three.
3. **A member's invite row overflowed**, the address running under the status
   chip, because an email address is one unbroken word and nothing said to
   wrap it.
4. **The Brevo key hint overlapped the field below it** — `mat-form-field`
   reserves one line for the subscript, so a two-line hint spills.
5. **The two credential panels described the same fact differently**, because
   `resend_api_key_set_at` did not exist.
6. **The panel headers clipped their own text** (v2-79).
7. **All Invites scrolled sideways on a phone**, the Status column off-screen.

#### Three lessons, each paid for

**A media query adds no specificity.** The card layout was written above
`.invites-table { min-width: 700px }` and lost to it, so the table stayed 700px
wide in a 390px viewport and mobile Safari scaled the whole page down. The
block now sits at the end of the stylesheet, and the comment says why.

**A component-scoped selector cannot reach another component's markup.**
`thead` is declared in the CDK table's own template, so the rule meant to hide
it never matched and did nothing. `<tr mat-header-row>` is declared locally and
does match. This mattered rather than being tidy: a table-row sets the column
widths, so the header held the table open even with `min-width` cleared — a
351px box holding a 523px table whose cards came out 252px.

**Check the footer commit before debugging.** One round of "still broken" was
a container running the previous image; the footer read `38f3039` where the fix
was `ce7edc3`.

#### What made the difference

The three CSS fixes verified with a browser probe first — replicating the real
markup and rules, measuring before and after — were right the first time. The
one shipped on reasoning alone came back twice, and its first explanation
(a `<table>` with no table-row children shrinking to fit) was disproved by a
probe of that exact markup. **`check-ui-in-a-browser-before-pushing` applies to
the explanation as much as the result.**

---

### v2-86 — A release note has one audience, so operator detail cannot be written down

**Status:** Not started
**Raised:** by Rob, 2026-12-06, alongside wanting the release page easier to
read: "I'd like to be able to Hide certain non public notes from standard
users... maybe we just have an Admin Item and a Member Item for each release.
Then when you view it adds them together based on what you have access to, two
boxes in the release, admin notes, member notes."

**`releases.body` is one blob with one audience.** Members and above read it
([`releases.controller.ts`](api/src/modules/releases/releases.controller.ts)
admits `member` upward), so anything an operator needs recorded about a
release — a migration that must be run by hand, a provider that has to be
re-enabled, why a version was skipped — either goes into member-facing copy or
goes nowhere. In practice it goes nowhere, and the knowledge lives in a commit
message nobody reads at upgrade time.

#### The design: two bodies, two audiences

`releases.body` **stays as the member body.** Every note that exists today is
member-voiced copy, so that is the correct default and the migration touches no
data. Add `body_admin TEXT NULL`.

| Reader | Sees |
| --- | --- |
| `member` | member body |
| `moderator`, `admin`, `system_admin` | member body **and** admin body, as two boxes |

**Moderators are lumped in with admins deliberately** (Rob, when asked: "I
don't think we should split out into 3 sections, so maybe just let the
moderators and admins be lumped together?"). That is `isElevatedRole` from
`common/utils/roles.util.ts`, whose doc comment already describes exactly this
job — "roles that see moderator/admin-only fields" — not `hasAdminRights`.
Three bodies was considered and rejected as not worth the authoring burden.

**The member read path selects `body` alone.** This is the point of the design
and not an implementation detail: the hidden text is never in a column the
member endpoint reads, so a future mistake in a guard cannot leak it. An
earlier sketch filtered marked blocks out of one body on read, which is
fail-open — and marker syntax inside the body would have had to survive both
raw markdown in the shipped files and Quill's HTML in the composer.

Three read paths need it, not one: `findPublishedList`, `findOnePublished`,
and the what's-new payload at `community.controller.ts`'s
`members/me/whats-new`. Gating only the changelog leaks the body through the
unseen-release badge.

#### File convention

The importer derives the version from the filename
(`file.slice(0, -'.md'.length)`), so a second body needs a convention. Use a
second file, excluded from the version loop the way `_draft.md` already is and
paired in by version:

- `api/release-notes/<version>.md` — member body
- `api/release-notes/<version>.admin.md` — admin body

`parseNote` works unchanged on both; the admin file's `# Title` is ignored.
Without the exclusion a file named `2.0.1.admin.md` inserts a release at
version `2.0.1.admin`.

**Two files rather than a separator inside one, deliberately.** A mistyped
separator puts admin text into the member body — fail-open, the same failure
the two-column split exists to prevent. A mistake with two files leaves admin
text in a file the member path never reads.

The upsert at `release-notes-importer.service.ts`
(`ON DUPLICATE KEY UPDATE title = VALUES(title), body = VALUES(body)`) grows
`body_admin`, and the composer grows a second Quill editor.

#### Settled

- **The headings are "Member Notes" and "Staff Notes"** (Rob, 2026-12-06),
  the second subtitled *Admin/Moderator* so the audience is stated rather than
  inferred from a role name. The column stays `body_admin`, for consistency
  with `system_reports.admin_note`.
- **`substituteTerms` runs on the staff body too** — "so we have a single way
  to generate the notes." One substitution path, not two, and no surface where
  a literal `{{points}}` is correct.
- Hide the staff box when `body_admin` is null rather than rendering an empty
  panel — most releases will not have one.

#### "Admin Only" inside Staff Notes is a label, not a boundary

Rob: "We might in the Staff notes denote things that are Admin Only." Worth
being exact about what that can mean. The staff body is **one column, sent
whole to every elevated reader**, so a moderator's browser holds the text
whatever it is labelled. Marking a paragraph "Admin only" is a convention for
the people writing and reading the notes — useful, and free — but it is not
enforcement, and nothing should be written there that a moderator must not
see. Enforcing it means a third column and a third audience, which Rob
considered and rejected above.

#### Companion

Rob raised this while describing wanting the release page **easier to read**,
now specified as **v2-87**. The two-box layout and that page's new shape are
the same screen, so they want building together rather than the boxes being
bolted onto the current layout.

---

### v2-87 — The changelog shows everything at once, and the popup makes you scroll

**Status:** Not started
**Raised:** by Rob, 2026-12-06, in the same conversation as v2-86: "For the
Popup, limit it to 200? characters so you don't have to scroll down, but give
you an expand or more info that takes you to the release page. On the release
page show the last 10 releases collapsed with their titles, and a `... more`
button at the bottom to pull in another 10."

**Both surfaces render whole release bodies.** `/updates` lists every
published release expanded, and the what's-new popup shows an unseen release
in full. A v2 note is long -- `api/release-notes/2.0.0.md` is 178 lines -- so
the popup is a scrolling wall on first login after an upgrade, which is the
one moment it is guaranteed to be seen, and the changelog page has no shape at
all once there are more than a few releases.

#### The popup

**The popup gets its own authored field, not a truncation** (Rob, revising
this later the same day: "as you are building the body, could we do 3 fields,
one for the popup that is limited and is able to break on a word, or region,
then one for the page").

That is the better design and it retires the hard part of this item.
`releases.body` is sanitized HTML by the time it is stored, so cutting it
means walking the DOM to avoid slicing mid-tag -- and even done perfectly a
machine cut lands mid-sentence. An authored summary says something deliberate,
and "break on a word or region" stops being a parsing problem.

With v2-86 that makes three fields: **`body_summary`** (popup),
**`body`** (page, member), **`body_admin`** (staff).

**Keep the summary optional, falling back to truncation.** Eight published
releases have no summary and 1.5.0-1.6.4 are v1 notes nobody is going to
rewrite. A required column gives every one of them an empty popup. So the
truncation path still has to exist -- but as the fallback for old releases
rather than as the mechanism.

Where the fallback applies, start at **750-1000 characters** (Rob, revising
his own 200 -- two sentences is a teaser, not an update). Build it as one
number in one place so it can be moved while he is looking at it, and judge it
at phone width.

#### The summary does not need a third file

Two files per version, three columns:

| File | Fills |
| --- | --- |
| `<version>.md` | lead-in before the first `##` -> `body_summary`; remainder -> `body` |
| `<version>.admin.md` | -> `body_admin` |

The fail-closed argument that earned `.admin.md` its own file does **not**
apply here. A separator mistake in the summary spills summary text into the
page body, which is harmless; the same mistake in staff notes puts operator
copy in front of members. So the summary can safely be a convention inside the
member file.

It also falls out of how the notes are already written -- `2.0.1.md` opens
with two paragraphs on re-sending invitations before its first `##`, and that
lead-in is a serviceable popup unedited. The one real cost is a writing
convention: a note must open with a summary rather than diving into the first
item.

Truncating **rendered HTML** is the trap here: `releases.body` is sanitized
HTML by the time it is stored (`parseNote` runs `marked` then `sanitizeHtml`),
so a naive `slice(0, 200)` cuts mid-tag and the sanitizer is no longer there
to catch it. Truncate on text content and rebuild, or keep a plain-text
summary alongside the body.

#### The page

Last **10 releases, collapsed, showing titles**, with a `... more` button
pulling another 10. That makes `findPublishedList` paged, which it is not
today -- it returns every published release in one response with full bodies
and credit data. Paging it is most of the work in this item.

Collapsed-by-default also changes what "seen" means for the what's-new
watermark; check `whats-new-watermark.spec.ts` still describes the truth once
a release can be on screen without being read.

#### Rob wants to see it before it is fixed

"I think I'll need to see what the v2.0.0 release looks like with the new
popup, and how the new page looks with 10 releases, I might change that." So
the 200 characters and the 10 rows are starting values to show him, not a
specification to implement and close. Build it where he can look at the real
2.0.0 note and a full page of releases, at phone width as well as desktop,
before either number is settled.

#### Related

Builds the same screens as **v2-86** (Member Notes / Staff Notes). Doing them
separately means laying the page out twice.

---

### v2-88 — Achievements name the member, and the member word is not a term

**Status:** Not started
**Raised:** by Rob, 2026-12-06: "on CEP i got a devoted bear achievement, we
might need another substitution and use those in the achievement names or when
you update them, change the existing achievements."

**"Devoted Bear" on CEP is data, not code.** The shipped catalogue says
"Devoted Diner"; there is no "Bear" anywhere in
`api/prisma/seed-data/achievements.json`. CEP holds DinnerBears' pre-v2-10
global catalogue, carried across when `achievements` became tenant-scoped --
exactly what `achievement-defaults.ts` predicted: "DinnerBears' wording becomes
that community's data when it migrates." Those rows are editable in
Admin -> Achievements and can be fixed today without this item.

**The gap underneath it is real.** The catalogue templates the *event* word --
16 `{{dinner_plural_lower}}`, 5 `{{dinner_singular_lower}}` across 50 rows --
and does not template the *member* word. "Diner" is hardcoded in three rows,
in both `name` and `title`: `Devoted Diner`, `Mystery Diner`, `Phantom Diner`.
There is no member term to substitute even if they were templated:
`common/config/term-defaults.ts` carries Location, Event and Points only.

So a brand-new community that calls its people members still gets "Devoted
Diner", for the same reason DinnerBears' copy used to reach everyone.

#### What it needs

1. `DEFAULT_TERM_MEMBER_SINGULAR` / `_PLURAL` in `term-defaults.ts`, defaulting
   to Member/Members, with the admin terminology screen exposing them beside
   the existing three.
2. `{{member_singular}}` / `{{member_plural}}` (and the `_lower` forms the
   catalogue already uses) honoured by `fill` in `achievement-defaults.ts`, and
   the three hardcoded names templated.
3. The existing-row rewrite, which is the careful part.

#### The rewrite is the hazard

Scoping made these rows **editable data by design**, which is the whole point
of v2-10. A migration that rewrites every achievement name would clobber
wording a community has already fixed by hand -- and DinnerBears' rows are
precisely the ones most likely to have been edited.

It may only rewrite a row whose text still matches the seeded default for that
`key`. Anything else is a community's own copy and must be left alone. That
means the migration needs the old default text to compare against, not just
the new one.

`key` stays untemplated -- code joins on it (`founding_member`,
`patriotic_2026`), so it is an identifier, not copy.

---

### v2-89 — Unpublishing and republishing a release stamps it with today's date

**Status:** Not started
**Raised:** by Rob, 2026-12-06, while testing the what's-new popup on CEP: "I
unpublished, then published an older release to see its pop up, did a second
one and just now I got two release pop ups back to back."

**`publish()` sets `publishedAt = new Date()` unconditionally** and
`unpublish()` sets it to null, so the original date is not held anywhere and a
republish cannot restore it. The changelog and the popup both order by
`publishedAt desc, id desc`, so a republished old release sorts to the **top**,
dated today, ahead of releases that genuinely came after it.

Rob's testing did this twice on CEP, so that deployment's `releases` order is
now wrong and the real dates are gone. Repairing it means an `UPDATE` with
dates recovered from elsewhere -- which is the point: nothing in the app can
recover them.

#### What it should do

Keep the original date. Either hold it through the unpublish (a nullable
`first_published_at`, or simply not clearing `published_at` and carrying a
separate `is_published` flag), or have `publish()` only stamp a release that
has never been published. Unpublish/republish is for *fixing* a release, and a
fix does not change when it shipped.

Note the importer already depends on this being stable: its upsert
deliberately refreshes only `title` and `body` so a redeploy does not rewrite
the publish date. The admin path undoes by hand what the importer is careful
not to do.

#### Also found: the popup queue can stack releases

`SplashService.startPolling` calls `checkNow()` every 60 seconds and `enqueue`
appends without clearing. The API returns at most one release per call, but
two releases published inside one session arrive under different `queueKey`s
and both sit in the queue -- which is the "two pop ups back to back" Rob saw,
and why a new DinnerBears user saw only one.

Only reachable while testing, since releases do not normally publish a minute
apart. Worth folding into **v2-87**, which rebuilds this popup anyway, rather
than fixing separately.

---

### v2-90 — "All cities" shows only the member's cities

**Status:** Complete. Fixed 2026-12-06 in `cd6b71c`, "All cities now means all
cities", on `main`. **This said "Not started" until 2026-12-14**, when Rob read
the backlog and recognised it as already done -- a stale status on finished
work is how an item gets built twice, so the correction matters more than the
item did. Both halves landed: the list sends the `'all'` sentinel rather than
`undefined` (`events-list.component.ts:243`), and the calendar fetches with
`cityId: 'all'` so its own `0` means every city in a set that was not already
narrowed (`calendar.component.ts:481`). The server reads it at
`events.controller.ts:90-94`, where a numeric id is the member's pick, `all` is
them asking to see past their standing preference, and anything else falls back
to that preference.
**Found:** by Rob, 2026-12-06, on stage DinnerBears: "someone from Cincinnati
who goes to the events site, it shows under cities, All Cities but only shows
Cincinnati... I feel like it should show Cincinnati as filtered and moving to
all cities should show all the events."

**The control says one thing and the screen does another.** The city select
opens on the sentinel `0`, which sends no `cityId`, and the events endpoint
then applies the member's standing `user_city_preferences`
(`events.service.ts:179-186`). So a member in Cincinnati reads "All cities"
above a list holding only Cincinnati, and has no way to reach the Dayton
event except by selecting Dayton -- which looks like narrowing when it is
actually widening.

`events-list.component.ts` documents the behaviour as deliberate, and its
reasoning is sound for exactly one case:

> Leaving the control at 0 is therefore not "no filter", it is "whatever this
> member asked for" ... Which is also why the option reads "All cities" rather
> than something narrower: it is literally every city for a member who has set
> no preferences.

True for a member with no preferences. False for every member who has set one,
which is the common case once `feature_cities` is on.

**The calendar has the same defect one layer up.** `calendar.component.ts`
filters client-side out of `monthEvents`, so its `0` means "every city in what
I was given" -- and what it was given was already narrowed by the same server
rule.

#### The API is already fine; the frontend never uses it

**`cityId=all` exists** and means genuinely every city
(`events.controller.ts:74-78`), for precisely this reason:

> "no cities named" already means "all" in storage, so without this there
> would be no way to say it in a query

The events list never sends it. `cityId: this.cityCtrl.value || undefined`
turns the `0` sentinel into `undefined`, and `undefined` is the one value that
means "apply preferences". So the "All cities" option sends the opposite of
what it says, and fixing that is two lines in `events-list.component.ts`.

(An earlier draft of this entry claimed the API had no way to express "all".
It does.)

#### The label still needs work

`user_city_preferences` is many-to-many -- `setCityIds` takes an array and
replaces the whole set, and selecting every city is stored as **zero rows**,
not one per city. So a single-value select cannot always display the standing
preference as a city name.

Where the member follows exactly one city, show that city's name -- Rob's "it
should show Cincinnati as filtered". Where they follow several or none, a
distinct **My cities** option, with **All cities** beside it now meaning what
it says.

Note `events.service.ts:186` also admits `cityId: null` rows alongside the
preferred ones, so "my cities" already means "my cities plus the events that
belong to no city". Whatever the label becomes should not promise otherwise.

---

### v2-91 — Every boot rewrites permissions on every upload

**Status:** Complete (2026-12-06, shipped with `v2-74` and `v2-75` in the
build that holds 2.0.1; live on production 2026-12-07 as 6c3805f).
**Found:** while deploying 2.0.1, when stage served 502 and read `(unhealthy)`
for eleven minutes and Rob said "I think its crashing". It was not: zero
restarts, exit 0, running throughout.

**Three full passes over the uploads tree on every start**, on Unraid's FUSE
share at roughly five files a second:

1. `chmod -R 777 /app/uploads` -- a write to all 1,281 files, about five
   minutes
2. `find /app/appdata ! -user nestjs` -- `/app/uploads` is also reachable at
   `/app/appdata/upload` (two bind mounts, one onto the host directory and one
   onto its parent), so this walked the same tree again
3. `find /app/uploads ! -user nestjs` -- and again

The chown already carried a `! -user` guard "so a tree that is already correct
costs one stat pass rather than a recursive chown of every upload on every
restart". The `chmod -R` directly above it never got the same treatment, and
its own comment says it exists for *directories* a migration created.

**Fixed:** the chmod is `-type d ! -perm 0777`, so it touches directories and
only ones that are not already open; and the appdata walk prunes
`/app/appdata/upload`, which is why uploads stays listed separately rather
than being left to its parent.

**How much this actually saves, honestly.** Not much on a normal boot. Rob:
"It isn't taking 11 min to start a container, recently its been about 30-45
sec" -- and he is right. The eleven minutes was a *cold* shfs cache: the same
image an hour later was past the chmod in 18 seconds. The passes are near-free
warm and pathological cold, so this removes a cliff and some pure waste, and
will not make a 40-second boot meaningfully faster.

**The reason it is worth doing anyway is `v2-74`.** When a boot does go long,
the one signal that would tell you it is fine reads `(unhealthy)`, so there is
nothing to tell slow from dead -- which is why an evening went on confirming
by hand that a healthy container was healthy. Fixing the probe is the fix;
this is the tidy-up riding along with it.

---

### v2-92 — An event invite created past the RSVP cutoff is born expired

**Status:** Complete (2026-12-06, shipped in the build that holds 2.0.1; live
on production 2026-12-07 as 6c3805f).
**Found:** by Rob, 2026-12-06, through Muse: "I did confirm that Muse can't
add an invite after the rsvp lockout."

**It was not refusing -- it was succeeding uselessly.** `createEventInvite`
sets `expiresAt` to the RSVP cutoff itself, so past that moment the row is
written already expired and the caller gets a 201, a token and a URL for it.
Muse posts that URL to a Facebook event and the failure surfaces to a member
clicking a dead link, which is the one person who cannot do anything about it.

The end state was always right -- nobody joins past the cutoff. The only thing
wrong was reporting success for work that produced nothing usable, and leaving
a dead row behind.

**Fixed:** a `400` naming the reason, in `createEventInvite` and so on both
paths that reach it -- the admin `/events/:id/invite-links` route as well as
Muse's. Refusing on both is right: the invitation cannot be made to work from
either, because the expiry is the cutoff and not a window measured from now.

---

### v2-93 — After 7pm Eastern, tonight's dinner is treated as yesterday's

**Status:** Complete (2026-12-06, shipped in the build that holds 2.0.1; live
on production 2026-12-07 as 6c3805f).
**Found:** by Glitch (Muse AI) through the Facebook sync, relayed by Rob
2026-12-06: "the sync refused it: 'Event is in the past.' Your dinner's
tonight at 9:03 and it's only about 7:10 now, so that's wrong -- it looks like
the server is comparing the time in UTC, where 9:03 PM tonight already
passed." Right about the cause, and it was not only the sync.

**`toDateString(new Date())` reads UTC parts.** That is correct for a Prisma
DATE column -- those come back as midnight UTC, so the UTC parts *are* the
stored date -- and wrong for an instant. From 19:00 Eastern (20:00 under EDT)
the UTC date has already rolled over, so "today" was tomorrow and every event
happening that evening compared as past.

**Dinners are an evening activity.** The bug was invisible all day and certain
every night, in the window where each of these is the only thing that matters.

| Site | What it did after 19:00 Eastern |
| --- | --- |
| `muse.service.ts` `events()` | The default `fromDate` started tomorrow, so **tonight's dinner was absent from the list Muse works off** |
| `facebook-sync.service.ts` `isPast` | Refused the sync: "Event is in the past" |
| `events.service.ts` `addToGoing` | **An admin could not add anyone to tonight's dinner**: "Cannot add someone to a past event" |

The third is the one that contradicted shipped copy. 2.0.1's note, published
hours earlier, told members "Admins and moderators are unaffected and can
still adjust anybody's RSVP after the deadline" -- true by role, false by
clock, and only in the evening.

**Fixed:** `easternDateString()` in `rsvp-cutoff.util.ts`, the file that
already owns Eastern wall-clock arithmetic, used at all three sites. Specs
pin the EST rollover at 05:00Z, the EDT rollover an hour earlier in UTC
terms, and Glitch's exact 19:10 case.

**Worth remembering as a shape.** `toDateString` is right for a column and
wrong for `new Date()`, and nothing in the name says which. Every caller that
passed it an instant was wrong, and all three were written separately.

---

### v2-94 — The Facebook sync moves the headcount after the RSVP cutoff

**Status:** Complete (2026-12-06). Built the same evening it was found; live
on production 2026-12-07 as 6c3805f, confirmed on stage by Glitch first.
**Decided:** by Rob, 2026-12-06, watching it happen on the 2026-12-06 evening build: "I didn't want
people to mark going After the rsvp cut off on either facebook or
dinnerbears. But I can't stop people marking going on facebook, but i didn't
want our totals changing."

**This reverses Rule 7, deliberately.** `facebook-sync.service.ts` marks a
linked member Going "with the cutoff and membership gates skipped -- they have
already said yes in public, so refusing them here would leave the mirror
disagreeing with Facebook with nothing a member could do about it." That
reasoning is sound and Rob has weighed it: a host books a table on the
headcount, so a stable number is worth more than a matching mirror.

**It was never visible before `v2-93`.** The sync refused every event after
19:00 Eastern with "Event is in the past", so in practice nothing reached
Rule 7 in the evening and the lockout looked like it was holding. Fixing the
date comparison let the designed behaviour through, and the first thing it did
was add somebody fourteen minutes before a 21:30 start -- `totalGoing` 1 to 2,
well inside the 2.5-hour lockout.

Glitch (Muse AI) reported it as a regression between the two builds. It is not
-- the only change to that file between what prod runs and the evening
build is the date
comparison, and there has never been a cutoff gate in the sync. But the
outcome Glitch expected is the one Rob wants, which is what matters here.

#### What it should do

**Past the cutoff the headcount is frozen, in both directions.** "Our totals
changing" covers a late Going arriving *and* a late un-Going shrinking the
number -- the sync writes RSVPs at three sites besides the create (guest-count
changes and two removal paths), and all of them move a number a host has
already committed to.

**No new state, and the held-back bucket turned out to be unnecessary.** The
entry first proposed one beside `added`/`guestsChanged`/`removed`, so nothing
was lost. Refusing the whole entry makes it redundant: the caller is the one
that proposed the changes, so it already knows what it tried, and the error
tells it why none of them happened. The decision then belongs to a person --
an admin can still add someone by hand, which is what the deadline leaves
admins for, and the message says so.

#### Two refusals, two messages

Rob, 2026-12-06: "I did want to block glitch from updating the event during
the rsvp lock out but an error saying it was during the lock out and if its in
the past, it is in the past."

| Condition | Message |
| --- | --- |
| Event date is before today, Eastern | `Event is in the past` -- unchanged |
| Event is upcoming but past its RSVP cutoff | a **distinct** message naming the lockout and, ideally, the cutoff time |

**Do not reuse "Event is in the past" for the lockout.** That conflation is
precisely what cost an evening here: the UTC bug made a lockout-era event
report "in the past", Glitch reasoned correctly from a message that was lying,
and concluded the lockout had regressed between two builds. An integration can
only act on what the error says. One of these means "nothing will ever change
again"; the other means "the headcount is final, talk to an admin" -- and an
admin *can* still add the person, so they are not the same instruction.

#### Also

**There is no 2.0.2.** The version was bumped to it and stage ran it for about
ten minutes before Rob held it back: "It needs to stay 2.01 in all spots on
stage." All three `package.json` files are 2.0.1 again. The lockfiles were left
alone, having sat at 1.5.1 long enough to track nothing.

The version string is the one thing a member sees change in a release that was
agreed as non-customer-facing -- a health probe, a boot-time chmod, a promote
script message. Advancing it announces a release with nothing to announce, and
leaves a number no release page entry ever explains. `gitCommit` in `/health`
already tells two builds apart, which is what it is for, so the version has no
work to do here. Prod runs 2.0.1 and keeps reporting 2.0.1 across this
promotion.

**A release note briefly existed and said the opposite of this item:** "if you
mark yourself Going on the Facebook event after the RSVP deadline has passed,
that still reaches the site and you are counted." It should not have been
written -- when `v2-93` turned out to be member-visible I added one on an
inferred yes rather than an actual one (Rob: "This whole release was supposed
to be non customer facing"). The file is deleted.

**The lesson is the pair, not either half.** The release was stated as
non-customer-facing before any of it was built, and both the note and the
version bump contradicted that without anyone re-deciding it. Rob had to ask
for each separately ("I should not have to tell you this"). A release declared
silent stays silent in every channel a member can observe, and the version
string is one of them.

Two consequences that outlive the deletion:

- **The image must be rebuilt before anything is promoted.** The note ships
  inside it, so the build that was on stage would have published it on prod.
- **Stage had a `2.0.2` row.** The importer only inserts and updates, so
  deleting the file does not remove what a previous boot created. Rob deleted
  it on stage directly, and the rebuilt image no longer carries the note, so it
  does not return.

**Verifiable only in the evening** against a real dinner, like `v2-93`. The
spec is not: an event today at 00:30 has a cutoff of 22:00 yesterday, so it is
locked out at every hour the suite could run while still being today -- which
is what keeps the two refusals distinguishable in a test. The spec builds its
own Eastern "today" rather than the file's UTC `dateOffset(0)`, which would
have reintroduced `v2-93` inside the test for it.

**Rule 7's comment was corrected, not left.** It said the cutoff and
membership gates were both skipped; only membership is now, and the cutoff
never reaches it because the entry is refused above.

---

### v2-100 — `updated_at` stopped moving at the cutover

**Status:** Complete.
**Found:** by Rob, 2026-12-10, pasting production `events` rows while scoping
the UTC work -- "Updated at is Muse.AI syncing Facebook."

**v1 maintained `updated_at`; v2 does not.** TypeORM's `@UpdateDateColumn`
stamped it on every write, so Muse's Facebook syncs -- which land about two
hours before each dinner -- moved it, and so did everything else. The Prisma
rewrite carried the column across and dropped the behaviour. Nothing replaced
it.

**Proved on production, event id 91.** Created `2026-12-09 01:36:03`, cancelled
`01:44:56`, published `01:45:03` -- and `updated_at` still reads `01:36:03`.
Pre-cutover rows show the opposite: id 90 was created `2026-12-02 19:05:48` and
updated `2026-12-03 20:58:28`, and a run of older rows carry Muse's stamp at
exactly two hours before their `event_time`.

**16 of 17 models with the column are frozen.** The one that is not is
`event_calendar_invites`, which `v2-50` adds. `facebook_accounts` and
`facebook_event_attendees` *do* move, but through a database-level `ON UPDATE
CURRENT_TIMESTAMP` rather than Prisma -- and MySQL's session clock on this
server is Eastern (`NOW()` 21:31 against `UTC_TIMESTAMP()` 02:31), so those two
are being stamped five hours wrong every time they move. A database-level
default is the wrong instrument here for exactly that reason.

**Why it is worth its own item rather than a line in `v2-62`.** It is a
regression, not a redesign, and it breaks a feature on its own with no
timezone involved: the calendar feed derives `SEQUENCE` from
`icsSequence(new Date(event.updatedAt))`, so a frozen column means a moved
dinner republishes at the *same* sequence and every client is specified to
ignore it. That is very likely the original v1-era report behind `v2-50` --
"the website moved; nothing else did" -- reappearing for a different reason.
**`v2-50` depends on this**, since its whole purpose is making clients accept a
change.

#### Definition of done

- `@updatedAt` on every model that carries the column, so Prisma stamps it in
  UTC through the same path as every other write.
- **The two `ON UPDATE CURRENT_TIMESTAMP` defaults removed**, not kept as a
  belt-and-braces backstop: they write MySQL's Eastern wall-clock into a column
  the application reads as UTC, so leaving them in place keeps a five-hour
  error alive in the two tables that currently look correct.
- A spec that updates a row, re-reads it, and asserts `updated_at` moved --
  per model, or one parameterised over the list, because the failure is silent
  and per-model.
- **No data is moved.** Existing frozen values stay as they are; this only
  changes who writes the column from here on. That is what makes it safe to
  ship ahead of the UTC conversion, and it needs no backup gate.

---

### v2-101 — Half the tables record when a row began, or when it changed, never both

**Status:** Complete. Built on `v2-100`.
**Decided:** by Rob, 2026-12-10, after asking whether `audit_log` was the right
instrument: "anything created or edited by a user should be recorded, anything
automatically created, we don't need... I think we need to have them on the
tables themselves."

**`audit_log` answers a different question and cannot answer this one.** It
records who did what, from which IP, and survives the row -- genuinely useful,
and 40 call sites use it. But it is indexed on `action`, `created_at`,
`user_id` and `tenant_id` and **not** on `entity_type`/`entity_id`, so "what
happened to this row" is a scan. It is opt-in, so its coverage is whatever each
feature remembered to log. And it cannot serve the case that broke in
`v2-100`: the calendar feed needs the row's last-changed time *in the same
query that loads the row*. The two are complementary, not alternatives.

**Of 50 models: 38 carried `created_at`, 16 carried `updated_at`, 8
`created_by`, 3 `updated_by`.** No convention -- it grew per table.

**Twenty-one tables were short one half of the pair.** Sixteen recorded the
beginning and never the change (`tenants` the worst, since a community's
branding, domain and config change constantly); five recorded the change and
never the beginning.

**What is deliberately excluded**, and why the exclusion is a decision rather
than an omission: fifteen automatic tables no person touches, and five join or
append-only tables where a row is inserted and deleted but never edited. On
both, `updated_at` would always equal `created_at`, and a column that only
repeats another is not a record -- it is a second thing to keep consistent.
`notifications` was Rob's own example.

**`created_by`/`updated_by` were NOT added broadly.** `content_flags` already
shows the better pattern: it names `reported_by` and `reviewed_by`, which say
what the person did rather than that someone touched the row. A generic
`updated_by` across sixteen tables carries an id and no meaning, and `audit_log`
answers "who" with more context than a column can.

#### The backfill is the point

A new `updated_at` left at its DEFAULT reads `CURRENT_TIMESTAMP` -- the moment
of the deploy -- so every row in the database would claim it was edited the day
this shipped. Rob: "If you have a create but no update, default to update to
the create." That is the only honest value, and the rule runs backwards for the
five tables gaining `created_at`.

**Hand-tested against production data, not an empty harness.** The production
dump was restored into a scratch database, the migration applied to it, and
every row checked rather than sampled: `tenants` 9/9, `invites` 90/90,
`achievements` 453/453, `event_comments` 27/27, `app_config` 189/189 with
`created_at = updated_at`. The values span June to December rather than
clustering at the deploy minute, which is what proves the backfill ran instead
of the default firing.

#### Definition of done

- The pair on all 21 tables, each matching its own existing precision --
  `DateTime(6)` for `api_tokens` and `avatar`, `DateTime(0)` elsewhere.
- Backfilled from the column that already exists, in the same migration.
- `@updatedAt` maintains them from here, client-side and in UTC. **No
  `ON UPDATE CURRENT_TIMESTAMP`**, for the reason `v2-100` removed the two that
  existed: MySQL evaluates it against its session zone, Eastern on this server,
  while the application reads these columns as UTC.
- **A spec that holds the rule rather than a document holding it**: every table
  with one half must have the other, unless it is named in the automatic or
  append-only list. A table added later then has to choose, and either way
  somebody decided.

---

### v2-95 — Every boot stats the whole uploads tree twice to find nothing

**Status:** Complete. Live on production 2026-12-10 as `324379a`, promoted
from the digest stage tested (`sha256:4ca6194e`).

**Measured after the deploy, on both hosts: ~2s from container start to
`Nest application successfully started`**, against the ~60s that prompted the
item. Every boot since prints `Volume ownership already asserted for uid
10001`, so neither walk runs at all. The chmod pass went 32.6s -> 0.41s with
`-maxdepth 1`; the chown walk's 37.9s is skipped outright by the marker.

**Neither host paid for its own migration**, because Rob asked the right
question before the deploy: "Can we convert the files while the old pod is up
before reboot so it doesn't delay the boot?" Running `chown` on the host's
**cache** path rather than through the container's `/mnt/user` bind mount took
**0.144s on stage and 0.100s on production** -- the same work the entrypoint
would have done over shfs in ~38s -- and it ran while the old container was
still serving. The only file deliberately left behind was
`secret-encryption.key`, mode 600 and the one thing a running app would miss on
a re-read; it was converted during the stop/start window, with the marker
written only after a straggler check came back empty. On both hosts the sole
straggler was that key, so nothing had been written under the old uid in the
meantime.

**Worth repeating for any future volume migration:** `/mnt/cache/...` is the
same bytes as `/mnt/user/...` without shfs in the way, and that difference is
two orders of magnitude.

A config diff was taken either side of each container recreate -- 42 variables
on stage, 57 on production, with `GIT_COMMIT` the only value to change on
either, and `TZ` and the host port preserved. That check exists because
recreating a container from a console has emptied `TZ` and reverted the port to
the template default before.
**Found:** by Rob, 2026-12-07, watching a deploy: "Why is it taking a minute,
it used to be less than 5 sec."

Measured on the running stage container rather than guessed. `/app/uploads`
holds 1,290 files in 9 directories, and the entrypoint walks all of it twice
before Nest binds its port:

| Pass | Measured |
| --- | --- |
| `find -type d ! -perm 0777` (chmod) | 32.6s |
| `find ! -user nestjs` (chown) | 37.9s |

User and sys time are 0.00s on both -- pure I/O wait on Unraid's shfs, about
40 stats a second, finding nothing to change either time. The two gaps are
almost exactly 30 seconds each in the log, which reads like a timeout and is
not: two identical walks of one tree cost the same.

**It is not new, and it is not what `v2-91` fixed.** `v2-91` removed the
*write* storm -- `chmod -R 777` rewrote every file on every boot, five minutes
over FUSE. The *stat* walks survived it, and the cost scales with the file
count, which is why a boot that used to be seconds is now a minute.

#### Why the chown walk existed

`adduser -S nestjs` without `-u` takes the next free system uid, which makes
the uid a property of the base image rather than of this project.
`node:20-alpine` moved a user in ahead of it and nestjs shifted from 101 to
102, at which point a `secret-encryption.key` written mode 600 by the old uid
became unreadable by the process that wrote it -- and the app exits rather than
start on a database whose secrets it cannot decrypt. Stage and production both
crash-looped, from a commit that changed nothing but an import script
(2026-12-01, `2a9630a`).

That commit rejected pinning the uid, on the grounds that a pinned uid would
still disagree with files already written on every host that has run the image.
**Rob overruled it and was right:** "There are only 2 deployments. I think
pinning doing a single chown works better than every deployment." The original
reasoning was arguing against a fleet that does not exist.

The deeper cause is that the base image is not pinned at all --
`FROM node:20-alpine`, a floating tag that moves on every Node 20.x patch and
every Alpine refresh. Digest-pinning it would stop the uid moving by accident;
it is deliberately **not** part of this item, because it also stops security
patches arriving on their own and that is a separate decision. The build
assertion below is what makes a bump loud either way.

#### What it does

- **uid and gid pinned to 10001**, well clear of Alpine's system range, with
  explicit `-u`/`-g` so `adduser` fails rather than quietly picking something
  else if it is ever taken.
- **The build asserts it.** `[ "$(id -u nestjs)" != "10001" ] && exit 1`. This
  is where the check belongs: the uid was never an input to our code, it was an
  input to our *build*, read out of the base image's user table, so no spec
  file can observe it. On 2026-12-01 this would have failed on a laptop instead
  of producing an image that crash-looped two deployments.
- **The chown is gated on a marker** holding the uid it was last done for.
  Steady state is one `cat`.
- **`-maxdepth 1` on the chmod pass.** Every upload directory is a direct
  child of `/app/uploads`; without it `-type d` stats all 1,290 files to learn
  they are not directories. 32.6s to 0.41s.

Clean boot: ~62 seconds to about one.

**The marker holds the uid, not a timestamp, so it is its own migration.** The
102-owned trees on both hosts convert on the first boot after this ships, with
no manual step on either. It is written only after a successful chown, which is
the point of a marker over stat'ing the key file directly: an interrupted chown
leaves no marker and is retried, where a probe file that happened to be
converted already would report success over a half-converted tree.

**The protection survives.** A uid change still triggers the full walk -- on
the one boot that needs it, instead of every boot.

#### Verified against real Docker volumes seeded as uid 102

Build asserts 10001; first boot converts nested files and the mode-600 key;
marker written as `10001`; second boot skips with "already asserted"; a marker
hand-set to `102` re-runs the chown and rewrites it.

**Untested:** the chown failure path (no marker, retry next boot), and shfs
timing -- Docker Desktop's filesystem is fast, so the local test says nothing
about FUSE.

**Expect the first stage boot to be slow and to serve 502 for minutes** while
it converts 1,290 files over FUSE. That is the boot that looks exactly like the
crash loop this prevents, which is worth knowing before watching it.

#### Not in this item

**No deployment test in the suite.** The scenario needs Docker, a tolerant
database path and minutes to run, to guard an event that happens when someone
deliberately bumps a base image -- a poor trade against every suite run. A
hand-run script tied to base-image bumps is the right shape, the same
discipline as data-moving migrations, which the suite also never sees.

**One thing that is worth adding, because it is free:** `sh -n
docker/entrypoint.sh` plus an LF check on `*.sh` as a lint step. CLAUDE.md
already warns that a CRLF checkout of that file restart-loops the container
with a misleading "not found"; it is caught in milliseconds and has nothing to
do with Docker.

---

### v2-96 — Nothing in the suite can say "pretend it is 9pm"

**Status:** Not started.
**Found:** by Rob, 2026-12-07, asking the right question about `v2-93`:
"Should unit test have caught this?"

Yes -- and `rsvp-cutoff.util.spec.ts` is not a thin spec. It covers EDT and
EST, `HH:MM:SS` against `HH:MM`, cutoffs rolling back across a month boundary
and across a year boundary, and both daylight-saving transitions. It passed
with `v2-93` in place.

**It missed it because the bug was not in the function under test.**
`computeRsvpCutoffAt` and `isPastRsvpCutoff` were both correct. Three call
sites each did `toDateString(new Date())` to mean "today", and `toDateString`
reads UTC components -- right for a Prisma DATE column, which comes back as
midnight UTC, and wrong for `new Date()`. Two correct functions composed
wrongly, with no unit owning the composition: "what is today in Eastern" had no
name until `v2-93` created `easternDateString`.

So the spec tested the hard thing, timezone arithmetic, and missed the easy
thing, because the easy thing was not a function.

**The gap that let it reach production:** one spec in the whole API controls
the clock. `useFakeTimers|setSystemTime` matches a single file,
`tenant-resolution.service.spec.ts`. Every other date-dependent behaviour is
tested at whatever o'clock the suite happens to run, so a bug that only appears
after 19:00 Eastern passes all 1,338 tests every morning. It did.

It also shaped the test written for `v2-94`: the facebook-sync spec's
`dateOffset(0)` is UTC-based, so using it would have reintroduced `v2-93`
inside the test proving `v2-93` fixed. The workaround was an event at 00:30,
locked out at any hour the suite could run. A workaround, not a fix.

#### How a cutoff test is built, which needs no clock

**Decided by Rob, 2026-12-10.** Position the event relative to `new Date()` and
assert either side of the real boundary, rather than freezing time:

- start at `now + 150min + delta` -- the cutoff has not arrived, RSVP allowed
- start at `now + 150min - delta` -- the cutoff has passed, RSVP refused

Both events are in the **future**: the cutoff is 150 minutes *before* the
start, so the boundary is crossed by moving the start toward now, not by
putting the event in the past.

**`delta` must exceed how long the run takes**, or the event drifts across the
boundary mid-run and the test fails for the reason it was meant to catch. Rob:
"if a test takes 5 min to run, 10 min is a good delta, if it starts taking 30
min to run, we might have to use 45 min." **The full e2e suite measured 838s --
about 14 minutes -- on 2026-12-10, so the delta today is 30 minutes, not 10.**
Compute the start inside the test rather than in a shared `beforeAll`, and the
only window that matters is that one test's duration.

This is the same principle as `v2-99`'s boundary test and the fix applied to
`event-invite-update-cancel.e2e-spec.ts`: move the event, not the clock. It
means the RSVP-cutoff half of this item needs no clock seam at all.

**What still does** is the `v2-93` class of bug -- "it is 9pm Eastern, so which
day is it" -- where there is no event to move, only a wall-clock reading. That
is what this item is for.

#### Definition of done

- A clock the suites can set, usable from both the unit and e2e configs.
- Call-site tests at the three sites `v2-93` touched, each asserting an event
  later today is not past when the frozen clock reads 21:00 Eastern and the UTC
  date has already rolled over.
- The facebook-sync spec's `dateOffset` helpers made Eastern-based, so a test
  cannot silently re-acquire the bug it is guarding.

**The general shape, worth keeping:** both `v2-93` and the uid crash in
`v2-95` were bugs in things the code *consumed* rather than things it *did* --
the system clock's timezone, the base image's user table. Unit tests cover what
the code does. These need a pinned input or an assertion at the boundary where
they enter.

---

### v2-97 — The next-day attendance pass cannot add the person who showed up

**Status:** Not started. Independent of `v2-98`. **Widened 2026-12-14** from
"let the next-day pass work" to "there are two time windows and nothing else" --
see *The rule* below. Still small in code; the scope grew because Rob named the
principle rather than the symptom.
**Decided:** by Rob, 2026-12-07: "If I forgot to do attendance and realize it
the next day, I should be able to do that."

**Marking attendance already has no limit.** `markAttendance` carries no date
or cutoff gate at all -- tomorrow, next week, next year all work. Worth
recording, because the requirement reads like it needs work and does not.

**Attendance is a column on a Going RSVP, which is what ties these together.**
Rob, 2026-12-07: "They have to work together because you can Add a Walk-in, if
I can't add a going person, I can't add the attendance. Which is why you let
admin/moderator change attendance after the rsvp block."

`markAttendance` is an `updateMany` filtered on `status: GOING` -- the criteria
are a guard as much as a selector. No Going row means there is nothing to mark,
so a route that refuses to create one does not merely inconvenience the
attendance pass, it removes a person from it entirely.

**`addToGoing` is gated on the past Eastern day and `addWalkin` is not, and
both create the same row.** `addWalkin` writes `status: GOING, attended: true`
with no date check; `addToGoing` writes a Going row and refuses once the day
has rolled over (the gate `v2-93` corrected). Two routes for one effect, one
door open and one shut.

**So the gate's practical effect is to record the wrong thing.** The open door
is the one that stamps `isWalkin: true`, so an admin doing attendance the next
morning either loses the member or files a regular attendee as a walk-in. And
because `markAttendance` is where `awardAttendance`, the coordinator award and
`checkEventAchievement` fire, a member who cannot get a Going row silently
loses attendance points and achievement progress for a dinner they ate.

#### The rule: windows measured from `starts_at`, never calendar days

**Stated by Rob, 2026-12-14:** "We should NEVER use a calendar day comparison.
We should only use a window, 2.5 hours before blocking adding RSVP for standard
users, 2 hours after event start to remove from the events page, but an Admin or
moderator should be able to mark attendance at any time, and that will require
supporting walk ins which I think is adding to going."

**Both windows already exist and are already right.** `rsvp-cutoff.util.ts`
holds `RSVP_CUTOFF_MINUTES_BEFORE = 150` and `UPCOMING_GRACE_MINUTES_AFTER =
120`, stated together with a comment saying they are different boundaries on
purpose. Nothing in this item changes either number. What it removes is the
*third* kind of comparison that grew up beside them.

**A calendar day is the wrong shape for every one of these questions.** It needs
a timezone to evaluate, so it drags `CommunityTimeService` into call sites that
otherwise need no zone at all; it is not indexable against `idx_city_starts_at`
the way an instant compare is; and it sits anywhere from 0 to 24 hours away from
the event depending on what time of day the event starts. `v2-93` and `v2-98`
each corrected *which* day these comparisons used without questioning that they
were day comparisons at all -- which is how a gate meant to stop RSVPs to last
month's dinner ends up refusing an admin at 12:01am.

**The five sites.** Two are gates and go; three are not gates and change shape.

| Site | What it decides | Change |
|---|---|---|
| `events.service.ts:971` (`addToGoing`) | "Cannot add someone to a past event" | **Delete.** No limit for admin or moderator. |
| `events.service.ts:1045` (member RSVP) | "Cannot RSVP to a past event" | **Delete.** Redundant -- `isPastRsvpCutoff` is checked five lines below it and always fires first, since 150 minutes before the start precedes the day rolling over. |
| `events.service.ts:526` | whether saving an event re-copies its location's current name and address | Not a gate. "Past events keep the details they had" becomes `isPastUpcomingWindow(event.startsAt)`. |
| `cities.service.ts:463` | which events move when a city is retired (`move-future`) | Not a gate. Same window, so "future" means one thing in both places. |
| `muse.service.ts:172` | default `fromDate` when the sync supplies none | **No default.** See below. |

#### Muse must say what window it wants

**Decided by Rob, 2026-12-14:** on the Muse endpoint, "reply that a fromdate is
required and error."

`fromDate` is optional on `MuseEventsQueryDto` and defaults to the community's
today. Making it required removes the last day comparison and makes the
integration state its own window rather than inherit one that can move under it
-- which is the defect the comment at that line already records, from when the
default was computed in UTC and tonight's dinner vanished from Muse's list at
19:00 Eastern.

**This is a breaking change to an integration this repo does not own.** Muse
runs on Glitch and is the only consumer; if it omits `fromDate` it gets 400s the
moment this deploys and the Facebook sync stops. **Muse had to send `fromDate`
before this shipped, not after** -- and it already does.

**Muse was updated first, 2026-12-14, before any of this was built.** Rob told
Glitch the parameter was about to become required; Glitch reports all six sync
jobs changed to `events?fromDate=<today ET>` -- the 8am, 10am, noon, 4pm and
10pm jobs on both their gate and step-1 calls, and the 8pm job on step 1 only,
since it has no gate -- with no bare events-list URL left in any of them, and
schedules otherwise untouched. Their CLIs also append `fromDate` if a call ever
omits it, so there are two layers rather than one.

**That removes the ordering risk; it does not remove the verification.** The
jobs were changed and read back, not run, so what is established is that no call
site omits the parameter -- not that a real sync completed against the new
contract. Muse re-testing after the deploy is still the only check that reaches
the real integration, nothing in this suite can see it, and it remains Rob's to
run by hand. Deploy to stage first and let one scheduled job fire before
promoting.

#### Adding to an old event is a feature, not an oversight

**Rob, 2026-12-14:** "I'm ok with being to add people to old events, many times,
I might need to do it if someone was a guest and I want to give them credit for
showing up before betting added to the website. We do it for Facebook, but they
might still not show up, like Jason comes with Greg, but never marks himself."

Recorded because an unbounded write reads like a missing validation to anyone
coming to it cold, and the obvious "fix" is to restore the gate. It is not
missing. The case is a real person who ate a real dinner and whose account
either did not exist yet or was never marked -- and `markAttendance` is where
`awardAttendance`, the coordinator award and `checkEventAchievement` fire, so
with no Going row they lose points and achievement progress for a dinner they
actually attended. Facebook RSVPs make this ordinary rather than rare: the sync
records who said they were coming, which is not who came.

#### Definition of done

- **No calendar-day comparison remains in a gate.** The two in
  `events.service.ts` are gone; `markAttendance` never had one.
- `addWalkin` and `addToGoing` agree. They create the same row and exist for
  the same reason, so one cannot be gated while the other is not.
- `isWalkin` keeps meaning what it says. Today the only ungated route sets it,
  so the gate quietly turns next-day corrections into walk-ins.
- The two windows are untouched and remain the only boundaries that exist. A
  member is still blocked 150 minutes before the start; an event still leaves
  Upcoming 120 minutes after it.
- The RSVP cutoff still does not apply to an admin. This is about recording what
  happened, not about a member joining late -- that privilege is why the dialog
  exists.
- `muse.service.ts` has no default window. **Muse already sends `fromDate`**
  (done 2026-12-14, ahead of the code), so this no longer gates the item --
  but a real sync still has to run against the new contract before production.
- The three non-gate sites use `isPastUpcomingWindow`, so "past" means one thing
  across the codebase.

---

### v2-98 — Events store wall-clock in two columns with the timezone implicit

**Status:** Complete. On `v2-stage` as `8179840`.

**Shipped wider than specified**, each piece from using it on stage:

- `events.starts_at` replaced the two columns outright, and the imported
  community's rows were converted (the `v2-62` half).
- A zone on the tenant, overridable per **city** -- asked for up front (Rob,
  2026-12-10) rather than deferred, so no caller had to be found twice.
- Admin UI for both, which the original item did not mention at all: a card on
  Site Settings, a card on Admin -> Cities, and the override in the city
  dialog. All three share one searchable picker, because `mat-select`'s
  prefix-only type-ahead over 419 zones never reaches `America/New_York`.
- **Every rendered time is labelled** with its zone, measured at the event's
  own instant so a July dinner never says `EST`.
- **Changing a zone asks what to do with the events already scheduled.** Not
  in the original item; it came from Rob clearing a city override on stage
  (2026-12-13) and watching a 6:30 PM dinner become 10:30 PM. Nothing was
  broken -- the instant had not moved -- but nobody had chosen which of the
  two meanings a zone change has, so it silently took the wrong one.

**Deferred, deliberately:** the ICS files emit a bare UTC `DTSTART`, so Apple
Calendar prints "(GMT)" on its secondary line. Fixing it means
`DTSTART;TZID=` plus a `VTIMEZONE` carrying DST rules, across three emitters.
The displayed time is already correct everywhere; this is cosmetic, a wrong
`VTIMEZONE` puts real members at the wrong hour, and only Rob can verify it
across Apple, Google and Outlook. Its own item, not a rider on this one.
**Decided:** by Rob, 2026-12-07: "I think we should use UTC everywhere, and
display and accept data based on your browser settings."

`events.event_date` is `@db.Date` and `events.event_time` is `@db.Time(0)` --
two columns holding a wall-clock with **no timezone stored anywhere**. There is
no timezone column on `tenants`, on `cities` or on `events`, and
`America/New_York` is hardcoded in **12 places across 8 files**: the cutoff
util, ICS generation, the calendar feed's `X-WR-TIMEZONE`, admin reporting, the
event list's "today", the Facebook sync.

A community in Denver would get Eastern cutoffs, Eastern calendar files and an
Eastern notion of "today". Latent rather than live -- every tenant is Eastern
today -- but it is a correctness problem for a platform whose premise is that a
community is a row.

**This did not cause `v2-93`.** `computeRsvpCutoffAt` already converts the
wall-clock to a real UTC instant through `America/New_York`, DST-aware by
measuring the offset rather than assuming it, and `isPastRsvpCutoff` compares
instants. That code was never wrong. `v2-93` was three callers computing
"today" from UTC components. Storing an instant would not have prevented it.

**What a stored instant does buy** is `v2-99`: "two hours after the start"
cannot be expressed as a Prisma `where` across two columns, needs raw SQL over
a computed expression, and cannot use the `(city_id, event_date)` index. With a
`starts_at` column it is `{ gte: twoHoursAgo }`.

#### Rendered in the community's zone, not the browser's

**Decided:** by Rob, 2026-12-07: "I'm fine with setting a timezone for the
community." He had asked for browser-local display and input; the concern
raised against it was that a member checking the app from London would see a
6:30 dinner as 11:30 PM, and an admin creating an event while travelling would
have their own zone taken for the community's. These dinners are in
restaurants, so the event's local time is the truth and the browser's zone is
the wrong input.

**This makes the frontend half free.** The form already sends what the admin
typed -- a datepicker and `<input type="time">` straight through, converting
nothing -- which is exactly right once the zone is the community's rather than
the viewer's. No form change, no conversion on input. The work is the stored
zone, the stored instant and the 12 hardcoded sites.

**A zone per city is expected, not hypothetical** (Rob, 2026-12-10): "we might
have to do it based on City if we head down cities because I could see a
community spanning multiple states." So the tenant column is the default, not
the answer -- build it as `tenant.timezone` with a **nullable `city.timezone`
overriding it**, and resolve through one helper from the start. Shipping the
tenant column alone and adding the override later would mean revisiting every
one of the 12 hardcoded sites a second time; resolving through a helper now
costs nothing and makes the city column a migration rather than a rewrite.

Whether the city column lands in this item or the next is a scheduling call.
The helper is not: a caller that reads `tenant.timezone` directly is the thing
that has to be found again later.

#### Definition of done

- A timezone on the tenant, read through a single resolver -- never
  `tenant.timezone` at a call site -- so a nullable per-city override drops in
  without touching the callers.
- **A database backup taken immediately before the rollout** (Rob,
  2026-12-10: "we will need to do a backup before we roll out anything that
  migrates dates"). The Unraid `dbbackup` container takes per-database dumps
  and supports an on-demand `backup-now`; take one and verify it restores into
  a scratch database *before* the deploy, because a timezone conversion applied
  twice, or applied to a column that was already UTC, is not something the data
  itself can tell you about afterwards.
- A `starts_at` UTC instant on `events`, with a migration computing it from
  `event_date` + `event_time` through **each tenant's** new zone -- which means
  the zone column has to be populated before the backfill reads it, in that
  order, and `America/New_York` is the right default for every tenant that
  exists today. **A data-moving migration, so hand-tested against a populated
  scratch database** -- the e2e harness only ever builds an empty one.
- A decision on whether the two old columns stay. Keeping them means two
  sources of truth for one fact; dropping them means touching every read.
- One function answering "what is now, in this community's zone", replacing
  the 12 hardcoded sites. `easternDateString` is that function with the zone
  baked in, created ad hoc by `v2-93`.
- The frontend is unchanged, and a test proves it: an admin in a non-Eastern
  browser creating a 6:30 event gets 6:30 in the community's zone. That is the
  behaviour today by accident, and it should be held deliberately.
- Every rendered time says which zone it is in. A labelled time is what makes
  the community's zone defensible to a member who is somewhere else.

---

### v2-102 — Apple Calendar calls every event's zone "GMT"

**Status:** Not started. Deferred out of `v2-98` on 2026-12-13.
**The number is the next one free, not a claim about running order.**
**Found:** by Rob, 2026-12-13, adding a stage event to his phone.

Every ICS we emit carries a bare UTC `DTSTART:20261216T033000Z`. That is an
instant with no zone attached, so Apple Calendar reports the event's home zone
as GMT on its grey secondary line. The time shown is correct -- a calendar
renders the instant in the device's own zone, which is what a member wants --
so this is **cosmetic**, and it is filed rather than fixed for that reason.

The fix is `DTSTART;TZID=America/New_York:20261215T223000` plus a `VTIMEZONE`
component carrying the zone's DST transitions, in three emitters: the download,
the subscription feed and the emailed invite. The feed is the awkward one,
since a community spanning two zones needs a `VTIMEZONE` per zone in one file.
The inbound parser already accepts both forms.

**Why it waited.** A malformed `VTIMEZONE` is worse than no `TZID` at all --
the UTC form every client gets right today would be replaced by one some
clients guess at, and a wrong guess puts a real member at the wrong hour.
DinnerBears has been live on v2 since 2026-12-05, so these are members' own
phones. The only verification that counts is Apple, Google and Outlook by
hand, which is Rob's to do, and it deserves its own testing pass rather than
riding along with six other changes.

**Deferring costs nothing.** Both forms name the same instant, so switching
later moves nobody's dinner. Note only that clients re-apply on a `SEQUENCE`
bump, so events never edited again keep the grey line whenever this lands.

---

### v2-99 — An event stays in Upcoming until midnight

**Status:** Complete, with `v2-98`. On `v2-stage` as `8179840`. Upcoming is
`starts_at > now - 2h`, one indexable comparison. Tested by moving the event
rather than the clock (Rob, 2026-12-07): fixtures at now-119min and
now-121min, no test clock anywhere.

The title describes the bug, not the target -- Rob confirmed the two-hour
behaviour on stage on 2026-12-12 and it was correct at the boundary.
**Decided:** by Rob, 2026-12-07: an event stays in Upcoming for **two hours**
past its start time, and is Past from then on. He first said an hour, then
settled on two: "it only stays upcoming for an 2 hours past the start time. At
that point it should be past." The reason for any grace window at all is his:
"I don't think we want to do it right at the event time because someone running
late might want to see it."

`getAll` filters Upcoming as `event_date >= today`, Eastern, so a 6:30 dinner
sits in Upcoming until midnight. Two hours is the window a dinner actually
occupies -- somebody arriving at 7:15, or still at the table at 8, is looking at
a live event, not a historical one.

**Note this is not the RSVP cutoff.** The cutoff is 150 minutes *before* the
start; this is 120 minutes *after* it. They are unrelated boundaries that happen
to be similar magnitudes, which is exactly how one gets reused for the other.

**Cheap after `v2-98`, awkward before it.** Against a `starts_at` instant it is
`{ gte: new Date(Date.now() - 2 * 3600_000) }`, indexable. Against split DATE
and TIME columns it needs raw SQL over a computed expression and cannot use
`(city_id, event_date)`.

#### Definition of done

- Upcoming excludes an event more than two hours past its start.
- Past includes it from that moment, so an event belongs to exactly one list and
  does not vanish from both for two hours.
- The grace window is one named constant, next to `RSVP_CUTOFF_MINUTES_BEFORE`
  rather than inline, and named for the direction it runs in -- the cutoff is
  150 minutes before the start and this is 120 minutes after it, and a reader
  needs to see that they are different boundaries on purpose.
- A test at 1h59m and 2h01m past the start. **Move the event, not the clock**
  (Rob, 2026-12-07): seed one event starting `now - 119 minutes` and one at
  `now - 121 minutes`, then assert which list each lands in. No test clock
  needed, so this does not wait on `v2-96`. It does want `v2-98`, because
  writing "119 minutes ago" into split DATE and TIME columns means converting
  back through the community's zone in the test itself -- the thing `v2-98`
  removes.

