# Cutover runbook — DinnerBears v1 → CommunityEvents v2

**Written to be executed, not read.** Every command is copy-pasteable and every
check has an expected value. The reasoning lives in `docs/CUTOVER_PLAN.md`; if
something here looks wrong, that is the file to argue with.

Run the whole thing on **stage first**, then production. The two column sets
below differ in more than the name — the stage upload mount is `upload`,
singular, where every other mount is `uploads`.

---

## The four things that are true before you start

| | |
|---|---|
| Deployed image | `379c357`, digest `sha256:94a08b9ba1b52601d352d5a3351d4f72003c146815a5a51b3bd68a2d6520883d` — **stage and prod are the same digest** |
| Already imported | prod tenant **#9**, stage tenant **#43**, from before v1 stopped. **Both get deleted and re-imported below**, because the source has drifted since. |
| Event ids | Proven: 36/36 preserved, sparse across 1–89. `--preserve-event-ids` is required on every import from here on. |
| Live traffic | Still v1 on both hosts. Nothing has cut over. |

**Do not rebuild the image.** Promote the digest above. A rebuild from the same
commit is not the same image, and one broke both deployments on 2026-12-01 —
see "What the first attempt found" in `CUTOVER_PLAN.md`.

### Names and paths

| | Stage | Production |
|---|---|---|
| v1 container | `dinnerbears_stage` | `DinnerBears-production` |
| v2 container | `CommunityEvents-v2-Stage` | `CommunityEvents-v2-Prod` |
| v1 database | `dinnerbears_stage` | `dinnerbears` |
| v2 database | `communityevents_stage` | `communityevents` |
| Host | `stage.dinnerbears.com` | `dinnerbears.com` (+ `www`) |
| v1 uploads | `/mnt/user/appdata/dinnerbears_stage/uploads` | `/mnt/user/appdata/dinnerbears/uploads` |
| v2 uploads | `/mnt/user/appdata/communityevents_stage/upload` | `/mnt/user/appdata/communityevents/uploads` |

**Every container reports `unhealthy`, including v1.** That is the `Dockerfile:68`
healthcheck probing `localhost`, which resolves to `::1` while nginx binds IPv4
only. Cosmetic. Do not chase it, and do not treat `Up` + `unhealthy` as a
problem.

**The Unraid web terminal does not work** (nginx/nchan crash loop). Use SSH:

```sh
ssh root@192.168.2.241
```

---

## Step 1 — Pre-flight (v1 still serving, no outage)

**1a. Confirm what is live.**

```sh
curl -s https://stage.communityeventsproject.com/api/v1/health
curl -s https://www.communityeventsproject.com/api/v1/health
```

`gitCommit` must read `379c3575810fec1c0c02d62ef7591990428f49c1` on both. If it
does not, pull and restart rather than rebuilding:

```sh
docker pull rtippenhauer/community-events:v2-stage && docker restart CommunityEvents-v2-Stage
docker pull rtippenhauer/community-events:v2-prod  && docker restart CommunityEvents-v2-Prod
```

**1b. Confirm the migrations actually ran.** The entrypoint does not fail the
container on a failed migration, so a half-migrated database serves traffic and
surfaces much later as an unrelated 500.

```sh
docker logs CommunityEvents-v2-Prod 2>&1 | grep -F '[entrypoint]' | tail -5
```

Wants `[entrypoint] Migrations complete.`

**1c. Confirm the source credential is read-only.** The import proves this
against the server and hard-fails otherwise, so a wrong credential costs you
the run.

```sql
-- Expect: SELECT only. Any INSERT/UPDATE/DELETE/ALTER grant fails the import.
SHOW GRANTS FOR 'readonly'@'%';
```

---

## Step 2 — Delete the stale v2 community (v1 still serving, no outage)

Tonight's import predates v1 stopping, so it is already behind. Re-running
against the same target is refused by design, so the old community has to go
first. **Do this before taking traffic off v1** — it costs nothing while v1 is
still the live site.

In the v2 admin UI, as system admin, three gates in order:

