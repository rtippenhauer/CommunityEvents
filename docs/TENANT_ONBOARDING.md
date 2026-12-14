# Onboarding a community

*The manual, provider-side setup behind a new community: the DNS it needs, the
email account that sends its mail, inbound routing, and Google sign-in. None of
this is automated, and some of it cannot be — verifying a domain means proving
you control it.*

Written against Brevo and Cloudflare because that is what this project uses. If
a community wants a different provider, the shape of the work is the same
(authenticate a sending domain, point inbound mail somewhere, hand the app a
key) and we will deal with the specifics then.

## What a community needs

| | Who does it | When |
| --- | --- | --- |
| A web host (`dayton.example.com`) | Operator | Before creating the tenant |
| A mail domain | Operator or community | Before it sends anything |
| A sending account (Brevo) | Whoever pays for it | Before it sends anything |
| Inbound routing (Cloudflare) | Operator | Before anyone replies to it |
| Google sign-in | Community | Optional — email/password always works |

The web host and the mail domain are **separate settings and usually different
values**. That is deliberate, and it is the single most common thing to get
wrong, so it has its own section below.

---

## 1. The web host

A community is reached at a subdomain of the deployment's domain — say
`dayton.communityeventsproject.com`. Point an A/CNAME record at the same place
the deployment already lives; the app resolves which community a request belongs
to from the `Host` header, so nothing else is needed.

`www.<domain>` and `<domain>` are the same community — the app strips `www.`
before looking a host up, and the database physically refuses to store a domain
carrying that prefix, so the two can never become separate rows.

Unrecognized subdomains return 404. There is no wildcard behaviour to rely on.

## 2. The mail domain — do not reuse the web host

**A community's mail domain is not derived from its web host, and you should not
set it to one.**

The reason is DNS. A tenant subdomain like `dayton.example.com` publishes an A
record so the site resolves. It almost certainly publishes no MX record, no SPF
and no DKIM. Send `hello@dayton.example.com` from it and the mail either fails
SPF at the receiver or bounces silently — and *silently* is the problem, because
the send succeeds as far as the app is concerned.

So pick one of:

- **Share the deployment's mail domain** (`hello@example.com`). Simplest, and
  right when the operator runs the mail for every community. The tenant creation
  dialog prefills this when the new community is a subdomain of the deployment.
- **Give the community its own domain** (`hello@daytondinners.org`). Right when
  the community owns its identity and its own provider account.

Either way it is set explicitly — as `mail_domain` when the community is
created, or later in that community's **Site Settings**. Leaving it blank
inherits the deployment default, which is correct for most communities.

Contact addresses (`hello@`, `calendar@`, `noreply@`) resolve most-specific
first: the community's own address, then a derivation from its mail domain, then
the deployment's env var. Blank means inherit.

## 3. A Brevo account

### One account per community, or one shared — which you get depends on the domain

`email_provider_config` is per-community as of v2-9: a community can hold its
own Brevo key, sending identity and daily quota.

**Whether it may fall back to the deployment's account depends on whose domain
it is on (v2-12):**

| The community is on | Falls back to the deployment's Brevo account |
| --- | --- |
| a subdomain of this deployment | yes — sets nothing and it just sends |
| its own domain | **no — it must set its own key** |

Same rule as Google sign-in, and for the same reason. A community at
`dayton.<deployment host>` visibly *is* this platform, so mail from the
deployment's address describes it accurately. A community on its own domain
presents as its own entity, where it does not — and its Brevo account would be
the one that has verified its sending domain in any case.

> **A community on its own domain cannot send anything until its key is set.**
> Not reduced — inert. Registration is invite-gated, and invitations, address
> verification and password resets are all mail, so there is no way to join it
> or get back into it. Admin → Email says so in place of the usual "falls back
> to the env var" hint. Set the key as part of creating such a community, not
> afterwards.

