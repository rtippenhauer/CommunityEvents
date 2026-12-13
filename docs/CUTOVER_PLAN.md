# Cutover plan — DinnerBears onto CommunityEvents

**Status:** Draft, 2026-10-01. The plan for retiring the single v1 DinnerBears
deployment and running it as one tenant of this one. (This said "the two v1
deployments ... as tenants" until 2026-10-14 — a survivor of the two-deployments
error corrected in CLAUDE.md. v1 is one production deployment, one production
database, two cities, and becomes one tenant; its stage deployment is a second
environment, as v2 has.)

**Five items stand between here and a live DinnerBears**; everything else in
`V2_PHASES.md` does not. (This used to state totals — "sixteen open items,
eleven of them off the path" — and was six items stale within a day of
`REQ-JOURNAL-01` landing. Count the list, do not trust a number written here:
the same rule CLAUDE.md already adopted for v1's bugfixes.) This document is the
five, why each is required, and what the cutover itself involves — which is
mostly not code.

---

## Read this first — the rehearsal checklist (2026-12-01)

Target: **production cutover the weekend of 2026-12-05**, one full stage
rehearsal before it. Moved off Wednesday on 2026-12-01 — the dinner is
Wednesday, and two latent defects surfaced in one evening of real use (see
"What the first attempt found"), neither of which any test suite had caught.
This section is the running order and what is still unproven. Detail for each
item is further down; this is the part that is easy to lose.

**Both deployments run `379c357`** (digest
`sha256:94a08b9ba1b52601d352d5a3351d4f72003c146815a5a51b3bd68a2d6520883d`,
stage and prod identical), and the data import has been **run live on both**:
production tenant **#9**, stage tenant **#43**, 0 validation errors each.

**`--preserve-event-ids` is proven against production data.** Measured after
the live run:

```
v1_events=36  ids_matched=36  content_matched=36  lo=1  hi=89
```

`hi = 89` is the result that matters: all 36 dinners kept their own sparse v1
ids rather than being renumbered 1..36. Old `/events/<id>` links resolve, the
262 imported `notifications.action_url` values are correct, and an RSVP reply
carrying v1's `dinnerbears-event-<id>@dinnerbears.com` reaches the right dinner
instead of whichever one now holds that id.

**Nothing is live yet.** DNS and the reverse proxy still point both hosts at v1,
so members are unaffected and v1 remains the live site. What remains is the
cutover itself, not the import.

### What the first attempt found (2026-12-01)

Two defects, both latent, both invisible to 1,866 passing tests, both found
within minutes of real use. Neither was in the feature being shipped.

**1. A rebuild broke stage and production simultaneously.** Both crash-looped
on `This database holds secrets encrypted under key(s) 71c3cef9, but no key is
available`. The key file was present and the volume was mounted — it was
unreadable. `adduser -S nestjs` takes the next free system uid rather than a
pinned one, so the uid belongs to the base image; `node:20-alpine` moved a user
in ahead of it and `nestjs` shifted 101 → 102, orphaning a `600` key file
written by the old uid. The Dockerfile's `chown` runs at build time and can
never reach a bind mount, so it had always been decorative. Fixed in
`docker/entrypoint.sh`, which now re-asserts ownership at boot as root.

**The lesson for cutover day: do not rebuild between the stage rehearsal and
the production import.** Promote the digest that was rehearsed. This is exactly
what `promote-v2-prod.sh` was designed to prevent, and it has now been
demonstrated rather than merely argued — from a commit that touched nothing but
an import script.

**2. The new guard was written in an untestable place and shipped broken.** It
lived in the import script's `main()`, which no test can reach: it passed
typecheck and the whole suite, then threw `No tenant context for events.count`
on first use, because `runUnscoped(reason, () => prisma.events.count())` builds
a lazy Prisma promise inside the context and runs it after the context has
gone. Moved into `runImport`, where the e2e suite covers it. **A precondition
that only exists in a CLI entry point is not covered by anything.**

### Settled since the last rehearsal

**Production event ids are NOT gapless** — measured 2026-12-01:
`lo = 1, hi = 89, n = 36, gapless = 0`. So the AUTO_INCREMENT procedure that
worked on stage **cannot be used on production**: insert order would number 36
dinners 1..36 against real ids spread over 1..89, and ids agree only up to the
first gap. That is the wrong-dinner case, not the dead-link case, because
`parseEventUid` accepts v1's UID format and an RSVP reply would be filed
against whichever dinner now holds that id.

**Fixed in code instead.** `--preserve-event-ids` writes v1's ids unchanged;
see "Preserving v1 event ids" below for the flag, its guard and what replaces
the AUTO_INCREMENT step. **Do not reset AUTO_INCREMENT any more** — MySQL
raises the counter past the highest imported id on its own, and resetting it is
now wrong rather than merely unnecessary.

### The cutover sequence

**To execute it, use `docs/CUTOVER_RUNBOOK.md`** — the copy-pasteable commands,
the SQL with expected values, and the test pass. What follows here is the shape
and the reasoning; the runbook is what you work from on the day.

Traffic moves to v2 **before** the import, deliberately: nothing can then be
written to v1 that the import would miss. The cost is that the outage spans the
import plus the Google and Brevo setup rather than seconds, which for a dinner
club is the right trade. Do it at a dead hour.

| # | Step | Why it is where it is |
|---|---|---|
| 1 | Delete all rows from v2's `events` | `--preserve-event-ids` refuses to run against a non-empty table |
| 2 | Flip NPM to v2 — **outage starts** | No further writes to v1, so nothing is lost |
| 3 | Let v1 run one dispatcher cycle, re-check the queue | Catches whatever a cron queued in the last few minutes |
| 4 | **Stop the v1 app container** | Kills its dispatcher and crons; the import reads the *database*, which stays up |
| 5 | Run the import with `--preserve-event-ids` | |
| 6 | Log in with the **existing v1 password** | `password_hash` is copied; there is nothing to reset |
| 7 | Google OAuth, then Brevo (key + enable) | `tenant_secrets` is not imported; `email_provider_config` is, with the key withheld |
| 8 | Mail self-test, and reply to it | The only thing that proves all five legs |
| 9 | `curl -i -X POST .../api/v1/calendar/rsvp-reply` → **401** | Catches a secret mismatch or a `www` redirect |
| 10 | Confirm v1's queue is clear, then carry on testing | |

**Drain the queue before step 2**, while the site is still live and it costs
nothing. Step 3 only has to mop up. The gate is `due_now = 0` for `pending`:

```sql
SELECT status,
       SUM(send_after IS NULL OR send_after <= NOW()) AS due_now,
       SUM(send_after > NOW())                        AS scheduled_later,
       COUNT(*)                                       AS total
FROM dinnerbears.email_queue
GROUP BY status;
```

Three traps in reading that:

- **`scheduled_later` never drains.** The dispatcher ignores a pending row
  whose `send_after` is in the future, so it holds the total above zero
  permanently. Watch `due_now`, not `COUNT(*)`, and decide what those rows are
  — they die at the import either way.
- **`sending` needs ten minutes, not patience.** `STALE_CLAIM_MS` is 10 min; a
  claimed row only returns to `pending` after that, then waits for the next
  run. A row there may also have been delivered already, so re-sending it can
  double-send.
- **`failed` and `cancelled` are terminal.** Never retried, so v1 would not
  have sent them either. Ignore them.
- **Do not disable v1's email to stop new mail.** That stops the dispatcher, so
  pending rows can never reach `sent` and the gate can never be met. Stopping
  the container (step 4) does everything disabling was for, without the
  deadlock.

The queries above are written from **v2's** schema. v1 is a separate codebase
and may have no `sending` state or no `send_after` at all — run it against
`dinnerbears` early and adapt it, not at 9pm Wednesday.

### Still unproven, in priority order

1. **The queue drain and the container stop.** Steps 2–4 have never been
   exercised. The claim that the import needs only the database — not the v1
   app — is reasoned from `SourceReader` opening its own `mysql2` connection,
   and has not been watched to work.
2. **Old invite links, end to end.** The id arithmetic is now settled (see
   above), so this is down to confirming the route and the render rather than
   the data: click a real link in a real old email and land on the right
   dinner. It failed with "Event not found" before ids were preserved.
3. **Login after an import**, on the preserved hostname, with the imported v1
   password rather than one reset by hand — that is what retires the old
   "change the admin password" step.
4. **Announcement push** shows the brand name, not the placeholder (`124a375`).
5. **Host-bound items, all re-entered fresh:** mail self-test round trip, the
   401 curl, Google OAuth by all three paths (fresh sign-in,
   connect-while-signed-in, already-linked), push to an imported subscription,
   calendar feed on a device.

### Known defects — decide, do not fix

- **`v2-53`, duplicate calendar entries.** Outbound UIDs use the v2 format, so
  a member's existing invite entry is not updated: they get a second one
  beside it. Worth seeing on a real phone so you know what members will see.
  It is also why invites should **not** be re-sent at go-live — a resend
  duplicates every upcoming event on every member's phone and fixes nothing,
  since the reply path does not depend on it.
- **`v2-54`, the email log does not survive the import.** Confirm you accept
  losing v1's send history; the import is not re-runnable once prod is live.

### Production prerequisites

- A genuinely **read-only** MySQL user. `SourceReader.open` proves it against
  the server, so a write-capable credential hard-fails the import.
- `CLOUDFLARE_EMAIL_SECRET` on the v2 prod container **matching the Worker's**.
  A mismatch 401s, and the Worker discards the mail with no bounce and nothing
  in the app log.
- **No Cloudflare change is required at go-live.** v2 prod stamps
  `calendar@dinnerbears.com` as the invite ORGANIZER — the tenant's own
  `mail_domain`, with the `calendar` local part because `APP_URL` is not a
  stage host — which is the address the existing rule already routes. Moving
  both addresses onto `communityevents_calendar` is still worth doing, because
  that Worker has no hardcoded fallback host; it is tidiness, not a blocker.
- `LEGAL_ENTITY_NAME` is deployment-wide and currently `Dinnerbear.Com LLC`.
  Correct for DinnerBears, wrong for every other community on the deployment.
  Not a blocker; go-live is when it becomes visible.
- **A working shell that is not the Unraid web terminal.** It still closes
  immediately (the nginx/nchan crash loop). Confirm SSH before Wednesday — the
  console button will not be there if it is needed mid-cutover.

---

## Why this is now urgent rather than eventual

This repo forked from v1 at Phase 38 / v1.5.1 on **2026-08-08**. Since then v1
has shipped:

| | |
|---|---|
| **Phase 39** — Muse API + Facebook RSVP sync (v1.6.0, 2026-09-29) | four tables, a token system, a bearer guard, a fourteen-rule sync engine, 35 e2e tests, three UI surfaces |
| **Five bugfixes** (v1.6.1 → v1.6.3) | see `v2-33`; all "No DB changes" |

**v1's `docs/PORT_TO_COMMUNITYEVENTS.md` is the authoritative list and this
document deliberately no longer restates it.** It did, and that is exactly what
rotted: the table above read "three bugfixes (v1.6.1)" until 2026-10-14, by
which point v1 was at **v1.6.3** and two more fixes existed that nothing in this
repo mentioned. A duplicated list goes stale silently every time a v1 bugfix
lands, while a version number goes stale *visibly*.

So the check is a version comparison, not a reading: **this document was last
reconciled against v1 v1.6.4.** If v1's `package.json` is ahead of that, the
delta is in its port doc and has not been recorded here yet.

**1.6.4 travelled the other way, which is the first time that has happened.**
The calendar `SEQUENCE` wrap was found *here*, during `v2-24`'s stage pass, and
was a live defect in both repos — `SEQUENCE` was taken `% 999999` and returned
to zero every 11d 13h 46m 39s, after which an invite for an event the member
had already seen carried a lower number and was discarded in silence. It was
fixed in v1 first (PR #49) and ported back, rather than fixed here and left
broken for the members v1 is currently serving, which is the right order
whenever a defect this repo finds also affects the live deployment. So a v1
version being ahead does not by itself mean this repo is behind — check which
direction the fix travelled.

**The port list was growing faster than it was shrinking.** Two decisions on
2026-10-01 stop that:

- **v1 takes no new phases.** Phase 40 (Ban Records) moved here as `v2-30`
  before any v1 code existed, so it cost nothing. Bugfixes may still land in
  v1 — all three in 1.6.1 are "No DB changes" and a paragraph each — but a
  phase is weeks of porting.
- **The *phase* list is closed.** Phase 39 is the last one to port, and nothing
  further will be added. This was previously written as "the drift list is final
  at four entries", which contradicted the line directly above it — bugfixes
  were always allowed to keep landing, so the list necessarily grows. What is
  frozen is the expensive half: a phase is weeks of porting, a bugfix is a
  paragraph.

That is what makes a cutover plan possible at all. Without the freeze there is
no fixed target to aim at.

---

## What "lift and shift" requires, measured (2026-10-14)

Rob's framing: **import as much as possible**. That is a sharper test than
"does DinnerBears have it today?", because it asks whether v2 has somewhere to
*put* every row v1 holds — a question with a checkable answer.

Comparing v1's 41 entities against v2's 45 Prisma models, **exactly four tables
exist in v1 with no home in v2**:

| v1 table | Comes with |
|---|---|
| `api_tokens` | `v2-29` (Phase 39 — Muse bearer tokens) |
| `event_facebook_links` | `v2-29` |
| `facebook_accounts` | `v2-29` ("a Facebook profile seen on a synced Going list") |
| `facebook_event_attendees` | `v2-29` |

**All four are Phase 39.** Nothing else in v1 lacks a destination, so the
schema answer to "can we lift and shift" is: yes, once `v2-29` lands. The eight
models v2 has and v1 does not (`tenants`, the demo tables, `system_reports`,
`tenant_secrets`, `oauth_handoffs`, `email_log_views`, `release_feedback`,
`demo_requests`) are all v2-native with nothing to import.

So the pre-migration list is **three items, one of which is not a port**:

1. **`v2-33`** — v1's five bugfixes.
2. **`v2-29`** — Phase 39. Closes the entire table gap above.
3. **`v2-24`** — cities. **The non-port item**, and the one easy to forget: v1's
   `cities` holds both rows with a globally-unique `subdomain`, v2's `cities` is
   not tenant-scoped at all, and the import writes `user_city_preferences`,
   which this item creates. It also closes a live cross-tenant write hole.

Then `v2-25` (the import) and the production deployment. The dispatcher claim
is done and awaiting merge.

### Two decisions from Rob, 2026-10-14

**New members default to Cincinnati, and change it in Profile.** This is what
happens today — most members defaulted there — so it is explicitly *not* new
work: `resolveCityId` already falls back to the first city by name, and the
Profile → Settings picker already exists. It removes the "deliberate mechanism"
wording from `v2-24`'s definition of done rather than adding to it.

**Preserve `users.calendar_token` and `push_subscriptions.endpoint`.** Measured
against the live `dinnerbears` database on 2026-10-14:

| | |
|---|---|
| Members (not deleted) | **62** |
| With a calendar feed subscribed | **26** |
| With a push subscription | **3** |

**26 of 62 is 42% of the community, so this is a requirement rather than a
nice-to-have.** `calendar_token` is one column on `users`; carry it with the
rest of the row and every one of those feeds keeps working, because
`www.dinnerbears.com` survives as the tenant's host and the feed URL is
unchanged. Regenerate it and 26 calendars stop refreshing with no error shown
to anyone.

The 62 is worth knowing on its own: this is a small community. The import is
small and fast, a dry run is cheap to repeat, and contacting affected members
individually is realistic if anything does go wrong.

**Push needs something the import cannot do by itself**, and it is **settled**:
production adopts v1's VAPID keypair. A subscription is bound to the
`applicationServerKey` it was created with, so fresh keys would invalidate all
three regardless of whether their rows import. One keypair serves every tenant
by design, and production holds no subscriptions yet, so adopting v1's breaks
nothing. Details and the exact variables are in the production-deployment
section above.

### Release notes are one shared list, so they are not tenant data

Rob, 2026-10-14: "we only have 1 list of release notes." Correct, and it
changes where the import of them belongs. `releases` is a **global** table in
v2 — one list per deployment, shared by every community, which is exactly why
notes are written with `{{events}}` and `{{points}}` tokens that render per
community.

So importing v1's `releases` rows is a **one-time deployment setup step, not
part of the per-tenant import**. Putting it inside the tenant import would
re-import DinnerBears' release history every time a future customer is
onboarded.

Done that way it is also strictly better than copying the markdown files, and
fixes a defect for free: v1's rows carry their **real `published_at` dates**,
where the file importer stamps `NOW()` on first insert and would give four
backfilled notes the same whole second — the tie recorded against `v2-33`. The
file importer then keeps working as designed, since its `ON DUPLICATE KEY
UPDATE` deliberately refreshes only title and body and leaves `published_at`
alone. `v2-33`'s `{{events}}` substitution is still needed for them to render.

---

## The test for "is this a blocker"

**Does DinnerBears have it today?** If not, going live without it is parity,
not regression, and it belongs after the cutover. That single question moves
most of the open items off the critical path, including the entire
CMS batch, the operator wizard and handbook, and ban records.

It also promotes two things that were not on the backlog as blockers at all:
the email dispatcher's missing claim step, and production deployment.

---

## The fastest route to one codebase (2026-10-14)

Rob's goal, stated plainly: stop maintaining two codebases, as soon as
possible. The ordered list below is what must be *true* at cutover. This
section is what to do about it in which order, which is not the same thing —
the list reads as serial and three parts of it are not.

**Four changes to the obvious order, in descending value:**

**1. Stand up the production deployment early, in parallel with the code
work.** It is step 7 below, which implies last, and it is the step with all the
unknown unknowns: no prod image tag, no prod Unraid template, no prod database,
no `SECRET_ENCRYPTION_KEY` on a mapped volume, and Cloudflare certificate
behaviour that already cost an afternoon on stage during `v2-13`/`v2-14` (the
Universal SSL wildcard covers one label, so a `demo.stage.…` host has no edge
certificate). None of that depends on a single line of `v2-33`, `v2-29`,
`v2-24` or `v2-25`. Doing it while code is in flight converts the riskiest step
from a schedule tail-risk into something already proven — and a prod deployment
with no data is also where the import dry runs should land.

**2. ~~Answer the email-collision question now.~~ WITHDRAWN 2026-10-14 — there
is no collision.** This was listed as the single question most likely to stall
the end of the project: with two source databases, an address holding an account
in both would be two rows that could not coexist under
`@@unique([tenantId, email])`, and a merge rule would be needed for password
hashes, roles, points ledgers and the rest.

There is **one** source database. Email is already unique inside it, nothing
merges, and the whole problem was an artefact of this document's own wrong
premise about how v1 runs. Recorded as withdrawn rather than deleted, because
the reasoning was sound and only the fact underneath it was false — and because
a planning document that quietly loses its scariest item teaches nobody anything.

**What to do with the time instead: rehearse the import against
`stage.dinnerbears.com`'s database.** v1 has a stage deployment, which is a
realistic source schema that nobody minds breaking — a far better dry-run
target than a copy of production, and available now rather than at the end.

**3. `v2-33` before `v2-29`.** Both are ports and neither depends on the other,
but `v2-33` is five paragraph-sized fixes with no schema changes against
`v2-29`'s four tables, token system and fourteen-rule sync engine. It also
unblocks the release-note import below, and it is the kind of work that reveals
how far v2 has drifted from v1 before that question is asked on something large.

**4. Treat the release notes as part of those two items, not as a task.** See
the section below; the files cannot land before the features they describe.

**What genuinely must stay serial:** `v2-24` (cities) before `v2-25` (the
import), because the import switches `feature_cities` on and writes
`user_city_preferences`, which are v2-24 deliverables. And the dispatcher claim
before any of it, which is already done and only wants merging.

---

## The rehearsal sequence (Rob, 2026-10-14)

Stage exists → set up `stage.dinnerbears.com` with a member who has a calendar
feed → migrate → test → test-migrate live `www.dinnerbears.com` data → change
the URL and strip the email credentials → validate → build production →
migrate, smoke test, go live.

**"Change the URL" turned out not to mean moving the host** (Rob, 2026-11-15):
`stage.dinnerbears.com` moves from v1 to a tenant of the stage
CommunityEvents deployment **under the same name**. What changes is which
origin that hostname points at, not the hostname. See "Which host the rehearsal
tenant keeps" below for what that buys and the three jobs it brings with it.

**Creating a calendar subscriber before migrating is the sharp part.** It turns
"did `calendar_token` survive" from a hope into an observation, and 26 of 62
members depend on it. It is the first of nine things that have to exist on the
source before the import runs or their survival cannot be observed at all —
see "The cutover smoke test" below, which also covers why a subscribed feed
breaks in the rehearsal even on a perfect import.

### The step that needs care: "can't email production members"

The intent, in Rob's words: live DinnerBears data running on stage, under a
stage URL, must not be able to email real members. **Its two halves pull in
opposite directions, so the order matters.**

`BrevoService.getEffectiveConfig` resolves a key as
`db?.brevoApiKey || env.apiKey`, where `env` is populated **only if**
`isOnDeploymentDomain(tenantId)` is true — that is, the tenant's domain is the
deployment's or sits under it. So:

- **A tenant on a `dinnerbears.com` host cannot send**, full stop, once its own
  key is cleared. Not on the deployment's domain, so `env` is empty strings and
  there is nothing to fall back to. The guard is a property of the domain.
- **A tenant moved to a `*.stage.communityeventsproject.com` host *gains* the
  ability to send**, because it now sits under the deployment domain and
  inherits stage's env `BREVO_API_KEY`. **Clearing the tenant's own key does not
  help**, because the fallback is what supplies the credential.

So changing the URL to a stage address is the step that *creates* the hazard,
and clearing the tenant's own key does not close it.

**Decided by Rob, 2026-10-14: disable email across the whole stage deployment.**
"It's just a test bed." That is the blunt option and it is the right one here —
it does not depend on which host the rehearsal tenant ends up on, which is the
detail most likely to drift mid-rehearsal.

**Unset both provider keys in stage's env, not just Brevo.** The env fallback
has two copies on the sending path and `BREVO_API_KEY` is only one of them:

- `BREVO_API_KEY` — `BrevoService.getEffectiveConfig`
- `RESEND_API_KEY` — `ResendService`, which carries its own identically-gated
  `|| env` line

Resend is the overflow provider and `resend_overflow_enabled` defaults to
`false`, so it is normally dormant. **The import is what makes that worth
checking:** v1 has its own `email_provider_config`, so a copied row can arrive
with overflow switched **on**, and a dormant provider becomes a live one without
anybody enabling it. Either unset `RESEND_API_KEY` too, or confirm
`resend_overflow_enabled = 0` on the imported row.

(`BrevoWebhookService.register` holds a third copy of the same fallback. It
registers callbacks rather than sending, so it cannot mail a member, but it is
the third place to look if this reasoning is ever revisited.)

**What this costs:** stage cannot test email while the keys are out, which
matters for any later item whose stage pass needs real sends — `v2-9`'s needed
real sends and live inbound webhooks. It is a toggle, not a permanent state:
out while live member data is sitting on stage, back in afterwards.

**Verify rather than assume:** on the imported tenant, Admin → Email should
report no provider available. Queued mail then settles as `BLOCKED` rather than
sending, which is the guard working and not a fault.

---

## The v1 release notes (Rob's ask, 2026-10-14)

**Goal:** members arriving on v2 see the release history they already know,
through `1.6.4` or wherever v1 has got to at cutover.

**It is a four-file copy, and it is not a task of its own.** v2's
`api/release-notes/` holds `1.5.0.md` and `1.5.1.md` — the fork point. v1 holds
those plus `1.6.0`, `1.6.1`, `1.6.2` and `1.6.3`. The files are plain markdown,
`# Title` then body, with no metadata to translate.

**Why it is not a copy you can do today**, and this is the importer's own
design rather than an obstacle to route around. `ReleaseNotesImporterService`
runs on every boot, imports every `.md` in the directory, and **finalized
entries always import as published**. The notes ship inside the image
specifically so that "a note only ever appears once THIS instance is actually
running the code it describes" — its comment says so. Copying `1.6.0.md` now
publishes a note announcing Facebook RSVP sync on a deployment that has no
Muse API.

So each note travels with its feature:

| Note | Lands with | Describes |
|---|---|---|
| `1.6.0.md` | `v2-29` | Phase 39 — Facebook RSVP sync |
| `1.6.1.md` | `v2-33` | three of the five fixes |
| `1.6.2.md` | `v2-33` | the Gmail calendar-reply fix (#45) |
| `1.6.3.md` | `v2-33` | the reservation self-confirm fix (#47) |
| `1.6.4+` | whatever ports it | unknown until cutover |

**Two things block a clean import, both found while checking this:**

**`{{events}}` renders literally.** v1's notes are written with `{{points}}`,
`{{locations}}` and `{{events}}` so one note reads correctly on every instance —
`1.6.0.md` uses `{{events}}` four times in its first paragraph. Substituting
them is fix **#43**, which v2 does not have: only `updates.component.ts` touches
the tokens, so the login splash prints them raw. **The release-note import
therefore depends on `v2-33`**, not merely on the features being present.

**The splash can show the wrong release as newest.** `whats-new.service.ts`
picks the latest with `orderBy: { publishedAt: 'desc' }` and **no `id`
tiebreaker**, `releases.published_at` is `DATETIME(0)` (whole seconds), and the
importer inserts every file in one sequential loop with `VALUES (…, NOW(), …)`.
One note at a time, as every release so far has been, never ties. Four notes
imported on one boot all land in the same second, and which one the splash
calls newest is then whatever the engine returns — plausibly `1.6.1` instead of
`1.6.3`. This is the identical defect `v2-31` fixed in the email log, where
`created_at` is also `DATETIME(0)` and ties made pagination skip and repeat
rows; the fix there was an `id` tiebreaker in `orderBy`, and it is the same fix
here. Recorded as part of `v2-33`. The announcements query two lines below has
the same shape and is less exposed, since announcements are written by hand one
at a time — fix both.

**One mercy:** the splash shows only the single latest unseen release, never a
backlog, so importing four notes produces at most one popup rather than four.
`fs.readdir` order is also worth a `.sort()` while in there — it is relied on
and unsorted, and alphabetically `1.6.10.md` precedes `1.6.2.md`.

### What members actually read at go-live: one `2.0` note

**Decided by Rob, 2026-10-14.** Everything v2 has accumulated is consolidated
into a **single 2.0 release note** for production, covering **user-focused
changes only**, and kept tight.

That also settles the version question: v1's notes import with their real dates
(`1.5.0` … `1.6.3`), and `2.0` follows them. Numbering continues v1's lineage
rather than restarting, so a member's Updates page reads as one unbroken
history of the thing they have been using.

**The raw material is `docs/NEXT_RELEASE_V2.md` — 834 lines across 28
sections** — and the filter does most of the work, because the great majority
of it is operator-facing: the data layer, multi-community groundwork, data
separation, stored credentials, per-community API keys, operator screens,
"behind the scenes". A DinnerBears member is not the audience for any of it.

**Expect the result to be genuinely short, and treat that as correct rather
than as a gap.** The cutover is a lift and shift: for a member, almost nothing
about using the site changes, which is the *point*. The honest member-facing
list is roughly calendar entries, feedback screenshots, reports reaching the
people who build the site, and whatever `v2-33` restores. Padding it with
architecture would be writing release notes for the wrong reader — and the
operator-facing material is already documented, which is a different job from
being announced.

`docs/NEXT_RELEASE_V2.md` therefore stays what it is: an accumulating record to
draw from, not the note itself. The note is `api/release-notes/2.0.md`, written
once, imported by `ReleaseNotesImporterService` like any other.

---

## The critical path

### 1. `/v2-done 14`

Housekeeping. Nothing depends on v2-14 (demo communities); it is complete on
its branch and waiting only on a stage sign-off.

### 2. Dispatcher claim step — `bugfix-dispatcher-claim`

Carved out of `v2-27`, whose own section already says this half is worth doing
alone and first.

`EmailDispatcherService` selects rows `WHERE status = PENDING`, sends, then
writes SENT. **Nothing marks a row in flight.** That is safe only while exactly
one dispatcher runs, and that is already false: Admin → Send Now calls
`dispatchPending` from a request, so pressing it during a cron run can send the
same message twice.

Latent today because stage has little mail and one operator. A go-live blocker
because DinnerBears has real members receiving real mail, and the failure is
duplicate delivery to them.

The fix is an atomic claim — `updateMany` from PENDING to a SENDING state
conditional on the row still being PENDING, then send only what was claimed.
Hours, not days.

### 3. `v2-29` — port v1's Phase 39

The largest item on this path, and the one that cannot be skipped: cutting over
without it switches off the Facebook mirror DinnerBears now runs on.

The spec is v1's `docs/PORT_TO_COMMUNITYEVENTS.md`. Code is re-implemented, not
copied — this repo is Prisma and tenant-scoped. Full notes in that item's
`V2_PHASES.md` section; the two decisions that must be made before the schema
is written are **how the token resolves its tenant** (from its own row, never
the Host header) and **the automation-account conflict** (v2 allows exactly one
non-human account per tenant; Muse is a second).

### 4. `v2-24` — cities, tenant-scoped

Cannot be reduced to a schema-only slice. `REQ-IMPORT-01.3` has the import
switch the new tenant's `feature_cities` flag **on** and write each source
member's single legacy city into a `user_city_preferences` row — both of which
are v2-24 deliverables, not just the `tenant_id` column.

Closes, as a side effect, the live cross-tenant hole recorded in that item:
`CitiesAdminController` is `@Roles(ADMIN)` over a global untenanted table, and
since `v2-14` shipped demo communities, **every demo visitor is an `admin`** and
can therefore list, rename or deactivate any community's cities. That stopped
being theoretical the day demos went live.

> If the cutover slips, apply v2-24's own stopgap in the meantime: restrict the
> controller to the root tenant. It costs almost nothing.

### 5. `v2-25` — the import

The deliverable. One-time, re-runnable, reading the v1 database over an external
read-only connection into a **new** tenant — never root, which stays this
platform's own community.

Run dry-run first, against a copy, and read the validation counts before
anything touches a real target.

Note this **reverses a prior decision** deliberately: v2-25 was sequenced last
on 2026-08-30 because it is the highest-consequence one-time operation in the
project and benefits from the most complete schema. That reasoning was sound and
assumed go-live was distant. It is not any more.

#### How it is run

`api/src/import-dinnerbears.ts`, run from the compiled output as
`node dist/import-dinnerbears.js` — the same way `bootstrap.js` and
`provision-tenant.js` are run, and what the container actually has.
`npm run import:dinnerbears` is the ts-node equivalent and currently fails on
Node 24, as every script in that family does; that is a pre-existing local
tooling problem, not something specific to the import.

Four variables, all passed inline on the command rather than written to any `.env` —
they are arguments to a one-time operation, not configuration, which is why
`env-classification.ts` has them as `install`:

| Variable | What it is |
|---|---|
| `SOURCE_DATABASE_URL` | The v1 connection, **read-only**. The script proves the credential cannot write by attempting a write and requiring it to fail — a connection string saying "readonly" is not the same as a credential that is, and the live community database is on the other end. |
| `TENANT_SLUG` | The new community's slug, e.g. `dinnerbears`. |
| `TENANT_DOMAIN` | Its host, e.g. `www.dinnerbears.com`. Normalised through `normalizeTenantDomain`, so the `www.` is stripped and it resolves by exactly the rule the Host-header middleware uses. |
| `ALLOW_IMPORT` | Must equal `DB_NAME`. The same confirm-the-target idiom `provision-tenant.ts` uses, with stronger grounds: the usual way to get this wrong is a shell that still has stage's environment loaded. |

Flags: `--dry-run` (reads everything, resolves every foreign key, writes
nothing), `--explain` (prints every deliberate exclusion and dropped column with
its reason), and `--with-email-credentials` (**default off** — see below).

**Run `--dry-run` first, against a copy.** It is seconds on a community of 62
and it is how a drifted column or an orphaned row gets found. The run refuses to
start at all if the source schema and the import plan disagree in either
direction: a column v1 has that the plan does not account for is one the import
would otherwise drop in silence.

**Email credentials are withheld unless asked for.** `--with-email-credentials`
is what carries `brevo_api_key` and `resend_api_key` across; without it they
import as NULL and `resend_overflow_enabled` is forced off. That last part
matters for a reason worth repeating: Resend is dormant by default, so a copied
row arriving with overflow switched on turns a dormant provider into a live one
with nobody having enabled it. This gate is **not** the only guard and
deliberately so — a tenant moved to a `*.stage.communityeventsproject.com` host
*gains* the ability to send by inheriting the deployment's env key, which is why
stage's own keys come out too.

**Re-running against the same target is refused, not merged.** The tenant row is
what makes "the same target" decidable, so a second run with the same slug or
domain stops before reading anything. To redo an import, delete the community
and run again.

The import **creates the tenant itself and seeds nothing**, which is the
opposite of how every other community is made. `tenants-admin.service.create`
and `provision-tenant.ts` both give a new tenant a city list, an achievement
catalogue, legal `app_config` rows, an `email_provider_config` row and a first
admin — and every one of those collides here. The achievement catalogue is the
sharp one: its `key` is an identifier `member_achievements` joins on, so merging
a seeded catalogue with v1's would silently repoint earned badges. Everything
comes from v1 instead, which is also how the community keeps its own copy,
branding and admins. `validate()` then checks an admin actually arrived, because
a community with none is a dead end — registration is invite-gated.

### 6. Production deployment

**Confirmed shape (Rob, 2026-10-14):** two deployments, each with **its own
database**. Stage exists today. Production is created at go-live, mirroring what
`www.dinnerbears.com` is for v1, and **in the long term hosts every production
community** — each one a tenant of that single deployment, which is the whole
point of the rewrite.

Two consequences worth stating, because both are already covered elsewhere in
this document and are easy to lose:

- **Production's root tenant is the operator's own**, serving the marketing
  landing page (`v2-13`). DinnerBears is a **non-root** tenant on its own
  domain, so by `v2-12`'s rule it may not inherit the deployment's Brevo or
  Google credentials and must bring its own — see "Email credentials" and
  "OAuth" below.
- **The rehearsal belongs on stage and the real import on production.** Separate
  deployments and separate databases mean no contest over `tenants.domain`,
  which is unique: a rehearsal tenant claiming `dinnerbears.com` on stage does
  not block the real one claiming it on production, and the rehearsal can stay
  up as a reference afterwards.

> **The domain is `communityeventsproject.com`** — confirmed by Rob
> 2026-10-14, so production is `www.communityeventsproject.com` and stage is
> `stage.communityeventsproject.com`, exactly as `REQ-TENANT-01.7` and CLAUDE.md
> already say. Noted because the near-miss is easy to make in both directions:
> the **GitHub repository** is `rtippenhauer/CommunityEvents`, with no
> "project", and `communityevents.com` is somebody else's domain. The repo name
> and the domain are deliberately not the same string; neither is a typo for the
> other.

**The repo side was built 2026-11-09** (`chore-prod-deployment`); the Unraid and
MySQL side is still to do. What exists now:

- **`scripts/promote-v2-prod.sh`** publishes `:v2-prod`, and **it does not
  build**. It retags the `:v2-stage` digest and pushes that, so what runs on
  production is byte-identical to what passed Rob's stage pass. A rebuild from
  the same commit is *not* the same image — the base image, the npm registry
  and Google Fonts all move underneath it — so the digest is the only thing the
  testing pass actually signed off on. `--expect-commit <sha>` refuses to
  promote an image built from a different commit, and the script prints the
  source digest and baked `GIT_COMMIT` so the promotion is recorded. `:stage`
  and `:latest` are v1's and are never written here.
- **`docker/communityevents-v2-prod-unraid.xml`**, carrying the same 48
  variables as the stage template. The differences that matter: `IS_STAGE=false`
  (the *only* runtime difference between a prod and a stage container, since
  both run `NODE_ENV=production`, so leaving it true puts a stage banner on the
  live site), web port **20020** (`PORTS.md` project 02, claimed the same day),
  database `communityevents`, VAPID promoted to required, `BASE_DOMAIN` set
  explicitly to the apex, and `/app/uploads` mapped as a *sibling* of
  `/app/appdata` rather than nested inside it as stage's accidentally is.
- **Still to do on Unraid:** create the `communityevents` database and its
  grant, add the container from the template (which creates its own folders), fill
  the secrets into `<appdata>/.env`, boot, run bootstrap, back up the key.

Two drifts were found and fixed while writing the production template, both in
the *stage* one, and both of the kind that only surfaces when somebody finally
performs the operation the file describes:

- The stage template said database and user `communityevents` /
  `communityevents_user`. The live container has used `communityevents_stage`
  for **both** since it was created. That name is now production's, so a re-add
  of stage from the old template would have pointed stage at production's
  database — the same class of failure as the mount drift recorded above, and
  the reason the production template says to grant each account on its own
  database only.
- `SESSION_SECRET` is still set on the live stage container and has been dead
  since v2-6 removed the package. `INSTANCE_CITY_SUBDOMAIN` was likewise still
  in the stage template although v2-24 removed `cities.subdomain`; both are gone
  from the templates now.

Still outstanding, and operations rather than code:

- **No production database.**
- **No `SECRET_ENCRYPTION_KEY` on a mapped production volume.** See
  `docs/SECRETS.md`. Getting this wrong is how v2-7's stage deploy produced
  three keys in three container recreates. Map `/app/appdata` before first boot,
  and back the key up the moment it is generated.
- **No VAPID keypair on production — and it must be v1's, not a fresh one**
  (decided by Rob, 2026-10-14). The keypair already exists: it is in
  **DinnerBears' appdata `.env`** (confirmed by Rob 2026-11-09), so this is a
  copy rather than a generation. Copy `VAPID_PUBLIC_KEY` and
  `VAPID_PRIVATE_KEY` from there into production's `.env`, **before anybody
  subscribes to push on the new deployment**.

  One keypair serves every tenant, by design and not by omission:
  `PushService.onModuleInit` reads the three values from env once at boot and
  hands them to `webpush.setVapidDetails` globally, and VAPID appears in neither
  `tenant-secret-keys.ts` nor `encrypted-columns.ts`, so there is no
  per-community override to configure. `env-classification.ts` says why it must
  stay that way: "a per-tenant value would invalidate those subscriptions with
  nothing able to re-establish them."

  Carrying v1's keys costs nothing here because **production has no
  subscriptions of its own yet**, so there is nothing to invalidate by adopting
  them — while minting fresh ones silently kills the 3 that exist in
  DinnerBears.

  **Only the keys have to match.** `VAPID_SUBJECT` is a contact address in the
  JWT, not part of what binds a subscription, so it is free to become a
  CommunityEvents address. The public and private halves must be byte-identical
  to v1's.

  **Omitting them fails quietly**: with any of the three unset, `PushService`
  logs "VAPID keys not configured — push notifications disabled" and carries
  on. Nothing errors, no screen says anything, push simply never works.

#### Bringing production up, in order

Everything here is done on Unraid; none of it is code. Only two steps are
genuinely order-dependent, and both are marked: the database must exist before
the container boots, or `migrate deploy` fails and the entrypoint starts the
app anyway; and the encryption key must be backed up once it is generated. The
rest is just a sensible sequence — in particular you do **not** have to prepare
the filesystem in advance, because the container does that itself.

1. **MySQL, before the container boots** — the first of the two real ordering
   constraints. Create the `communityevents` database and a `communityevents`
   account granted **on that database only**. Not `communityevents_stage`,
   which is stage's, and not `dinnerbears`, which v1 is still serving and the
   import reads. A production account that can reach all three turns a mistyped
   `DB_NAME` into a silent cross-environment write instead of a connection
   error.
2. **Add the container** from `docker/communityevents-v2-prod-unraid.xml`, and
   **let it create its own folders** — do not pre-create them. Docker creates a
   bind mount's host path if it is missing, the container runs as root (the
   image defines a `nestjs` user but never `USER`s to it), and
   `entrypoint.sh`'s first line is
   `chmod 777 /app/uploads /app/appdata`. So the folders, their owner and their
   mode all take care of themselves.

   **What must not be missing is the *mapping*, not the folder.** That is
   v2-7's failure and it is a different thing: with no `/app/appdata` entry in
   the template at all, the key generated on boot lives only inside the
   container, the next recreate makes a new one, and the deployment then
   refuses to start because the database holds secrets encrypted under a key
   that no longer exists. It reads as an unrelated outage.

   The residual risk is a **typo in the host path**, which does not error —
   Docker cheerfully creates the misspelt folder, the deployment works, and the
   key you later back up is the one in the folder you meant rather than the one
   in use. So confirm the mount after it boots rather than trusting what you
   typed:

   ```sh
   docker inspect CommunityEvents-v2-Prod --format '{{json .Mounts}}'
   ```

   Leave every `Mask="true"` field empty when you add it: Unraid does not
   persist them.
3. **Write `<appdata>/.env`** with the secrets, now that the folder exists —
   `DB_PASSWORD`, `JWT_SECRET` (a new one; sharing stage's or v1's would let a
   token minted on one deployment be accepted by the other),
   `EMAIL_SUPPRESSION_SALT`, `BREVO_API_KEY`, the Google OAuth pair,
   `CLOUDFLARE_EMAIL_SECRET`, and **`VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`
   copied verbatim out of DinnerBears' own appdata `.env`**. Leave
   `SECRET_ENCRYPTION_KEY` unset so one is generated. Then restart.

   A first boot before this file exists is harmless and is the normal way to
   get the folder: the app comes up without its secrets, which is visible and
   fixable, and the encryption key it generates on that boot persists into the
   mount like any other.
4. **DNS and NGINX Proxy Manager** for `www.communityeventsproject.com` →
   port 20020. Not a boot-order constraint — the app never resolves its own
   host at startup — but it must be in place before you bootstrap and sign in,
   and `APP_URL`'s host is also the authorized redirect URI that has to be
   registered on the Google client, which is the part with a lead time.
5. **Boot, and read the log before anything else.** The entrypoint does not
   fail the container on a failed migration — it runs
   `migrate deploy ... || echo "WARNING: Migration failed"` — so a
   half-migrated database serves traffic and the symptom surfaces much later as
   an unrelated-looking 500. The line to confirm is
   `[entrypoint] Migrations complete.`, and the `Datasource` line is what
   confirms which database it actually attached to.
6. **Back up `secret-encryption.key` the moment it appears.** The only
   irreversible step on this list: lose that file and every stored credential
   in the production database is unrecoverable. Note `/app/uploads` is *not*
   inside the appdata mount here, unlike stage, so backing up the key does not
   incidentally copy the uploads.
7. **Bootstrap the root tenant**, once migrations are confirmed complete:
   `docker exec CommunityEvents-v2-Prod node /app/dist/bootstrap.js`. It
   inherits the container's environment, so it needs no `-e` flags. This
   creates the **operator's own** community, which serves the landing page and
   holds the `system_admin` account. DinnerBears is **not** created here — it
   arrives later as a non-root tenant through the import.
8. **Then the import**, per "The rehearsal belongs on stage and the real import
   on production" above.

Confirm what is live at each step with
`curl -s https://www.communityeventsproject.com/api/v1/health`, whose
`gitCommit` should match the commit `promote-v2-prod.sh` reported.

---

## The cutover itself

Code being ready is not the same as being live. These are the steps that happen
on the day, and most have bitten this project before in some form.

### Tenancy shape

**DinnerBears is one tenant. Cincinnati and Dayton are cities inside it**
(Rob, 2026-10-03).

**As of 2026-10-14 this is a description of v1, not a decision about v2.**
v1 has **one production** deployment and **one production** database — plus
stage, the same second environment v2 has — and Cincinnati and Dayton are
`cities` rows inside it, seeded together by v1's third migration. There was
never anything to reverse and never two source databases.

The correction matters because this section's original reasoning was confident
and wrong in both halves: it said "v1 runs two deployments because v1 had no
other way to run two cities". v1 runs one production deployment, and has had a
`cities` table since 2024. The duplication behind v2's premise was a **second
deployment being developed for a different group**, which never reached
production (Rob, 2026-10-15) — the effort that led to CommunityEvents in the
first place, and which holds no data to import. "Two deployments" got mapped
onto the two city names, and this plan then reasoned for a fortnight about
merging source databases that do not exist.

A tenant is a community; DinnerBears is one community that meets in two cities,
and v1 already modelled it that way.

Rob's Phase 40 direction already said this before this section was corrected —
**a ban is community-wide**, which is only a coherent sentence if the community
spans both cities. Under two tenants somebody barred in Cincinnati would simply
sign up in Dayton.

`REQ-CITIES-01` is what makes this work and already assumes it: `feature_cities`
on, every event, user and location carrying a city, and each member choosing
which cities they want to see. That is the feature the two-tenant shape would
have left switched off and unused on the one deployment that needs it most.

**What this merges, deliberately:** one Brevo account, one Google app, one
`mail_domain`, one `app_config`, one set of admins, one member directory, one
leaderboard. All of those were listed as reasons to stay split, and all of them
are things one organisation should have one of.

**The one genuinely hard consequence is duplicate people.** Email is unique per
tenant (`@@unique([tenantId, email])`), so an address holding an account in both
v1 databases is two rows that must become one row or collide at import. Two
tenants made this a non-question by keeping them apart. It needs an explicit
answer in `REQ-IMPORT-01` before the import runs:

- which account wins where the two disagree (role, join date, notification
  prefs, city);
- what happens to the loser's RSVPs, points, achievements and ratings —
  reassigned to the survivor, or dropped;
- what the survivor's city preference becomes, since the whole point is that
  this person attends in both.

Until that is decided, the import is **not** a matter of pointing the existing
script at a second database. See `REQ-IMPORT-01`, which still describes the
two-tenant shape and needs revising to match this section.

### Domains — one host, and retiring the city subdomains

**Decided by Rob, 2026-10-14: one tenant, one host.
`cincinnati.dinnerbears.com` and `dayton.dinnerbears.com` are dropped.** This
is the natural consequence of "DinnerBears is one community meeting in two
cities" — a city is a row, so it does not get a hostname — but it had not been
written down, and it is the half of the decision with migration consequences.

Rob's reason for being comfortable dropping them: **nobody uses them.** What is
wanted instead is filtering events by city with no URL involved, which is what
`v2-24` already specifies — and members already select their own city at
Profile → Settings, and All-vs-my-city at Profile → Calendar, so none of that
capability is at risk.

What the subdomains were actually supplying was the *registration default*, and
with one host it becomes `cities[0]` — Cincinnati, ordered by name. That
matters less than it first appears: a new member's view defaults to all cities
and their auto-invites default to off, so nothing they see is wrong until they
opt into a city-filtered view, which names the city in its own label. It is a
defaulting choice to make deliberately in `v2-24`, not a hole. Imported members
keep their real city either way.

`tenants.domain` is stored bare and **cannot hold a `www.` prefix** —
`normalizeTenantDomain` strips it, so `www.dinnerbears.com` and
`dinnerbears.com` resolve to one tenant row by design. Check the apex actually
has an A record before relying on it; in v1 the apex published MX only, which is
the whole reason `BASE_DOMAIN` was `www.dinnerbears.com` there.

**Most of the risk here evaporated on 2026-10-14**, and what is left is worth
keeping. v1's real hosts are `www.dinnerbears.com` (live) and
`stage.dinnerbears.com` (testing). The city subdomains are a `cities.subdomain`
column and a pair of names nobody uses — Rob's words — so dropping them breaks
nothing members hold. **And `www.dinnerbears.com` survives as the tenant's
host**, which means the feeds, push subscriptions, sent-email links and OAuth
redirect URIs below all keep pointing at a host that still answers.

So the table is no longer a cutover hazard list. It stays because it is the
reasoning that applies to *any* host this project ever retires — a customer
leaving, a community renaming itself — and because one item in it survives
regardless of hostnames: see the `calendar_token` note underneath, which is
about the *token*, not the host.

**Retiring a host is not deleting its DNS record.** Four things members hold are
bound to a hostname, and only one of them fails in a way anybody notices:

| What | If the host just disappears |
|---|---|
| **iCal feed subscriptions** | **Silent.** `feedUrl` builds `https://<tenant host>/api/v1/calendar/feed.ics?token=…` and the member pasted that into Google or Apple Calendar months ago. A dead host makes the client stop refreshing; it does not tell anybody. The member simply stops seeing dinners and assumes none are scheduled. |
| **Web push subscriptions** | **Silent.** A push endpoint belongs to the service-worker registration, which is per *origin*. A member who installed the PWA from `dayton.dinnerbears.com` has a subscription that cannot be moved to another host at all — `push_subscriptions.endpoint` is unique and origin-bound, so it has to be re-created by that member visiting the new host. |
| **Links in already-sent email** | Semi-visible. Invite, event and reset links in mail already delivered point at the old host and cannot be rewritten. They fail as a dead link rather than a wrong page. |
| **OAuth redirect URIs** | **Loudly**, which makes it the good case: Google answers `redirect_uri_mismatch`. Register the surviving host and drop the others as part of the cutover. |

A retired host that anybody did use should therefore keep answering **301
redirects for a long window** rather than being removed. Not needed for the city
subdomains, since nobody used them.

**The one item that survives the good news: `users.calendar_token` must be
preserved by the import.** This is about the token, not the host. A member's
feed URL is `https://www.dinnerbears.com/api/v1/calendar/feed.ics?token=…`,
already pasted into Google or Apple Calendar; the host is unchanged, so the URL
keeps resolving — **as long as the token behind it still identifies that
member**. `users.calendar_token` is a unique `VARCHAR(36)` and
`REQ-IMPORT-01` does not mention it anywhere. Carry it across and every
subscription survives the cutover silently and correctly. Mint fresh tokens and
**every calendar feed in the community dies at once**, with no error shown to
anyone, and the only remedy is asking every member to re-subscribe. It should be
an explicit import requirement, and it is cheap to make one.

The same applies to `push_subscriptions.endpoint`: same origin, so the
registrations stay valid if their rows are imported.

### Mail domain — set it explicitly, never derive it

`mail_domain` is a per-tenant `app_config` row and **must not be derived from
the tenant's host**. A tenant subdomain normally publishes no MX record, so
`hello@dayton.dinnerbears.com` would bounce silently. v1's Phase 38 was partly
a fix for exactly this. Set each tenant's mail domain as part of creating it.

### Inbound mail — calendar replies (Cloudflare)

**This exists in no repo and is the least documented thing on the critical
path** (written down 2026-10-15, after a stage invite's reply address was
questioned). v1 works because of Cloudflare dashboard state, not because of
anything checked in — the same class of divergence as v1's PR #46, where the
Worker's live `API_URL` had been corrected in the dashboard while the repo copy
still said the apex.

**Which address a reply goes to.** Two functions resolve an `ORGANIZER`, and
they are not interchangeable:

| Path | Function | Address |
|---|---|---|
| The emailed invite (`buildInviteAttachment`) **and** the subscribed iCal feed | `AppConfigService.calendarOrganizerEmail()` | `calendar@` / `calendar-stage@<mail domain>` |
| "Add to calendar" download and guest links (`generateIcs`, `generateGuestIcs`) | `AppConfigService.eventOrganizerEmail()` | `noreply@<mail domain>` |

A reply follows the `.ics` `ORGANIZER`, **not** the message's `From` — the From
is the Brevo sending identity (`noreply@`, correctly). So the emailed invite is
repliable and always was; the `noreply@` on a download is deliberate, because
nothing is expecting a reply to a file.

The local part is `calendar-stage@` when `APP_URL` contains `stage`, and the
domain is that community's own: `contact_calendar_email`, else a derivation
from its `mail_domain`, else `CALENDAR_ORGANIZER_EMAIL`, else the deployment
domain. **Verify it by reading one real invite's `ORGANIZER` line** rather than
deducing it — the resolution order has four steps and only the row knows.

**What Cloudflare needs**, per zone:

1. **Email Routing enabled on the apex.** It is a zone-level feature that
   applies to the apex by default. Subdomains can be added (up to 30 domains
   per zone, apex included) but take **literal** rules only — **catch-all is
   apex-only**. This is why the stage reply address is
   `calendar-stage@communityeventsproject.com` and not
   `calendar@stage.communityeventsproject.com`: the second needs the subdomain
   onboarded, and buys nothing.
2. **A route per address → the email Worker.** The Worker does not filter: it
   forwards whatever is routed to it. So the route list *is* the access
   control.
3. **Worker variables.** `CLOUDFLARE_EMAIL_SECRET` matching the API container,
   `API_URL` and `STAGE_API_URL` on real web hosts. **The repo's default is
   still the apex** (`https://dinnerbears.com`), which has MX and no A record,
   so an unset variable fails silently — Cloudflare logs the message as
   **Handled** either way.

**The prefix decides the deployment, which is the trap.** The Worker branches
`to.startsWith('calendar-stage@') ? STAGE_API_URL : API_URL`. Every other
address — `calendar@`, `noreply@`, anything new — posts to `API_URL`,
production. An address invented for stage that does not start with
`calendar-stage@` silently delivers stage replies to production.

**At go-live:** `calendar@dinnerbears.com` already routes to the Worker and
posts to v1's host. Moving `API_URL` to the new deployment is a dashboard edit
with no deploy, so it is also reversible in seconds — which makes it a good
rollback lever and a bad thing to forget.

**Still unverified:** whether a reply that arrives and is refused is visible to
anyone. It is a container log line and nothing else; `v2-34` is the admin-visible
record, and until it exists a stage test means watching `docker logs -f`.

#### What Cloudflare actually holds (audited and configured 2026-10-15)

Read from the API, not remembered. One account; the zones that matter are
`communityeventsproject.com`, `dinnerbears.com` and `tippenhauerworks.com`.
**If the dashboard and this section disagree, the dashboard is the truth and
this section is the bug** — re-audit and correct it here.

**Two email Workers, deliberately.** v1's `dinnerbear_calendar` serves both
`calendar@dinnerbears.com` (→ `API_URL=https://www.dinnerbears.com`) and
`calendar-stage@dinnerbears.com` (→ `STAGE_API_URL=https://stage.dinnerbears.com`).
v2 could not share it: pointing its `STAGE_API_URL` at v2's stage would have
sent v1 stage's RSVPs there. So v2 has its own, `communityevents_calendar`,
deployed from [`cloudflare/email-worker.js`](../cloudflare/email-worker.js) —
which differs from v1's copy in one way: **no hardcoded fallback host.** An
address whose deployment has no URL is dropped with a log line.

| Worker | Variable | Value |
|---|---|---|
| `communityevents_calendar` | `STAGE_API_URL` | `https://stage.communityeventsproject.com` |
| | `API_URL` | `https://communityeventsproject.com` — **set 2026-11-15**, when production came up. The **apex**, which serves the API directly rather than redirecting to `www`; the Worker follows no redirects, so a host that 301s would drop the POST. It was deliberately unset until then, because a non-`calendar-stage@` address with no URL is dropped rather than misrouted. The Worker source's own comment still describes it as deliberately unset and is now stale. |
| | `CLOUDFLARE_EMAIL_SECRET` | a **secret** (not plain text), copied from v1's value on 2026-10-15 with Rob's OK — one value now authenticates to both v1 and v2 stage, so rotating it is a change on both sides |
| | `FALLBACK_FORWARD_TO` | added by `v2-34`. Where a message the Worker could not hand to the API is forwarded instead, so the payload survives an outage without bouncing to the member. **Must be a verified destination address** (Email Routing → Destination addresses) — an address on one of our own zones is a *routing rule*, not a destination, and forwarding to one fails. Leave unset and the Worker behaves exactly as before, logging and dropping. |

v1's Worker holds its `CLOUDFLARE_EMAIL_SECRET` as a **plain-text variable**,
so any API token that can read Worker settings can read it. Worth moving to a
secret in the v1 repo's terms; not changed from here.

**`communityeventsproject.com`:**
- **DNS.** Apex, `www`, `stage`, `demo` → `74.83.52.104`, proxied.
  `*.stage` and `demo.stage` → same, **DNS-only** (Universal SSL covers one
  label). **`*` added 2026-10-15** → `74.83.52.104`, proxied, so a new tenant
  subdomain needs no DNS edit.
- **The wildcard reaches the origin, and the origin refuses it.** An unknown
  subdomain answers **525** (Cloudflare ↔ origin TLS handshake failed): Nginx
  Proxy Manager has no proxy host or certificate for names it has not been told
  about. Before the wildcard those names did not resolve at all, so nothing
  regressed — but a new tenant still needs an NPM host until NPM gets a
  wildcard host with a wildcard (DNS-challenge) or Cloudflare Origin CA cert.
- **Email Routing** enabled on the apex. `admin@` forwards to Rob's Gmail;
  `calendar@` and `calendar-stage@` both target `communityevents_calendar`; the
  **catch-all drops** (it forwarded to Gmail until the standing shape below was
  applied). **A dropping catch-all is why a missing rule is invisible**: mail is
  accepted by the MX, no bounce is generated, the Worker never runs, and nothing
  appears in the app's inbound log. That is exactly how production's first
  `calendar@` reply was lost — see "Proved on production" below.
- **Stage's reply address, verified** by fetching the stage root community's
  subscribed feed (same `contactsFor()` as the emailed invite):
  `ORGANIZER;CN=Community Events Project:mailto:calendar-stage@communityeventsproject.com`.
  Apex, so no subdomain onboarding. Only the **root** community was checked;
  stage's second community resolves its own `mail_domain`, and its replies need
  a route in *that* domain's zone.
- **Routed 2026-10-15:** `calendar-stage@communityeventsproject.com` →
  `communityevents_calendar` (literal rule, listed ahead of the catch-all).
  **`calendar@communityeventsproject.com` routed 2026-11-15**, to the same
  script, once production existed to point `API_URL` at. **A zone serving both
  deployments needs both rules** — the Worker is account-level, the rules are
  per zone, and the one that is missing is the one that fails silently.
- **`CLOUDFLARE_EMAIL_SECRET` is set on both containers.** `rsvp-reply` refuses
  everything when the env value is empty — it fails closed, so an unset value
  answers every reply 401, visible in the Worker's logs and nowhere else. Stage
  ran that way for a while before it was noticed.

#### Every base URL needs a route, not a Worker (Rob, 2026-10-18)

**Any domain a CommunityEvents deployment serves must be able to receive
calendar replies**, so each one needs Email Routing and a rule for whichever
local part its deployment uses — `calendar-stage@` for stage, `calendar@` for
production, **both** where one zone serves both. It does **not** need its own
Worker: a Worker is account-level, routing rules are per zone, and they can all
target the same script. Three zones point at `communityevents_calendar` today
and a fourth costs one rule.

**The Worker does not identify the community, and must not try.** It branches
on the address prefix only, to choose a *deployment* —
`calendar-stage@` → `STAGE_API_URL`, anything else → `API_URL`. Which
**community** a reply belongs to is resolved at the API from
the event UID inside the iCal, with the host only narrowing it (`v2-33`'s #45).
So a new domain changes no code and no Worker variable.

**The local part is per deployment, not per tenant.** `calendarLocalPart()`
keys on whether `APP_URL` contains `stage`, so every community on the stage
deployment replies to `calendar-stage@<its own mail domain>`, whatever that
domain is, and every community on production replies to `calendar@<its own mail
domain>`. **So a zone is onboarded per deployment, not per community** — one
rule serves every community whose mail domain is in that zone.

**Every Worker must hold the deployment's one `CLOUDFLARE_EMAIL_SECRET`, so
every Worker has to be ours.** The endpoint compares a single env value, which
is safe while the operator runs every Cloudflare account involved and unsafe
the moment one community runs its own: handing them that secret hands them a
credential that authenticates RSVP replies for *every* community on the
deployment. **So until `v2-42` makes the key per-community, inbound mail is
supported only for domains in the operator's own Cloudflare account** (Rob,
2026-10-18). A community that would route its own replies gets no
RSVP-by-reply until then — it is a missing feature for them, not a broken one.

**Standing shape for every zone** (Rob, 2026-10-18, extended 2026-11-15):
`calendar-stage@` → the Worker, **`calendar@` → the same Worker** wherever that
zone also serves a production community, `admin@<domain>` →
`rtippenhauer+<domain>@gmail.com`, `noreply@` → **drop**, **catch-all drops**.
The `calendar@` rule was added to the list after its absence cost production a
silently lost reply.

**Verified end to end 2026-10-18**, by a tenant at `stage.rtippenhauer.com`
whose mail domain is `rtippenhauer.com`: a real Gmail Accept on a real invite
routed through *that* zone, reached the one shared Worker, posted to stage, and
recorded the RSVP. So the design holds where it had only been reasoned about —
a second domain needed one routing rule, no Worker change, and no code change,
because the community is resolved from the event UID rather than from the host
the mail arrived on. It is also the first live exercise of `v2-33`'s #45 Gmail
decode.

**And it found the failure mode that makes this worth writing down.** The first
attempt produced no logs anywhere, on either domain. The tenant had **no
`mail_domain` set**, so `calendarOrganizerEmail()` fell through every step —
no `contact_calendar_email`, no `mail_domain`, a blank `CALENDAR_ORGANIZER_EMAIL`
on the container — and derived from the deployment domain, addressing the
invite's `ORGANIZER` to `calendar-stage@stage.communityeventsproject.com`. That
is a **subdomain**, Email Routing is apex-only, and there is no MX there: the
reply never reached Cloudflare at all. **A community on any domain other
than the deployment's own must have its `mail_domain` set explicitly**, or its
mail identity silently becomes an address that cannot receive. Nothing warns;
the invite looks perfect and the reply dies at the sender.

> **Corrected and widened 2026-10-20, after Rob was buried in bounces.** Two
> things above were wrong.
>
> **It does not "bounce".** With no MX, a sender falls back to the A/AAAA record
> as an implicit MX — and `stage.communityeventsproject.com`'s A records are
> Cloudflare's *web* proxy (104.21.77.246, 172.67.213.85), which does not answer
> on port 25. A refusal would be one hard bounce; a **timeout is a temporary
> failure**, so Gmail queues the message and warns the sender every few hours for
> 48 hours. One reply produces a stream of mail, and the failure is loud for the
> *member* and still invisible to us.
>
> **The rule is stronger than "a community on another domain".** The derived
> address here was on the deployment's own domain, and it was still dead,
> because the stage deployment *is itself* a subdomain. So: **a deployment whose
> host is below the apex must set `BASE_DOMAIN` to the apex**, or the last step
> of the chain — the deployment-wide fallback every tenant inherits — produces an
> address that cannot receive. Every stage deployment is in this position by
> construction, and `calendar-stage@`, `hello@` and `noreply@` are all derived
> from it.
>
> `instance-contact.ts` already strips a leading `www.` because `www.<domain>`
> has no MX, and `AppConfigService.mailDomain()` already refuses to derive from a
> *tenant's* host for the same reason — both guards are written out at length in
> the code. Neither covers the deployment's own host, which is the one case
> nobody thought to doubt.
>
> **Setting it needs a restart, not a deploy** — `ConfigModule` reads
> `/app/appdata/.env` at boot (`app.module.ts`). But **dotenv does not override a
> key already in the environment**, and the Unraid template declares
> `BASE_DOMAIN` as an advanced field: a blank row on the container beats the file
> and reads as unset, restoring the broken derivation. Check
> `docker exec CommunityEvents-v2-Stage env | grep BASE_DOMAIN` after restarting.
> Per-tenant `mail_domain` at Admin → Site Settings needs no restart at all —
> it is a database row, uncached, and beats the env step in the chain.
>
> **Fixed and verified live, 2026-10-20.** `BASE_DOMAIN=communityeventsproject.com`
> was set on the container (one row, no duplicate) and the feed now reads
> `ORGANIZER;CN=…:mailto:calendar-stage@communityeventsproject.com` — the apex,
> which holds the MX and the routing rule. Confirmed by fetching a real
> `calendar/feed.ics` from stage rather than by reading the code: the chain has
> four steps and only the live value proves which one answered.
>
> **It went in the container's own template field, not the appdata `.env`, and
> that is the right place.** The appdata `.env` exists because Unraid does not
> persist **masked** fields — that is a secrets problem. `BASE_DOMAIN` is not a
> secret, it is already declared as an advanced template field, and a template
> row beats the file, so putting it in the file while the field exists is the
> arrangement most likely to look configured and not be.

#### Proved on production, 2026-11-15

The first calendar reply ever to complete the round trip on production did so
through `v2-48`'s setup check: a real invite to the operator's own address, a
real Accept in a real mail client, back through Cloudflare to
`POST /calendar/rsvp-reply`, recorded as `selftest_reply`. Until that moment
legs 3-5 of the inbound chain had never been exercised on production at all.

**It failed first, and the cause is the lesson in this section restated.** The
invite sent; nothing came back; the inbound log was empty. `API_URL` was already
set correctly. What was missing was the **`calendar@` Email Routing rule on the
zone** — so the apex MX accepted the message and the drop-everything catch-all
ate it. No bounce, no Worker invocation, no log line in the app. The three
places this could fail are now distinguishable:

| Symptom | Cause |
|---|---|
| No Worker invocation for the address at all | No routing rule — the catch-all dropped it |
| Worker ran, no POST | Its `API_URL` / `STAGE_API_URL` is unset for that prefix |
| POST arrived, answered 401 | `CLOUDFLARE_EMAIL_SECRET` differs between Worker and container |

Count invocations by address in the Workers observability panel — events for
`$metadata.service = communityevents_calendar` grouped by `$metadata.message`
lists the addresses that actually reached the script. **Zero for an address
means the mail never got there**, which is the one failure the app cannot see.

**So the setup check is the instrument for this, and the first thing to run in a
new community.** It is the only signal that crosses all five legs, and it
reports which leg failed instead of leaving the operator to infer it.

#### The live container's paths have drifted from this template (2026-10-20)

Found while looking for the appdata `.env`: **there is no `.env` there at all**,
and the folder holding `secret-encryption.key` is
`/mnt/user/appdata/communityevents_stage/` — underscore, no `appdata`
subfolder, with uploads in `upload/` beside it. The checked-in template defaults
to `/mnt/user/appdata/communityevents-v2-stage/appdata` and `uploads`, and
`docs/SECRETS.md` names the same hyphenated path. So the running container was
not created from this template, and the deployment is configured through
template variables rather than a file.

**Why this is not cosmetic.** Re-adding the container from the template — which
is exactly what picks up the `sh` shell fix and the XML fix — would point
`/app/appdata` at an empty folder. The app would find no key, generate a fresh
one, and then **refuse to start**, because the database holds secrets encrypted
under the key still sitting in the old folder. That is one of `v2-7`'s three
deliberate startup refusals working correctly, and it would read as an unrelated
outage.

**Reconciled the same day.** The live mounts, read from the container itself:

```
/app/uploads  <-  /mnt/user/appdata/communityevents_stage/upload
/app/appdata  <-  /mnt/user/appdata/communityevents_stage
```

The template and `docs/SECRETS.md` now carry those, so a re-add keeps the key.
The template was fixed rather than the container, because the live paths are the
ones with the data in them.

**Note `/app/uploads` is a subfolder of the `/app/appdata` mount**, which is not
what two sibling entries in the template look like: backing up the appdata path
to preserve `secret-encryption.key` therefore also copies every uploaded file,
and anybody sizing that backup from the key alone will be surprised.

**The rule the drift leaves behind:** the container's own mounts are the
authority, `docker inspect CommunityEvents-v2-Stage --format '{{json .Mounts}}'`
is how to ask, and a path written in a doc or a template is a *copy* that can
be wrong. This one was wrong from the day it was written and nothing noticed,
because the only operation that reads it is the one nobody had performed yet. A forwarding catch-all is what previously let a
stage RSVP reply land in an inbox instead of reaching the API, so dropping is
both the quieter and the more honest default — an address nobody configured
should not silently work.

#### Configured 2026-10-18

- **`rtippenhauer.com`** was Email Routing `enabled` but
  **`misconfigured/locked`**: MX and DKIM present, **apex SPF missing**. Added
  as a **merged** record, not Cloudflare's verbatim one, because the zone's
  `brevo-code` TXT shows it also sends through Brevo and a domain may hold only
  one SPF record: `v=spf1 include:_spf.mx.cloudflare.net include:spf.brevo.com
  ~all`. Status is now `ready`.
- **`tippenhauerworks.com`** had Email Routing `unconfigured`, no MX, no SPF, no
  DKIM. Enabling it added all of them; status is now `ready`. **Nothing was
  displaced** — with no MX at all, mail to that domain was bouncing, GoDaddy
  included, despite a GoDaddy DMARC record suggesting otherwise.
- **Both** gained `calendar-stage@<domain>` → `communityevents_calendar`, an
  `admin@` forward to Gmail (`tippenhauerworks.com`'s added by Rob), and an
  explicit **drop** catch-all.
- **`communityeventsproject.com`'s catch-all changed from forward-to-Gmail to
  drop.** Its literal rules (`calendar-stage@`, `noreply@`, `admin@`) are
  unaffected; everything else at that domain is now discarded rather than
  landing in an inbox.

**`tippenhauerworks.com` web DNS:** as audited it had no wildcard and an apex on
GoDaddy's site-builder addresses — so a wildcard copying the apex would send
every subdomain to GoDaddy. Mail is now configured; the web side is not, and a
tenant served from this domain still needs its own DNS and an NPM host.

**`dinnerbears.com`:** read, not changed. Literal routes for `calendar@` and
`calendar-stage@` → `dinnerbear_calendar`; `support@`, `hello@`, `admin@`,
`rob@` → Gmail; catch-all **drops**.

### Email credentials

A community on its **own domain** may not fall back to the deployment's Brevo
credentials (`v2-12`). DinnerBears brings its own key, From identity and
template ids. Template ids belong to the account that owns them — an id from
another account is a valid number pointing at nothing, and the provider refuses
the send.

Brevo webhooks are per-community and self-registering; re-register after the
cutover rather than assuming the v1 registration carries.

**Prove it with the setup check, not with a real event** (`v2-48`). Admin →
Email → *Setup check* sends one real calendar invitation to the acting admin's
own address; replying to it from a mail client moves the state to **Passed**.
That reply is the only signal that traverses all five legs at once — the key,
the verified sender, the template path, the outbound DNS and the inbound MX
through Cloudflare Email Routing to `POST /calendar/rsvp-reply` — and it is the
reason this is no longer a thing a member has to discover. **Run it after the
cutover, on the production host, before announcing anything**: every previous
email defect was found in production by a member, which is the state of affairs
this ends. A failure is loud and names its cause (no credentials, a suppressed
address, a key the provider refused) rather than sitting silently in `sent`.

The check is reset to `never_run` whenever the community's Brevo key changes,
because a pass against a replaced key says nothing about the key in place.

### OAuth

Each tenant supplies its own Google and Meta credentials (`v2-8`). A community
on its own domain registers its **own redirect URI** and takes the direct
callback (`v2-12`), so the redirect URI in both consoles has to be updated to
the new host before sign-in works. Google matches `redirect_uri` at the token
exchange too — a mismatch names neither side.

### Uploaded files

**The import does not copy them** (REQ-IMPORT-01, out of scope). It moves rows;
every photo row lands pointing at a file that is not there, and the community
reads as broken rather than half-migrated -- 1,012 venue photos alone on the
2026-11-08 stage rehearsal.

Both deployments serve the same five named subdirectories plus the uploads
root, where profile photos live, and filenames are `<timestamp>-<random>` with
no tenant prefix. So the copy is flat and collisions are not a practical
concern, but the trailing `/.` is: without it the root-level profile photos are
left behind.

```sh
cp -an /mnt/user/appdata/dinnerbears/uploads/.        /mnt/user/appdata/communityevents_stage/upload/
```

`-n` so a re-run cannot overwrite what another community has since uploaded.

> **Superseded by `v2-61` (2026-12-13).** The copy above is flat because the
> layout was: every category was one directory shared by every community. It is
> now `<category>/<tenantId>/<name>`, which is what makes a file's owning
> community recoverable without the database row and what makes the tenant
> purge able to erase it. A flat copy still *lands*, but nothing serves it —
> the route only ever looks inside a tenant directory — so an imported
> community would read as entirely broken rather than half-migrated, which is
> the same quiet failure as not copying at all.
>
> For a future import, copy into the destination community's own directories,
> or copy flat and then run `npm run uploads:migrate` (in `api/`), which reads
> the rows to work out whose each file is and moves it. Either way the stored
> paths need no rewriting: `v2-61` deliberately left every upload URL alone.

**Branding is not in the import either, and never was.** v1 bakes its whole
brand into the frontend bundle -- it had one community, so it could. v2 makes
all six brand images tenant data, so none of it is in either database and none
of it can be imported. There is no `branding/` directory in v1's uploads to
copy, for the same reason. An imported community falls back to the platform
marks until somebody uploads them through Admin -> Branding, which looks like a
half-finished import and is not one.

| v2 `app_config` key | v1 file, in `frontend/public/images/` |
| --- | --- |
| `brand_logo_url` | `Dinnerbears Logo 1024x1024.png` |
| `brand_icon_url` | `DinnerBearsIcon.png` |
| `brand_splash_url` | `dinnerbears-splash.png` |
| `brand_error_url` | `ErrorMenuBoard.png` |
| `brand_story_url` | `story-map.png` |
| `brand_hero_url` | no v1 equivalent -- v2 only |

`frontend/src/assets/logo.png` is the `DEFAULT_LOGO` fallback in v1's
`brand-config.service.ts` and is the same mark at a smaller size; the 1024px
file in `public/images/` is the one to upload. Redo these after every
delete-and-re-import: a fresh tenant starts with all six keys empty.

**Check the result in a private window.** Any page opened before the copy holds
a cached 404 per image URL, and a hard reload only revalidates what the current
page requests -- so a correct copy looks like a partial one, with some faces
loading and some not. On the 2026-11-08 rehearsal that cost a round of
debugging before an `ls` showed every file present on both sides.
**Read the destination off the container, not from this file** --
`docker inspect <container> --format '{{json .Mounts}}'` -- for the reason the
paths-have-drifted section above gives.

### Sessions

Cookies are host-only as of `v2-6`. **Every member re-logs in at cutover.**
Worth telling them beforehand rather than having it read as an outage.

### Muse

Re-issue its token in v2 (`api_tokens` rows are deliberately not imported) and
point it at the new base URL. Its contract is otherwise unchanged, which is the
reason `v2-29` keeps the API identical.

### Rollback

The v1 deployments are not deleted on cutover day. The import reads v1 over a
read-only connection and writes nothing to it, so rolling back is a DNS change
for as long as the old containers are left standing. Decide in advance how long
that is.

---

## The cutover smoke test (2026-11-15)

**The import is the rehearsed part. Member-held state is not.** `v2-25` ran the
import end to end on stage several times, including delete-and-re-import, so
"do the rows arrive with their FKs remapped" is answered. What no run has
exercised is the other half: the things a *member* is holding on the other side
of the import — a feed URL pasted into Google Calendar months ago, a push
registration, a linked Google account. Every one of them fails **silently**. The
member stops hearing from the app and assumes nothing is scheduled.

So the smoke test is not "does the app work after the import". It is "does the
state that cannot be regenerated still work", and most of it can only be tested
if it existed **before** the import ran.

### Seed these on the source before importing

Each row is something whose survival is unobservable unless it pre-exists. This
is the list the rehearsal sequence's "set up a member who has a calendar feed"
was the first entry of.

| Seed | Why it has to be there first | What proves it survived |
|---|---|---|
| **An iCal feed subscription**, in a real Google or Apple Calendar, and the member's `calendar_token` written down | The token is the identity inside the URL. Regenerating it breaks 26 of 62 members at once, with no error anywhere | The token is byte-identical after the import, **and** fetching `/api/v1/calendar/feed.ics?token=…` on the new deployment returns that member's events |
| **A web push subscription** — PWA installed, one notification actually received | `push_subscriptions.endpoint` is origin-bound and unique; it cannot be regenerated by us, only by the member revisiting | A real push arrives after the import, not merely a row being present |
| **An upcoming event with mixed RSVPs** — going, maybe, not going, and at least one guest | RSVP state is what members will look at first, and guest rows are a separate table with their own FK remap | The attendee list reads the same on both sides, guests included |
| **A past event with attendance recorded and an achievement earned** | Achievements are scoped and joined on `key`, not id — the one place raw SQL needs its own tenant predicate | The member's achievement list is unchanged, and the count matches v1 |
| **An outstanding invite and a `non_validated` member** | Registration is invite-gated, so a broken invite locks a real person out, and the validation state drives what they can see | The invite link still completes registration on the new deployment |
| **A member with an avatar and a city preference in each city** | `v2-47` found these two tables had never been carried; `v2-24` writes legacy cities into `user_city_preferences` | Avatar renders; each member's city is the one they had |
| **An event that came from the Muse / Facebook sync mid-cycle** | `v2-29`'s sync keeps external ids; an import that drops them makes the next sync create duplicates rather than update | The next sync run updates that event instead of adding a second one |
| **Queued, unsent mail in the dispatcher** | A copied `email_provider_config` row can arrive with overflow **on**, and the queue is what turns that into real sends | Queued rows settle as `BLOCKED`, not `SENT` — see the email guard above |
| **A Google-linked account** | OAuth is per tenant now and `NULL` means off; a linked account with no credentials on the new side cannot sign in | That member signs in with Google on the new deployment |

### Also verify on stage: an invite's entry moves and withdraws (`v2-50`)

Not a seed — there is nothing to carry across the import — but it belongs on
this list, because it is member-held calendar state and it fails the same
silent way the rows above do.

Reported from v1 prod on 2026-11-25 and confirmed here: a published dinner that
moves day stays on the old day in every calendar an invite email put it in, and
a cancelled one is never withdrawn at all. Pressing resync does not help, which
is the part that misleads — resync refreshes the *subscribed feed*, a different
entry from the one the invite created, so a member who resyncs sees the feed
entry correct and concludes the calendar is fine.

**The cutover carries this to DinnerBears members**, and it lands on the group
already most exposed: 26 of 62 keep a calendar, and auto-invite recipients
include members who have never opened the site. So once `v2-50` ships, add it
to the stage pass — publish a dinner to yourself, move it a day, confirm the
entry moves in a real Google Calendar, then cancel it and confirm the entry
goes. Until it ships, treat "moved a published dinner" as a change that has to
be announced by other means.

### Which host the rehearsal tenant keeps decides what the rehearsal can prove

**Decided by Rob, 2026-11-15: keep `stage.dinnerbears.com`.** The rehearsal
tenant is imported onto the stage CommunityEvents deployment but stays on its
own hostname — DNS and an NPM proxy host repoint that name at stage's origin
(port 20025) and v1's stage container stops answering it. This is a materially
better rehearsal than moving it to a `*.stage.communityeventsproject.com` host,
and the reason is worth stating because it is the whole point of the seed list.

**Same host means same origin, so the three silent items become testable.** A
feed URL embeds the host; a push endpoint is bound to the origin; an OAuth
redirect URI is registered against a hostname. Move the tenant and all three
break by construction, whatever the import did — a subscribed calendar simply
stops refreshing, and that is a false alarm rather than a finding. Keep the
host and the rehearsal tests the real thing: the subscription in a real Google
Calendar either keeps refreshing or does not, and the only remaining variable
is whether `calendar_token` survived.

So with this choice the rehearsal is a genuine dress rehearsal for the three
items otherwise listed below as "provable only on production day", and that
section shrinks to nothing. **If the host ever does move**, fall back to testing
the token rather than the client: compare `users.calendar_token` across the two
databases and fetch `/api/v1/calendar/feed.ics?token=…` yourself at the new
host. The host half of the guarantee is then carried by the production decision
not to change hosts, not by anything stage can show.

**Three things move with the host, and each is a separate job:**

- **Mail domain must be set explicitly to `dinnerbears.com`** on the imported
  tenant, and not left to derive. `stage.dinnerbears.com` is a subdomain,
  Email Routing is apex-only, and there is no MX there — so a derived address
  produces the 48-hour Gmail timeout storm documented at length above, which is
  loud for the member and invisible to us. This is exactly the failure that bit
  `stage.rtippenhauer.com` on 2026-10-18.
- **`calendar-stage@dinnerbears.com` currently routes to *v1's* Worker**, whose
  `STAGE_API_URL` is `https://stage.dinnerbears.com` — v1's stage. After the
  repoint that hostname is v2's, so a reply from the rehearsal tenant posts to
  a deployment that no longer serves it. **Repointing that one routing rule at
  `communityevents_calendar` is what makes inbound replies testable**, and it
  costs v1 stage its RSVP-by-reply, which is acceptable — but it must be a
  deliberate step, not a surprise. Leave it alone and inbound is simply
  untested for that tenant; nothing will say so.
- **Email sending is guarded by the host, in the safe direction here.**
  `isOnDeploymentDomain` is false for a `dinnerbears.com` host, so the tenant
  inherits no deployment credentials and cannot fall back to stage's key. That
  is the opposite of the hazard described above, which applies only to a tenant
  moved *onto* a CommunityEvents host. **What is left is the tenant's own
  imported key**: v1's `email_provider_config` row comes across with whatever
  key it held, and in this configuration clearing it is precisely what closes
  the hole. Clear it, and keep the deployment keys out as well — the decision
  to disable mail across stage stands, because it does not depend on which
  host anything ends up on.

### After the import, in this order

1. **Read the container log before anything else.** `[entrypoint] Migrations
   complete.` and the `Datasource` line naming the database you meant. A failed
   migration does not stop the app — it surfaces later as an unrelated 500.
2. **Counts, against v1.** Members, events, venues, RSVPs, achievements. The
   import reports its own; compare them with the source rather than with each
   other.
3. **Email is off before you look at anything else**, if live data is sitting on
   stage. Admin → Email should report no provider available, and
   `resend_overflow_enabled` should be `0` on the imported row. This is the step
   that can do irreversible damage, so it comes before the browsing.
4. **The nine seeds above**, each against its "what proves it" column.
5. **The setup check** (`v2-48`), as the last thing. It is the only test that
   crosses all five mail legs, and on a new deployment it is also the test of
   whether the Cloudflare routing rule exists — which is the piece no code can
   supply and the one that failed on production's first attempt.
6. **Two cities, two members, filtered views.** `v2-24`'s toggle is asymmetric:
   on backfills nulls to the default, off writes only the flag. An imported
   community has `feature_cities` on, so every member, venue and upcoming event
   should already carry a city.

### Preserving v1 event ids — delete, reset, import (2026-11-29)

**Every link in every email DinnerBears has ever sent is `${appUrl}/events/${event.id}`.**
Ids are not preserved by the import: the `IdMap` throws the source id away and
records `oldId -> newId` so foreign keys can be rewritten. Which means that
after a plain import, those links point somewhere else.

Found on stage, and the failure has two shapes with very different costs:

| | Link resolves to | Member sees |
|---|---|---|
| Id belongs to another tenant | refused by tenant scoping | "Event not found" -- honest |
| Id belongs to a **different event in the same tenant** | a valid row | the **wrong dinner**, silently |

The first is what stage produced, because the `events` table already held root
and demo rows so the import started high. **Production is the dangerous case:**
`communityevents` is nearly empty, so imported events take the same low ids v1
used and belong to the same tenant -- scoping cannot refuse them.

**First attempt: procedural, and it is now retired.** The import inserts in
source id order, so an empty table with a reset counter (`ALTER TABLE
<db>.events AUTO_INCREMENT = 0`, since `DELETE` never lowers it and `TRUNCATE`
cannot run against inbound FKs) reproduces v1's numbering exactly. **Verified on
stage 2026-11-29**: tenant 42, ids 1-11, all eleven matching v1 on title and
date; a run without the reset produced 12-22, contiguous and aligned with
nothing.

It worked on stage only because stage was gapless, which was luck. The invariant
it rests on:

```sql
SELECT MIN(id) lo, MAX(id) hi, COUNT(*) n,
       (MAX(id)-MIN(id)+1) = COUNT(*) AS gapless
FROM dinnerbears.events;
```

**Measured against production 2026-12-01: `lo = 1, hi = 89, n = 36,
gapless = 0`.** 53 holes. Insert order would number those 36 dinners 1..36, so
ids agree up to the first gap and silently diverge after it -- which is worse
than wholesale breakage, because the early ones keep working and suggest the
rest do too. The procedural trick is therefore **unusable on production** and
the AUTO_INCREMENT step is gone from the running order.

**The fix is `--preserve-event-ids`.** `eventsPlan`'s transform writes
`id: Number(row['id'])` when the flag is set, which makes the `IdMap` an
identity map for events, so every RSVP, comment, rating and guest link still
resolves through the same code path. MySQL raises AUTO_INCREMENT past the
highest imported id by itself, so **nothing is reset by hand** -- doing so now
would be wrong, not merely redundant.

Off by default, because renumbering is the correct default: an id is an internal
handle, and a deployment already hosting a community has rows occupying the id
space. Three things follow:

- **The target's `events` table must be globally empty**, not merely empty for
  the new tenant. `id` is a primary key, so another community's dinners collide
  too. The script counts rows inside `runUnscoped` before reading anything --
  the scoping extension would otherwise answer for the tenant being created,
  which has none by definition, so the check would pass and the insert would
  still collide.
- **The guard runs on a dry run as well as a live one.** A dry run that passes
  where the real run would fail is worse than no check.
- **This flag can never be used on a deployment with a second community.** That
  is the same one-off reasoning the whole import rests on; it is a constraint,
  not a defect.

The e2e suite deliberately imports into a deployment that already holds another
tenant's event, so it exercises the default path. The flag is unit-tested both
ways (`runner.spec.ts`), and like every data-moving change here it is proven
against populated data by hand on stage or not at all.

Verify afterwards rather than assuming:

```sql
SELECT v1.id, (v1.title = v2.title AND v1.event_date = v2.event_date) AS matched
FROM dinnerbears.events v1
LEFT JOIN communityevents.events v2 ON v2.id = v1.id AND v2.tenant_id = <id>
ORDER BY v1.id;
```

**Only `events` needs this.** v1 emitted `/announcements/${a.id}` and
`/members/${user.id}` once each, and `/locations/${filename}` is an image path,
not a route. Preserving user ids would mean renumbering around the root
tenant's real accounts, which cannot be deleted, for one rarely-used link.

**What id alignment fixes for free:** `notifications.action_url` is copied
verbatim by the import and holds `/events/<v1 id>`, so aligned ids make those
correct with no remapping. And `parseEventUid` already accepts v1's
`dinnerbears-event-N@dinnerbears.com`, so an RSVP reply to a **pre-cutover
invite** parses and now resolves to the right dinner.

**What it does not fix:** outbound UIDs still use the v2 format, so a member's
existing invite entry is not updated -- they get a second one beside it. Lost
RSVPs were the fear; duplicates are the reality. See the deferred section.

### Repeat these three on production day anyway

With the rehearsal keeping `stage.dinnerbears.com`, these are no longer
untestable — they are rehearsed. They stay on the list because each one depends
on per-host registration that the rehearsal proves the *mechanism* of rather
than the production instance of:

- **A real subscribed calendar still refreshing**, in a client that was
  subscribed before the cutover. Same token, and now also the same host.
- **A real push notification arriving** at a device registered against v1.
  Production and stage are different origins, so a stage pass does not carry.
- **Google sign-in.** The redirect URI is registered per client against a
  hostname, and `www.dinnerbears.com` is a different entry from
  `stage.dinnerbears.com` — the mismatch only appears against the real one.

All three are loud enough to fix the same evening if checked deliberately, and
all three are silent for weeks if not. The rehearsal's job is to make sure the
only thing that can be wrong on the night is a registration, not the design.

---

### Entries an invite already created do not survive the cutover (2026-11-29)

**Found while seeding the rehearsal.** This is not a bug to fix before the
weekend; it is a consequence to decide about and to tell members.

The calendar UID is derived from the event **id**, and the two deployments do
not share a scheme:

```
v1:  UID:dinnerbears-event-<id>@dinnerbears.com
v2:  UID:communityevents-event-<id>@communityeventsproject.com
```

The import does not preserve ids either — every event row is written with a new
one and the old value lives only in the id map
(`api/src/import/plan/events.ts`). So a dinner's UID changes on **both** counts
at once, and **v2 can never address an entry a v1 invite email created**.

`v2-50` does not help here. It makes a move or a cancellation reach the entries
*v2* created; it has no way to reach entries that predate the cutover.

**What members see.** For any dinner still upcoming on cutover day, every
auto-invited member keeps a stale entry that will never move and never
disappear. A re-invite sent from v2 lands **beside** it as a second entry rather
than replacing it. This hits the group the smoke test already calls most
exposed — 26 of 62 keep a calendar, and auto-invite reaches members who have
never opened the site.

**A decline of one of those old entries is lost twice over.** The reply carries
a `dinnerbears-event-…` UID, which v2's parser does not match, *and* it is
addressed to v1's organizer, `calendar-stage@stage.dinnerbears.com` on stage or
`calendar@dinnerbears.com` on production. Filed as `unknown_uid` at best,
silently dropped at worst. The member believes they have declined.

**Subscribed feeds are unaffected.** A feed is regenerated wholesale on every
fetch and `calendar_token` survives the import, so those entries self-heal.
The damage is confined to invite-created entries.

**Mitigations, in order of preference:**

1. **Cut over when little is published ahead.** The blast radius is exactly
   "upcoming published events × members auto-invited to them". With nothing
   upcoming it is zero.
2. **Say so in the 2.0 announcement**: "if a dinner is on your calendar twice,
   delete the older one" — and send it *before* the first post-cutover publish,
   not after.
3. Re-inviting from v2 after the import is worth doing anyway, so that future
   moves and cancellations reach members. It does not clean up the duplicates.

**Not recommended:** preserving v1 ids through the import. Event ids are a
single auto-increment sequence shared by every tenant on the deployment, so
they would collide with rows that already exist.

#### Related: v1 stage's `BASE_DOMAIN` is below the apex

`dinnerbears_stage`'s container has `BASE_DOMAIN=stage.dinnerbears.com`, so its
organizer address derives to `calendar-stage@stage.dinnerbears.com`. The
subdomain has MX at Cloudflare, so a reply is **accepted**, but the routing rule
is on the apex address — and an address with no matching rule is eaten by the
zone catch-all. Mail accepted, no bounce, nothing in the inbound log.

**Inbound calendar replies have therefore never worked on v1 stage.** Recorded
here so that a failed decline during the rehearsal is not misread as a v2
defect. v2 stage is configured correctly (`BASE_DOMAIN=communityeventsproject.com`,
the apex), and its organizer address has a rule on that zone.

## What is explicitly deferred

`v2-15` (operator wizard), `v2-16` (handbook), `v2-17` (validation trail),
`v2-18`–`v2-23` (media, CMS, blocks, menus, discussion, photos), `v2-26` (dark
backgrounds), `v2-28` (SEO and link previews), `v2-30` (ban records), and the
unification half of `v2-27`.

`v2-31` (a real email log) is not a blocker but is wanted early — the admin
screen caps at 100 rows with no search, which stops answering "did this member
get their invite" at DinnerBears' volume within a couple of days.

---

## Open questions

1. ~~**How many cities does each source deployment actually carry?**~~
   **Answered by the one-tenant decision.** This was written when the plan was
   two tenants, where "one city each" would have made v2-24's multi-select dead
   weight. v1's single database already holds **both Cincinnati and Dayton**, so
   the imported tenant is multi-city on day one and the multi-select is required
   rather than speculative — a member wanting Dayton only, or both, is the
   ordinary case immediately. (Nothing "merges": there was only ever one
   deployment.)

   Each imported member has exactly one legacy city, so each gets one row in
   `user_city_preferences` — the earlier claim here, that a member with accounts
   in both databases would import with two, was a consequence of the
   two-database error and is withdrawn.
2. **The automation-account conflict** in `v2-29` — relax "one non-human account
   per tenant", or model integration accounts separately.
3. **How long the old v1 deployments stay up** after cutover as a rollback path.
4. **Email retention** (`v2-31`) — how long a sent row and its rendered body are
   kept, now that the log is a feature rather than a queue.
5. ~~**How an address held in both source databases becomes one account**~~ —
   **void, 2026-10-14.** There is one source database; see change 2.
6. ~~**Does v2 continue v1's version numbering?**~~ — **answered, 2026-10-14:
   yes.** v1's notes import with their real dates and a single `2.0` note
   follows them.
6. ~~**Which host survives**~~ — **answered, 2026-10-14.**
   `www.dinnerbears.com` is live and survives as the tenant's host;
   `stage.dinnerbears.com` is v1's test deployment and is the natural import
   rehearsal target. The city subdomains are unused and simply go.
7. ~~**Does the import preserve `users.calendar_token` and
   `push_subscriptions.endpoint`?**~~ — **measured 2026-10-14: 26 of 62
   members have a calendar feed, 3 have push.** Both become requirements;
   `REQ-IMPORT-01` still says nothing about either, and push additionally needs
   v1's VAPID keypair carried into production's env.
6. **Does v2 continue v1's version numbering at cutover**, or start fresh? See
   the release-notes section.