1. **Suspend** the community — delete refuses anything not already
   `suspended`: *"Suspend this community first. Deleting is permanent, so
   taking it offline is a separate step."*
2. **Delete** it
3. **Retype the domain** to confirm. It is stored **bare and lower-cased**, so
   production is `dinnerbears.com`, not `www.dinnerbears.com` — though the
   prefix is stripped before comparing, so either works. The dialog quotes the
   exact string it wants.

(The third gate — never the root tenant — is structural and cannot be waived.)

Then confirm it is gone, and — the part that matters for
`--preserve-event-ids` — that the `events` table is empty **across every
tenant**, because `id` is a primary key and another community's dinners occupy
ids too.

```sql
-- Production. Expect 0 rows from the first, and total_events = 0.
SELECT id, slug, domain, status FROM communityevents.tenants WHERE slug = 'dinnerbears';
SELECT COUNT(*) AS total_events FROM communityevents.events;
```

```sql
-- Stage. Expect 0 rows from the first, and total_events = 0.
SELECT id, slug, domain, status FROM communityevents_stage.tenants WHERE slug = 'dinnerbears';
SELECT COUNT(*) AS total_events FROM communityevents_stage.events;
```

**If `total_events` is not 0**, find out whose they are before deleting
anything:

```sql
SELECT tenant_id, COUNT(*) AS n, MIN(id) AS lo, MAX(id) AS hi
FROM communityevents.events GROUP BY tenant_id;
```

**Do NOT reset `AUTO_INCREMENT`.** It was part of the old procedure and is now
wrong — ids are written explicitly and MySQL raises the counter past the
highest one by itself.

---

## Step 3 — Drain v1's mail queue (v1 still serving, no outage)

Anything unsent when v1 stops is lost: `email_queue` is not imported.

```sql
-- Production. Run against dinnerbears; swap in dinnerbears_stage for stage.
SELECT status,
       SUM(send_after IS NULL OR send_after <= NOW()) AS due_now,
       SUM(send_after > NOW())                        AS scheduled_later,
       COUNT(*)                                       AS total
FROM dinnerbears.email_queue
GROUP BY status;
```

**This query is written from v2's schema. v1 may have no `sending` state and no
`send_after` column — if it errors, drop the offending column and re-run.**

The gate is **`due_now = 0` for `pending`**. Reading it:

- **`scheduled_later` never drains.** The dispatcher ignores a pending row
  whose `send_after` is in the future. Do not wait on it — decide what those
  rows are, because they die at the import either way.
- **`sending` needs ~10 minutes.** `STALE_CLAIM_MS` is 10 min; a claimed row
  only returns to `pending` after that, then waits for the next run. Such a
  row may already have been delivered, so a re-send can double-send.
- **`failed` and `cancelled` are terminal.** Never retried. Ignore them.
- **Do not disable v1's email to stop new mail.** That stops the dispatcher, so
  pending rows can never reach `sent` and this gate becomes unreachable.
  Stopping the container (step 5) does everything disabling was for.

Traffic is still live here, so you may never hit a clean zero. Get it small and
move on; step 5 is the real gate.

---

## Step 4 — Flip traffic to v2 — **OUTAGE STARTS**

In NGINX Proxy Manager, repoint the host at the v2 container:

- Stage: `stage.dinnerbears.com` → `CommunityEvents-v2-Stage`
- Production: `dinnerbears.com` **and** `www.dinnerbears.com` → `CommunityEvents-v2-Prod`

From here until step 9 the site answers "community not found". That is the
deliberate trade: nothing can be written to v1 after this point, so nothing is
lost.

**`www` must not redirect to the apex.** Cloudflare's reply Worker POSTs to
`https://www.dinnerbears.com` and a 301 turns its POST into a bodyless GET,
silently dropping the RSVP.

---

## Step 5 — Final drain, then stop v1

Give v1 one dispatcher cycle to clear whatever a cron queued, then re-run the
step 3 query. Now it must be clean: `due_now = 0`, nothing in `sending`.

```sh
# Production
docker stop DinnerBears-production

# Stage
docker stop dinnerbears_stage
```