One account authenticates **many sending domains**, so a second Brevo account is
not needed just to send from a second domain — and Brevo's terms limit a user to
one account without prior authorization. But a community on its own domain needs
its own **key** regardless, which in practice means either its own account or a
key issued from yours.

### The API key: no expiry, but it is not permanent either

Brevo lets you set an expiry when creating a key (7 days to 1 year) or choose
**no expiration**. Choose no expiration. Nothing in this codebase can reissue a
Brevo key — their API has no endpoint for it, so replacing one is always a human
in their dashboard — and an expiry date on a credential nobody can auto-rotate
is a scheduled outage waiting for somebody to be paying attention that week.

**But Brevo deactivates a key after 90 days of inactivity**, whatever expiry was
chosen. That is a real hazard for a community that sends little — a demo, a test
community, one between seasons — because nothing here changes and mail simply
stops. Two things soften it:

- Admin → Email shows when the key was set and when the community last sent
  successfully, and warns after 60 quiet days rather than at 90, when a warning
  would arrive with the failure.
- The monthly webhook rotation calls Brevo's API with that community's key, which
  should itself count as activity. Treat that as likely rather than guaranteed —
  the warning above is the thing to act on.

The **webhook token is the opposite case**: this deployment mints it, so it is
rotated automatically every 30 days with no expiry to track and nothing to
re-enter. See "Deliverability webhook" below.

**Stage and production should not share one Brevo account.** They are separate
deployments with separate databases, and three things in Brevo are account-wide:

1. **The webhook.** One account has one webhook configuration and does not route
   events by sender. Stage's bounces would POST to whichever host is registered
   — so either stage events land in production's database and mark a real
   member's address as bounced, or production's bounces never arrive at all. The
   second is what gets a sending domain blocked.
2. **The daily quota.** Brevo enforces one limit per account, and a deployment
   counts its own sends. Stage testing quietly eats production's allowance, and
   the deployment reading its own counter cannot see it happening. The account
   allowance is now read from Brevo and is what actually gates sending (see
   "Communities sharing one account"), which makes a shared account safe rather
   than merely visible — but it makes stage and production throttle each other,
   which is its own reason to keep them apart.
3. **The blocklist.** A stage test that hard-bounces a fake address suppresses
   that address for production too.

Use a second Brevo account for stage, with a different login email.

### Communities sharing one account

A community that has not set its own API key sends on the deployment's
`BREVO_API_KEY`. That is the default, so several communities routinely share one
Brevo account — and the daily allowance they are spending is **one allowance,
not one each**.

This is not something a per-community counter can see. Two communities on a
300/day account, each counting its own sends against its own limit of 300, will
send 350 between them and be cut off by Brevo having never once exceeded what
either believed was its budget.

So there are two numbers on **Admin → Email**, and they answer different
questions:

- **This community sent** — attribution. What this community is responsible
  for, counted locally, never overwritten by the provider.
- **Account has left** — budget. Read from Brevo, shared by every community on
  that key, and the number that decides whether a message goes out.