This kills v1's dispatcher and its crons. **It does not block the import** —
the import opens its own `mysql2` connection to the v1 *database*, which lives
in the MySQL container and stays up.

---

## Step 6 — Run the import

Dry run first. It reads every row, resolves every foreign key and writes
nothing.

```sh
docker exec \
  -e SOURCE_DATABASE_URL='mysql://readonly:PASSWORD@192.168.2.241:3306/dinnerbears' \
  -e ALLOW_IMPORT='communityevents' \
  -e TENANT_SLUG='dinnerbears' \
  -e TENANT_DOMAIN='www.dinnerbears.com' \
  CommunityEvents-v2-Prod \
  node dist/import-dinnerbears.js --dry-run --preserve-event-ids
```

Then live — same command, `--dry-run` removed:

```sh
docker exec \
  -e SOURCE_DATABASE_URL='mysql://readonly:PASSWORD@192.168.2.241:3306/dinnerbears' \
  -e ALLOW_IMPORT='communityevents' \
  -e TENANT_SLUG='dinnerbears' \
  -e TENANT_DOMAIN='www.dinnerbears.com' \
  CommunityEvents-v2-Prod \
  node dist/import-dinnerbears.js --preserve-event-ids
```

Stage equivalents:

```sh
docker exec \
  -e SOURCE_DATABASE_URL='mysql://readonly:PASSWORD@192.168.2.241:3306/dinnerbears_stage' \
  -e ALLOW_IMPORT='communityevents_stage' \
  -e TENANT_SLUG='dinnerbears' \
  -e TENANT_DOMAIN='stage.dinnerbears.com' \
  CommunityEvents-v2-Stage \
  node dist/import-dinnerbears.js --dry-run --preserve-event-ids
```

Notes that matter:

- **`--preserve-event-ids` is mandatory.** Without it 36 dinners get ids 1–36
  against real ids spread over 1–89, and an RSVP reply to an old invite is
  filed against the wrong dinner.
- **It must run inside the container.** It writes encrypted columns and needs
  `SECRET_ENCRYPTION_KEY` from the appdata `.env`. Run it from elsewhere and
  the ciphertext cannot be read back.
- **`node dist/import-dinnerbears.js`, not `npm run import:dinnerbears`** —
  the ts-node path fails on Node 24.
- Add `--explain` only if you want the exclusion reasons; it is 60 lines ahead
  of the part you care about.
- The image is Alpine: `sh`, never `bash`.

**Write down the tenant number it prints** (`=== Import complete — tenant #N ===`).
Everything below needs it. If you lose it:

```sql
SELECT id, slug, domain, status FROM communityevents.tenants WHERE slug = 'dinnerbears';
```

### Expected output

`Validation: 0 error(s)`, and `imported + skipped` equal to the source total.
These are **expected and not faults**:

| What it says | Why |
|---|---|
| 3 rows skipped — `feedback_notes`/`feedback_upvotes` point at feedback that "was not imported" | Those parents became `system_reports` rows, which has no notes or upvotes columns. The parent *was* imported, into a different table. 2 admin notes and 1 upvote are lost by design. |
| 13 `audit_log.user_id` written as NULL | Those members were hard-deleted from v1 and their audit rows outlived them. Pre-existing damage in v1, surfaced not created. |
| `email_provider_config` imported without credentials | Deliberate. Step 9 sets them. |

---

## Step 7 — Verify the import

**7a. Event ids — the one that matters.** Substitute your tenant number.

```sql
SELECT COUNT(*)                                                   AS v1_events,
       SUM(v2.id IS NOT NULL)                                     AS ids_matched,
       SUM(v1.title = v2.title AND v1.event_date = v2.event_date) AS content_matched,
       MIN(v2.id) AS lo, MAX(v2.id) AS hi
FROM dinnerbears.events v1
LEFT JOIN communityevents.events v2 ON v2.id = v1.id AND v2.tenant_id = <TENANT_ID>;
```

Want all three counts equal to the v1 event count, `lo = 1`, and **`hi = 89`**.

**`hi` equal to the row count means the flag did not take** — the ids were
renumbered. Stop, delete the community, and re-import with the flag.

**7b. Calendar tokens.** The import warns about this and cannot check it
itself. The failure is silent: a member's calendar feed just stops updating.

```sql
-- Must equal the "N imported member(s) carry a calendar_token" number
-- the import printed.
SELECT COUNT(*) AS v1_tokens FROM dinnerbears.users WHERE calendar_token IS NOT NULL;
```

**7c. Row-level spot check.**

```sql
SELECT
  (SELECT COUNT(*) FROM communityevents.users      WHERE tenant_id = <TENANT_ID>) AS users,
  (SELECT COUNT(*) FROM communityevents.events     WHERE tenant_id = <TENANT_ID>) AS events,
  (SELECT COUNT(*) FROM communityevents.event_rsvps WHERE tenant_id = <TENANT_ID>) AS rsvps,
  (SELECT COUNT(*) FROM communityevents.locations  WHERE tenant_id = <TENANT_ID>) AS locations;
```

Compare against the import's table. Production as of 2026-12-01: 62 users,
36 events, 339 rsvps, 213 locations.

---

## Step 8 — Copy the uploads

The import does not copy files. Profile photos live in the root of the mount,
so copy the directory *contents* including root-level files.

```sh
# Production
cp -an /mnt/user/appdata/dinnerbears/uploads/. /mnt/user/appdata/communityevents/uploads/

# Stage — note the v2 side is "upload", singular
cp -an /mnt/user/appdata/dinnerbears_stage/uploads/. /mnt/user/appdata/communityevents_stage/upload/
```

`-n` so a re-run never overwrites. Confirm from inside the container rather
than trusting the paths above:

```sh
docker exec CommunityEvents-v2-Prod sh -c 'ls /app/uploads | head; echo "---"; ls /app/uploads | wc -l'
```

---

## Step 9 — Configure, then log in

**9a. Log in** at the host with your **existing v1 password** — `password_hash`
is imported, so there is nothing to reset.

**Then open DevTools → Application → Cookies and confirm there is exactly ONE
`access_token`.** Two means a v1 cookie survived: v1 scoped its cookie to
`BASE_DOMAIN`, v2 sets host-only, and a host-only `Set-Cookie` cannot overwrite
a domain-scoped one, so they sit side by side and the browser sends both. The
server reads whichever comes first and the dead v1 token wins — a correct
password appears to work and the session never sticks, with nothing in any log.
**Incognito working while the normal window fails is the signature.**

This is what rolled back the 2026-12-04 production attempt. v1 production's
cookie was on `.www.dinnerbears.com`, and `legacyCookieDomainsForHost` stripped
the `www.` before building its clear list, so it named a domain no cookie was
ever on. Fixed in `bugfix-legacy-www-cookie-domain` — the host is now emitted
alongside each parent. **Check anyway**: the clear list is derived from the
request host, and a community whose v1 `BASE_DOMAIN` pointed somewhere else
again is still unclearable from here.

**9b. Brevo** — Admin → Email. Enter the API key, the From address, **and
switch the provider on**. The import deliberately brings the config across with
the key withheld and both providers off, so **mail does not work until you do
this**, and registration, verification and password resets are all mail.

The toggle is a *separate field from the key*, and entering a key does not flip
it. Confirmed on stage, 2026-12-04: key and sender set, `brevo_enabled = 0`, and
the result was an invitation stuck at `blocked` with
`No provider available or daily limit reached`.

**The Setup check does not prove this.** It can report "mail works both ways"
while every queued message is dead, because an immediate send
(`sendNowOrThrow` → `brevo.send`) gates only on `isConfigured()` — key plus From
address — and never reads `brevoEnabled`. Only the dispatcher reads the flag.
So after enabling, **prove a queued message sends**: invite somebody and watch
the Email Log row reach `sent`. The self-test alone is not evidence.

**A `blocked` row never retries.** The sweep claims `status: PENDING` only, and
the admin "retry failed" button covers `FAILED`, not `BLOCKED`. Anything blocked
before you fixed the toggle stays blocked forever — re-send it from the UI, or
`UPDATE email_queue SET status='pending', attempts=0, error_message=NULL WHERE
id=? AND status='blocked'`.