Both have to allow a send. A community can be well under its own limit and still
be stopped because the account is spent, which is correct: there is nothing left
to send with. Queue entries blocked that way say so ("Brevo account's daily
allowance is spent") rather than blaming a local setting an operator would then
go and change to no effect.

Two API keys on the same Brevo account resolve to the same allowance and stop at
the same point. They are cached separately, so it costs one extra call and no
correctness.

The figure is refreshed where it matters rather than on a timer: before a queue
batch, after any send, and whenever the admin screen loads. **Send Now refreshes
it even when the queue is empty**, which makes the button a way to ask "where are
we at" as well as a way to flush. A short floor on the cache (20 seconds) keeps a
burst of those from becoming a burst of calls to Brevo.

On a prepaid plan Brevo reports a balance rather than a daily allowance. There is
then no daily cap to hold anything against, so the account guard does not apply
and the per-community limit is the only one in force.

### The daily sending window

Brevo's free plan allows 300 sends a day, resets on its own schedule and does
not roll over. The deployment keeps its own count per community so it can stop
before Brevo does — and for that count to mean anything, the two have to agree
on when the day starts.

Set **`EMAIL_QUOTA_TIMEZONE`** to the zone your Brevo accounts reset in
(`America/New_York`, say). It defaults to UTC, which is what the counters used
before the setting existed and is almost certainly wrong for a US operator: the
sending day ends at 8pm Eastern, so mail sent that evening is counted against
tomorrow while Brevo is still counting it against today. The consequence is not
a confusing screen. It is that for those four hours the deployment believes it
has a fresh 300 sends and will happily spend an allowance that is already gone.

It is deployment-wide rather than per-community on purpose: it describes your
provider accounts, and a community admin has no way to know another account's
billing schedule.

As a backstop, **Admin → Email** shows what Brevo itself reports is left, beside
our own count, and the dispatcher checks the two every fifteen minutes for a
community with mail waiting. When they disagree the provider's number wins — it
is the one that decides whether a message actually goes out. That check only
applies to a free plan, whose credits are a daily allowance; a prepaid balance
is reported as a plan name and no number, because it is not a "today" figure and
comparing it to a daily counter would be meaningless.


> **Check this before committing to that split.** Brevo publishes DKIM under a
> fixed selector, so two accounts authenticating the *same* domain may collide
> on the same `_domainkey` record. If they do, give stage its own mail domain
> (`stage.example.com`, or `mail-stage.example.com`) and authenticate that in
> the second account. Confirm in the Brevo console rather than assuming, either
> way.

### Authenticating the sending domain

1. In Brevo: **Senders, Domains & Dedicated IPs → Domains → Add a domain**.
2. Enter the **mail domain** from step 2 — not the web host.
3. Brevo returns DNS records to publish. Typically:
   - a **DKIM** `TXT` record at a `_domainkey` subdomain,
   - a **DMARC** `TXT` record at `_dmarc`,
   - a verification `TXT` record at the domain root.
4. Add them at your DNS provider. In Cloudflare: **DNS → Records → Add record**,
   type `TXT`. **Set these to DNS-only (grey cloud), not proxied** — proxying
   applies to HTTP records, and a proxied record is a common cause of
   "verification never completes".
5. Back in Brevo, click verify. Propagation is usually minutes; give it an hour
   before assuming something is wrong.
6. Add an **SPF** record if the domain has none, or merge Brevo into the
   existing one. A domain may have only **one** SPF record — two is a hard fail,
   not a merge.

Confirm from outside before sending anything real. Brevo's console will tell
you the records verified; that is not the same question as whether a public
resolver can see them, which is what actually decides whether your mail passes.

Replace `<selector>` with the record name Brevo gave you -- usually `mail` or
`brevo`. Query a public resolver explicitly, so you are not reading your own
cache.

PowerShell (Windows -- `dig` is not installed by default):

```powershell
Resolve-DnsName -Type TXT -Server 1.1.1.1 <selector>._domainkey.example.com
Resolve-DnsName -Type TXT -Server 1.1.1.1 _dmarc.example.com
(Resolve-DnsName -Type TXT -Server 1.1.1.1 example.com).Strings
```

macOS / Linux:

```
dig @1.1.1.1 +short TXT <selector>._domainkey.example.com
dig @1.1.1.1 +short TXT _dmarc.example.com
dig @1.1.1.1 +short TXT example.com | grep spf
```

A subdomain does **not** inherit its parent's SPF record. If the mail domain is
`stage.example.com`, that name needs its own.

### Giving the app the key

**An API key is not tied to a domain, and cannot be.** The key authenticates
you to the *account*; domain authentication is also account-level. Once a domain
is verified, every key on that account can send from it. What actually ties a
send to a domain is the **From address** on that send, which Brevo checks
against the domains the account has authenticated.

That is the concrete reason stage and production need separate *accounts*
rather than separate keys: a key carries no domain restriction, so a stage key
on a shared account could send as production's domain, spend its quota and
inherit its blocklist.

> **Generate an API key, not an SMTP key.** The SMTP & API page has two tabs
> and they issue different credentials. The app calls Brevo's REST API, so it
> needs a key from the **API keys & MCP** tab (these start `xkeysib-`). A key
> from the **SMTP** tab is a password for `smtp-relay.brevo.com:587` and the
> REST API does not recognise it — you get `401 {"message":"Key not found"}`,
> which reads like a revoked key rather than the wrong kind of key.
>
> Brevo's naming does not help: the REST endpoint is `/v3/smtp/email` and is
> not SMTP.

1. In Brevo: **SMTP & API → API keys & MCP → Generate a new API key**.
2. In the app: **Admin → Email → Brevo Credentials**, paste it, save.
3. Set **From Email** and **From Name** on the same screen. The From address
   must be at the domain you just authenticated — a provider rejects a From
   address on a domain it has not verified, which is the whole reason that step
   cannot be skipped.
4. Set **Site Settings → mail domain** to the same domain. These are two
   different settings and both matter: From Email is what Brevo validates,
   while the mail domain is what `hello@`, `calendar@` and `noreply@` resolve
   from. If they disagree, mail sends but replies go to an address with no
   routing behind it.

The key is encrypted before it is stored and is never shown again; the screen
reports only that one is set. To replace it, paste a new one. To remove it, use
**Remove stored key**. See `docs/SECRETS.md`.

### The webhook

**There is nothing to set up by hand.** Save the community's API key at
Admin → Email and the deployment registers the webhook in Brevo itself, using
that community's own key and host — or press **Register webhook** on the same
screen to retry, or to set one up for a key that predates this. That removes a
class of error a pasted URL invites: the wrong host, or a production account
pointed at stage.

The token authenticating those callbacks is minted here, sent to Brevo as a
bearer token rather than in the URL — a secret in a query string ends up in every
access log and proxy buffer along the way — and **rotated automatically every 30
days**, with the replaced token honoured for a further seven so a callback in
flight during the swap is not rejected. Nothing to diary, nothing to re-enter.

If registration fails, the screen says why. The usual cause is a revoked or
mistyped API key, which is fixed in Brevo and then retried here.

> Webhooks registered before v2-9 — the `?secret=...` form — no longer
> authenticate, and the variable behind them is gone. A community still on one
> is receiving no delivery events: press **Register webhook** to mint its own
> token, then delete the old webhook in Brevo by hand so it stops writing a
> dead credential into the access log on every attempt.

Without a working webhook the endpoint answers 401 and every bounce is silently
discarded — which looks like nothing at all, until the sending reputation
drops.

What the webhook does is deliberately **cross-community**: a hard bounce marks
that address bounced everywhere, because a dead address is a property of the
address and not of whichever community happened to mail it. One person can hold
an account in several communities, and continuing to mail a known-dead address
from the others is exactly what gets a domain blocked.

## 4. Inbound mail via Cloudflare

Brevo sends. It does not receive. Replies to `hello@` need somewhere to go or
they bounce — and members do reply.

Cloudflare Email Routing forwards inbound mail to a real mailbox, free:

1. Cloudflare dashboard → the mail domain → **Email → Email Routing**.
2. **Enable Email Routing.** Cloudflare offers to add its MX records
   automatically; accept, unless the domain already receives mail elsewhere — in
   which case stop and work out the interaction first, because MX records are
   not additive in the way people expect.
3. **Destination addresses**: add the real mailbox that should receive replies,
   and click the verification link Cloudflare sends to it.
4. **Custom addresses**: create a route per address the app publishes —
   `hello@`, `calendar@`, `noreply@` — each forwarding to that destination.
5. Optionally add a **catch-all**, so a typo'd address is not simply lost.

Two things worth knowing:

- **Email Routing brings its own SPF requirement.** Cloudflare's MX setup
  includes an SPF entry; make sure it and Brevo's coexist inside the *single*
  permitted SPF record for that domain.
- **`noreply@` should still receive.** Not to be read, but because some
  autoresponders and bounce handlers reply to it, and a hard-bouncing `noreply@`
  damages the domain's reputation like any other address.

Verify by sending mail *to* each published address from an outside account.

## 5. Google sign-in

Optional. A community with no Google credentials offers email/password only, and
there is no platform-wide fallback app — signing a community's members in
through the platform's own OAuth app would make the platform the party those
users granted consent to, which is not what they were asked.

Provider-side setup, which is the same whoever ends up holding the credentials:

1. [Google Cloud Console](https://console.cloud.google.com/) → create or select a
   project.
2. **APIs & Services → OAuth consent screen.** Set the app name, support email
   and authorized domain. External apps serving more than a handful of users
   need verification, which takes time — start it early.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**,
   type **Web application**.
4. **Authorized redirect URI**: there are two answers, and which one applies
   depends on whose domain the community is on. **Copy it from Admin → Sign-in
   Providers**, which shows the one that applies to that community with a copy
   button, rather than typing either from here. It must match exactly: scheme,
   host, path, no trailing slash. A mismatch gives `redirect_uri_mismatch`,
   which is at least an honest error.

   **A community on a subdomain of this deployment** registers the deployment's
   own callback, which is **not** the community's host:

   ```
   https://<deployment host>/api/v1/auth/google/callback
   ```

   Pasting the community's own address here is the commonest way to get this
   wrong, and it looks so reasonable that it is worth saying why it is not: a
   provider will not accept a wildcard for subdomains, so one redirect URI per
   community would mean editing Google's console before any new community could
   offer sign-in. One URI already registered covers every client in the project,
   so a new community here needs no console interaction at all. The callback
   lands on that one host and is handed back to the community that started it
   (REQ-TENANT-01.8).

   **A community on its own domain** registers its own host instead:

   ```
   https://<the community's domain>/api/v1/auth/google/callback
   ```

   This is not a preference — it is the only URI that will work. Adding an
   authorized redirect URI requires verifying the domain in Search Console, so
   this community's operator cannot register the deployment's URI on their own
   project, and this deployment cannot register theirs on its. Which is also why
   **a community on its own domain must run its own Google project**: it cannot
   use this deployment's, so if it will not create one, it offers email/password
   only (REQ-TENANT-01.9). Its callback arrives on its own host, so no handoff is
   needed and the session cookie is set directly (v2-12).
5. Copy the **Client ID** and **Client secret**.
6. In the community, sign in as an admin and go to **Admin → Sign-in
   Providers**. Paste both values under Google and save. The secret is stored
   encrypted and is never shown again — the screen reports only whether one is
   set.

The provider appears on that community's login page as soon as it is saved, and
on no other community's. To stop offering it, use **Switch off**, which deletes
both values.

**The consent screen says "Community Events", not the community's name.** Google
and Meta render the app name and logo from the OAuth client's own project, so a
member signing in sees whoever registered the app. A community that registers
its own app therefore gets its own name there — which is most of the argument
for doing so.

### Facebook: same wiring, very different effort

The App ID and App secret go in the same screen, and there is no redirect URI to
register -- Facebook sign-in happens in the browser, so add the community's own
address to the app's allowed domains instead.

**What is not the same is the cost of getting there.** Meta's App Review is
attached to a single App ID and does not transfer, so a community wanting
Facebook sign-in needs its own review, its own demo video, and Business
Verification if Meta asks for it -- days to weeks, per community. Until then the
app is in Development mode, where it works only for people holding a role on it
(admin, developer, tester), which is enough to test with and not enough to
launch with. `email` is the permission that needs approving; `public_profile` is
granted by default.

Google has no equivalent gate for `email`/`profile`. A community can register a
Google app and be signing members in the same afternoon; an unverified app shows
a warning and is capped at around 100 users, so verification matters eventually
but does not block getting started.

**So Google is the practical default and Facebook is an advanced option.** Set
expectations accordingly with a community that asks for both.

One asymmetry worth knowing before changing credentials later: **Google's user
id is global and Meta's is app-scoped.** Rotating a Google secret, client, or
even the whole project keeps every existing link working, because the `sub` we
store is the member's Google account id and does not vary per client. Changing a
Facebook **App ID** issues different ids for the same people and orphans every
Facebook link in that community -- so treat it as a migration, not a settings
change. Rotating the Facebook *secret* alone is safe, like Google's.

## 6. Creating the community

With DNS and mail in place:

1. Sign in to the **root** community as a system admin.
2. **Admin → Communities → New community.**
3. Supply the slug, domain, **mail domain**, and the first admin's name, email
   and password. The first admin is created with the community and is not
   optional: registration needs an invite, invites need an existing member of
   that community, and a community without one is unreachable.
4. Sign in at the new host as that admin, and set branding under **Site
   Settings**.
5. If the community has its own third-party keys (geocoding, Places, Anthropic),
   set them under **Admin → API Keys**. Leaving them unset inherits the
   deployment's, which is usually what you want.

## 7. Demo communities

Demos are not created this way, and deliberately cannot be. A visitor asks for
one on the marketing site, confirms their address, and gets **their own
community** with themselves as its administrator — deleted seven days later.
Nothing is shared between two visitors' demos.

**That is a privacy decision, not a convenience one.** An earlier design had a
single shared demo where signing up granted admin. But an admin can see every
user's email address, their linked Google/Facebook addresses, the address each
invite was bound to, and can search on them — so a shared demo would have handed
each visitor a searchable directory of the previous visitors' real addresses.

### What an operator has to do

Nothing, per demo. There is no provisioning command and no DNS work: the host is
generated (`demo-<8 hex>.<your domain>`), which is a **single label** under the
deployment domain, so the existing Universal SSL wildcard already covers it in
production and the `*.stage.` wildcard covers it on stage.

The one thing worth knowing is where the limits are, because they are
deliberately low and an operator hitting them will want to know why:

| Limit | Value | Where |
| --- | --- | --- |
| Live demos, total | 10 | `MAX_LIVE_DEMOS` |
| Live demos per IP | 2 | `MAX_LIVE_DEMOS_PER_IP` |
| Demo lifetime | 7 days | `DEMO_LIFETIME_DAYS` |
| Unconfirmed request lifetime | 24 hours | `DEMO_REQUEST_LIFETIME_HOURS` |

All four are in `api/src/modules/demo/demo.service.ts`. Ten is not a capacity
limit — a demo is a few dozen rows — it is a blast-radius limit on a door open to
anyone. The expiry sweep runs daily at 09:00 UTC; daily rather than weekly so a
demo lives seven days rather than up to fourteen.

### A demo cannot send email, and that took explicit work

Leaving a demo without its own Brevo credentials would have had the *opposite*
effect: a community with no key of its own falls back to the deployment's, and a
demo is a subdomain of the deployment. Since anyone can create a demo, that
fallback would have let anyone mail arbitrary addresses from your sending domain.
So `EmailService` refuses outright for any community with `is_demo` set.

The one message a demo causes — its confirmation link — is composed and sent in
the **root tenant's** context, as the platform rather than as the demo.

Two consequences worth knowing before somebody reports them as bugs: a demo admin
who forgets their password cannot reset it (they ask for a new demo), and invites
sent from inside a demo generate a link but deliver no mail.

## 8. The Muse Facebook sync (optional)

Muse is an outside app that creates a community's Facebook events, reads their
Going lists, posts the invite links, and pushes the lists back so the website
holds a merged headcount. It is entirely optional: a community that does not
mirror to Facebook needs none of this.

### The Facebook account is Muse's, never ours

Nothing in CommunityEvents holds a Facebook credential, and nothing here ever
calls Facebook. Muse reads Facebook with **its own** Facebook login and posts
its extraction to us; we store Facebook *people* (their numeric id, their vanity
URL) and group names as free text, never a way to act as anybody.

That is what makes this per-community without the operator in the middle: each
community runs its own Muse, signed in as one of **its own** admins, in **its
own** groups. The operator never joins anybody's Facebook groups and never holds
their credentials. A single shared Muse is the arrangement that would require
that, and nothing here pushes toward it.

Worth knowing the ceiling: Facebook's Groups API does not really let an app
create events in a group, which is *why* Muse drives a human account rather
than an app. So "one Muse across every community" is probably not reachable at
all, by any amount of configuration here.

### What the operator or admin does

1. **Create the integration account.** Admin -> Automation Accounts -> Add an
   account, named `Muse`. It becomes `muse@<this community's slug>.internal` —
   a reserved TLD that can never receive mail, at an address naming the
   community that owns it rather than the platform. The account cannot sign in (no password, no
   OAuth), is hidden from the member directory and the leaderboard, and is
   excluded from every deletion and re-engagement sweep.
2. **Issue a token.** Same screen, "Issue token". It is shown **once**: only its
   SHA-256 is stored, so it cannot be shown again and a lost one is reissued
   rather than recovered. 60-day expiry; Muse rotates its own before then.
3. **Give Muse the base URL and the token.** Both are on that same screen: the
   "Point Muse at this community" card shows the address with a copy button, and
   it is derived from the host you are on, so it is right for this community by
   construction. Muse holds one base URL and one token per community.
4. **Work the review queue.** After the first sync, Admin -> Security ->
   Facebook Accounts lists everybody seen. Nothing is linked automatically —
   two people can share a name, and a wrong link marks the wrong member Going
   and emails them about a dinner they never chose. Link each person to a
   member, or mark them "Not a member" (still counted in the headcount, just
   out of the queue).

   **Moderators can work this queue as well as admins** (2026-11-01), because
   the person marking attendance at the dinner is usually the one who knows
   which Facebook name belongs to which member. Their menu reads *Moderation*
   rather than *Admin*; the screen is the same. A wrong link is visible there,
   reversible from the same row, and recorded in the audit log with whoever
   made it.

### A setup prompt for Muse

Paste this into Muse, filling in the two values from step 3. It is deliberately
self-contained: the full contract is `docs/MUSE_API.md`, and this is what gets a
run working without reading it.

```
You are syncing Facebook event Going lists into CommunityEvents.

Base URL: https://<the community's host>/api/v1/muse
Auth:     Authorization: Bearer <the cet_ token>    (on EVERY request;
          never as a query parameter and never as a cookie)
Format:   JSON in and out. Rate limit 120 requests/minute.

The token identifies which community you are talking to. Do not infer the
community from anything else, and keep one token per community.

Each run:

1.  GET /me  -> { userId, name, tokenExpiresAt, community }
    If tokenExpiresAt is less than 14 days away, POST /token/rotate and STORE
    THE NEW TOKEN BEFORE ANY OTHER CALL — the old one dies the moment that
    response is returned. If it has already expired, an admin must issue a new
    one; you cannot recover it.

2.  GET /events  -> upcoming events, drafts included, each with facebookEvents[].
    An empty facebookEvents means no Facebook event exists for that dinner yet.

3.  For each dinner with no Facebook event, create one on Facebook (the
    community's groups), then record it:
      PUT /events/:id/facebook-events/:facebookEventId   body { "group": "<group name>" }
    409 means that Facebook event is already mirroring a different dinner.
    Safe to repeat; repeating updates the group.

4.  GET /events/:id/invite-links -> { member, nonValidated, all }.
    Create any missing flavour with POST /events/:id/invite-links
    body { "flavor": "member" | "non_validated" }, and post the URLs to Facebook.
    Default is non_validated, which is the safe one for a public group.

5.  Read every linked Facebook event's Going tab (NOT "Interested"), then send
    them all in ONE call:

      POST /facebook-sync
      {
        "events": [
          {
            "dinnerbears_event_id": 21,
            "facebook_event_id": "1617936020344888",
            "facebook_group": "Cincinnati Tuesday Night Bear Dinners",
            "going_count": 3,
            "guests": [
              { "name": "Don Weaver",
                "profile_url": "https://www.facebook.com/don.weaver.718",
                "facebook_user_id": "100000000000002",
                "plus_one_names": ["Pat Lee"],
                "plus_ones": 2 }
            ]
          }
        ],
        "extracted_at": "2026-10-23T10:13:00-04:00"
      }

    - One call for every Facebook event, so each dinner is reconciled against
      all of its lists together and every Facebook event gets its dinner's
      FINAL headcount back.
    - facebook_user_id is the permanent key and must be the numeric profile id.
      A changed vanity URL just updates the record.
    - going_count is Facebook's own number. If it disagrees with the guests you
      sent, the list is treated as partial and NOBODY is removed for that
      Facebook event. Send it; it is the guard against a truncated scrape
      emptying a dinner.
    - plus_ones is the total from the comment; plus_one_names are the ones you
      could name. Send plus_ones alone for "+2" with no names. A repeated name
      is two different people.
    - extracted_at is when you READ the lists, not when you send them. A run
      whose extraction is older than one already applied is skipped.
    - guests: [] means nobody is Going. That is a real statement and is what
      removes people.
    - title, facebook_event_url and note are accepted and ignored.

6.  Write each returned events[].totalGoing into that Facebook event's
      description, e.g. "Currently we have 5 going (as of 10:13 AM)".

7.  Log the response's `unmatched` and `warnings` every run. `unmatched` is
    people an admin still has to link; `warnings` includes anybody Going on
    Facebook who is banned here (kept linked, never added, never counted).

You never decide who a Facebook person is. The server suggests name matches;
an admin confirms them on the website.
```

### What can go wrong, and how it looks

| Symptom | Cause |
|---|---|
| Every call 401s | Token revoked, expired, or the account was switched to Claude Automation. Switching the role back re-enables the same token. |
| 401 right after a rotation | The old token was used after `POST /token/rotate` returned. Store the new one first. |
| 409 on linking | That Facebook event already mirrors a different dinner. |
| Sync returns `status: skipped` | `extracted_at` is older than the last applied list for that Facebook event. |
| `complete: false` and a warning | `going_count` did not match the guests sent, so nobody was removed. Usually a partial scrape. |
| Nobody is ever marked Going | The Facebook accounts are not linked to members yet. Admin -> Facebook Accounts. |
| A member appears with no +1s you expected | A named website guest already covered that +1 — deliberate, so a guest is not counted twice. |

## Checklist

```
[ ] A/CNAME for the web host resolves
[ ] Mail domain decided, and NOT the web host
[ ] Brevo domain authenticated (DKIM + DMARC + SPF all verify from outside)
[ ] Brevo API key set in Admin -> Email; From address on the verified domain
[ ] Brevo webhook registered with the secret, and a test bounce lands
[ ] Cloudflare Email Routing on; every published address forwards, and tested
[ ] Exactly one SPF record on the domain
[ ] Google OAuth client created, deployment redirect URI matched (if wanted)
[ ] Client ID + secret saved at Admin -> Sign-in Providers (if wanted)
[ ] Community created with a first admin; sign-in confirmed at its own host

Only if the community mirrors to Facebook (section 8):
[ ] Integration account created at Admin -> Automation Accounts
[ ] Token issued and stored in Muse (shown once; reissue if lost)
[ ] Muse pointed at https://<host>/api/v1/muse with that token
[ ] GET /me returns the right community
[ ] First sync run; Admin -> Facebook Accounts queue worked through
```

Demo communities need none of the above — no DNS, no certificate, no Brevo
account. See section 7.