**9c. Google OAuth** — Admin → the community's integrations. `tenant_secrets`
is not imported, so these are entered by hand. Redirect URIs must match the
live host.

**9d. VAPID** — web push needs this deployment to carry **v1's** keys or every
existing subscription is dead. Prod was confirmed matching on `BNgDaojn…`;
check rather than assume.

**9e. Contact addresses and inbound mail — order matters.** Admin → Settings,
"Contact Addresses". Four keys, all blank by default and all inheriting the
deployment's values, which is why a DinnerBears calendar entry otherwise tells
members to reply to `hello@communityeventsproject.com`.

Set **Support / reply-to** to `hello@dinnerbears.com`. Verified 2026-12-04 to
forward to `rtippenhauer+hellodinnerbear@gmail.com`, so it is a real mailbox.

**Do not set Mail domain until the Worker is repointed.** Setting it moves the
calendar organizer and event organizer too, and
`calendar@dinnerbears.com` currently routes to **v1's** Worker
(`dinnerbear_calendar`), which POSTs to v1's API. Replies would not bounce —
they would be accepted and filed against v1, with Cloudflare reporting them
Handled. A silent wrong-system delivery, which is harder to spot than an error.

`API_URL` on `communityevents_calendar` is already
`https://communityeventsproject.com` (confirmed 2026-12-04), so there is
nothing to set there.

**Repointing `calendar@dinnerbears.com` is REQUIRED, and not because of Mail
domain.** Every invitation v1 already sent carries
`ORGANIZER: calendar@dinnerbears.com`. Once v1 stops, a member pressing Accept
on any of those mails that address — which still routes to `dinnerbear_calendar`
and a dead v1 API. Repoint it to `communityevents_calendar` (Cloudflare →
dinnerbears.com → Email → Email Routing) **at cutover, after v1 stops** — until
then that address is v1's and must keep working.

Once repointed, replies to old invitations resolve correctly: the address is not
`calendar-stage@`, so the Worker posts to `API_URL`; `parseEventUid` accepts
v1's legacy `dinnerbears-event-N@dinnerbears.com` form; and `--preserve-event-ids`
means `N` still names the right dinner. The event is found via `runUnscoped`, so
the host being `communityeventsproject.com` is a logged note, not a failure.

**Mail domain is optional polish and goes last.** Blank works — that is what
stage runs. The only difference is the organizer address in entry metadata,
which most clients never surface; members see the reply-to. Defer it to a quiet
week rather than spending cutover night on it.

Both zones carry a catch-all `drop`, so every address needs its own explicit
rule — there is no inheritance to fall back on.

**9f. Facebook sync.** The import carries `facebook_accounts` across verbatim,
including stale test rows. Stage's import brought over a "Zqx Testperson" from
September 2026. Before the first prod sync, list them so the review queue holds
no surprises:

```sql
SELECT id, display_name, facebook_user_id, status, user_id, created_at, last_seen_at
FROM facebook_accounts ORDER BY last_seen_at DESC;
```

Anything stale and `unmatched` should be marked `not_member` — **still counted
in the headcount**, but out of the queue. Do not delete the row; the next sync
recreates it from the same `facebook_user_id`.

Note also that `recordSeen` trusts the payload completely: whoever holds the
Muse token can introduce a person who was never in the Facebook group, and they
will count toward a restaurant booking. Treat the Muse token as a real
credential.

---

## Step 10 — Test

Ordered so each failure points somewhere specific.

**10a. Reply path, cheap check.** Run from your workstation, not the server —
the point is to traverse NGINX the way Cloudflare's Worker will.

```sh
curl -i -X POST https://www.dinnerbears.com/api/v1/calendar/rsvp-reply \
  -H 'Content-Type: application/json' -d '{"raw":"x"}'
```

**`401` is the pass** — the request reached Nest and the secret check ran. A
`301` means `www` redirects and every RSVP reply will be dropped. A `200` or
`500` means something else is wrong.

**10b. Mail round trip — the only check that proves all five legs.** Admin →
Email → run the provider self-test, then **reply to the invite it sends you**.
Watch for it landing:

```sh
docker logs -f CommunityEvents-v2-Prod 2>&1 | grep -i 'rsvp-reply'
```

Wants `rsvp-reply: self-test reply N for tenant <id>`. Nothing else proves the
inbound chain; mailing members does not.

**10c. Old invite link.** Open a real pre-cutover invite email and click
through to the event. It must open **the right dinner**. This is the acceptance
test for the whole event-id exercise.

**10d. The rest.**

| Check | Pass condition |
|---|---|
| Login, email + password | Existing v1 password works |
| Google OAuth — fresh sign-in | Lands signed in |
| Google OAuth — connect while signed in | Links to the existing account, no second account |
| Google OAuth — already-linked account | Signs in |
| Push notification | Arrives on a device subscribed under v1 |
| Calendar feed | Loads on a phone, events present |
| Announcement | Posting one sends a push naming the brand, not a placeholder |
| Profile photos | Render (step 8 worked) |
| Member list | Count matches step 7c |

**10e. No stray mail.** v1 is stopped, so nothing should be sending from it.
Confirm v2 is the only dispatcher running:

```sh
docker ps --format '{{.Names}}' | grep -iE 'dinnerbear'
```

Should print nothing for production.

---

## Rollback

Fast, and available at every step until you are satisfied.

**Traffic only** (v2 is broken, v1's data is still intact and current):

```sh
docker start DinnerBears-production
```

Then repoint NGINX Proxy Manager back to the v1 container. v1's database was
never written to — the import's credential is read-only — so v1 comes back
exactly as it was, minus anything members did on v2 in the meantime.

**Image rollback** (a bad deploy rather than a bad import):

```sh
docker pull rtippenhauer/community-events@sha256:2b75224869ccce20e9121bdbe7282134a64604746b1892eb9b9e43dc149de851
docker tag  rtippenhauer/community-events@sha256:2b75224869ccce20e9121bdbe7282134a64604746b1892eb9b9e43dc149de851 rtippenhauer/community-events:v2-prod
docker restart CommunityEvents-v2-Prod
```

**Import rollback:** suspend → delete → retype the domain, confirm
`COUNT(*) FROM events` is 0, and re-import. The source is untouched, so this is
repeatable as often as needed.

---

## Known, accepted, not to be fixed on the day

**Calendar entries re-create themselves once.** v1 emitted
`dinnerbears-event-N@dinnerbears.com`; v2 emits
`communityevents-event-N@communityeventsproject.com` — the platform's domain on
purpose, so a community changing its domain does not re-identify every event it
ever published. A UID is a calendar entry's identity, so subscribed members will
see their existing entries drop and the new ones arrive. Because
`--preserve-event-ids` keeps `N` identical, it is a one-time re-create rather
than duplicates, though alarms may re-fire once. Worth one sentence in the
cutover announcement.

Replies are unaffected: `parseEventUid` accepts both the v2 form and v1's legacy
`dinnerbears-event-N@dinnerbears.com`, so invitations already sitting in members'
mailboxes still resolve.

- **Duplicate calendar entries (`v2-53`).** Outbound UIDs use the v2 format, so
  a member's existing invite entry is not updated — they get a second one
  beside it. **Do not re-send invites to fix it**: a resend duplicates every
  upcoming event on every member's phone and the reply path does not need it.
- **The email log does not survive.** `email_queue` is not imported; v1's send
  history ends at cutover.
- **`LEGAL_ENTITY_NAME` is deployment-wide** and set to `Dinnerbear.Com LLC` —
  correct for DinnerBears, wrong for any other community on the deployment.
- **No Cloudflare change is required.** v2 stamps `calendar@dinnerbears.com` as
  the invite ORGANIZER, which the existing routing rule already serves. Moving
  both addresses onto `communityevents_calendar` is tidier (no hardcoded
  fallback host) but is not a blocker.
- **A missing or wrong mail route fails silently.** Cloudflare's catch-all
  accepts and discards: no bounce, no Worker invocation, nothing in the app
  log. Verify by sending a real reply (10b), never by reading the rule list.
