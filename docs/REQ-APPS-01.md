# REQ-APPS-01 — Activatable apps

**Project:** Community Events
**Area:** Platform / extensibility
**Status:** Draft (2026-12-19)
**Depends on:** REQ-TENANT-01 (tenant scoping, `tenant_secrets`, per-tenant
settings — all complete). Wants REQ-CMS-01.4 (`v2-21`, menu system) for app
menu entries, and `v2-46` (operator / admin / moderator menu split) for where
the switches live. Sequenced after the REQ-CMS-01 batch.

## Summary

CommunityEvents will host a growing set of self-contained **apps** that a
community can have or not have: the first two are **Glitch's Stash** (a
household recipe library, `rtippenhauer/GlitchsStash`) and **WoW Party**
(shared World of Warcraft characters and quest tracking from the Battle.net
API, `rtippenhauer/WOWParty`). Both are being built standalone first,
deliberately shaped to drop in here.

This document fixes **what an app is, how one is switched on, and who decides**,
so each app does not invent its own answer. It does not specify either app's
features — those live in each app's own repo.

**Naming:** "app" here means a feature module a community switches on. It is
not REQ-JOURNAL-01's "journal apps", which are page templates inside a member's
journal. Code and settings use the `app_` prefix; the journal track keeps its
own wording.

## Decision: one image, two switches

Considered and **rejected for now**: apps as separately installed "pack" files
loaded into a running deployment. That needs runtime code loading, per-pack
versioning against the core, migrations that run when a pack is added or
removed, and a trust boundary for third-party code. None of that pays for itself
at a handful of first-party apps. See *Deferred* at the end.

Instead (Rob, 2026-12-19):

1. **Every app ships in the one image.** Its code, migrations and Angular
   routes are part of every build. Its tables exist in every database, empty
   where unused.
2. **Deployment allow-list (the operator's switch).** A bootstrap setting,
   `APPS_ENABLED` in the appdata `.env` (e.g. `recipes,wow`), names the apps
   this deployment offers at all. An app not listed is inert everywhere on this
   deployment: its routes answer 404 for every community, its scheduled jobs do
   not run, and it does not appear in any admin screen. This is how a deployment
   carries "not all the features": code present, nothing reachable.
3. **Per-community grant.** For an app on the allow-list, the **operator**
   (`system_admin`, root tenant) turns it on per community, like
   `feature_cities` today: a setting the community's own admin can see but not
   write.
4. **Who in the community can use it** is the community's own membership and
   roles. No separate per-app access lists (see *Access*).

So "is app X live for this request?" is: X in `APPS_ENABLED` **and** the
request's community has `app_X` granted **and** the user's role passes the
route's guard.

## What an app is made of

An app is these pieces, and nothing an app needs falls outside them:

| # | Piece | Rule |
|---|---|---|
| 1 | **Key** | A short id (`recipes`, `wow`). Setting `app_<key>`; allow-list entry `<key>`. |
| 2 | **API module** | `api/src/modules/<key>/`. Every controller carries `@RequireApp('<key>')` (below). The module imports nothing from another app. |
| 3 | **Tables** | All prefixed (`recipe_*`, `wow_*`) so they cannot collide. Each is added to `TENANT_SCOPED_MODELS`; the tenant extension supplies scoping. Migrations ship in the normal migration history. |
| 4 | **Screens** | One lazy-loaded Angular route group, `/apps/<key>/…` or a mount named in the app's section of this doc, behind an app guard. |
| 5 | **Menu entry** | Shown only when the app is live for the community (via `v2-21`'s feature-gated menu items). |
| 6 | **Optional extras** | Per-community secrets, scheduled jobs, Muse routes, an admin panel: each through the shared service below, never a private mechanism. |

### `@RequireApp` vs `@RequireFeature`

Feature flags today **default to on**: a missing `app_config` row reads as
enabled (`isFeatureEnabled`, "A missing/blank row resolves to the default").
That is right for core features and **wrong for apps**: a new app must never
appear in every existing community the day it ships. So apps get their own
decorator and guard, `@RequireApp(key)` / `AppGuard`, which:

- answers 404 unless the key is in `APPS_ENABLED` **and** the community's
  `app_<key>` is exactly `'true'` (missing = off);
- is registered globally like `FeatureGuard`, and its frontend twin guards the
  route group, so the client is never trusted to hide anything;
- refuses writes to `app_<key>` from anyone but the operator on the root tenant.

## Who turns what on

| Who | Can |
|---|---|
| **Operator** (`system_admin`) | Set `APPS_ENABLED` (in the `.env`, restart). Grant or revoke an app per community. See every community's grants. |
| **Community admin** | See which apps the community has. Configure a granted app: its secrets, its settings, who in the community gets which app role. Cannot grant or revoke. |
| **Member** | Use a granted app as their role allows. |

**Revoking** an app hides it (404s, menu entry gone, jobs stop). It **does not
delete data**; re-granting brings it back as it was. Deleting an app's data for
a community is a separate, explicit operator action, logged.

## Access: the community is the access list

An app is for everyone in the community it's granted to. A small group that
wants an app (e.g. three friends for WoW Party) gets **its own community**
rather than a per-app allow-list inside a bigger one. This reuses everything
the platform already has (invites, roles, removal ending a session) and keeps
apps free of their own permission systems.

**App roles** map onto community roles by default: `member` uses, `admin`
manages. An app that needs finer control (Glitch's Stash's "editor": can add
and edit recipes) declares it as an app-level permission granted by the
community admin on the app's admin panel, stored in a shared
`app_member_permissions` table (tenant-scoped: user, app key, permission). Not
a new value in `users_role`.

## Shared services an app may use

- **Secrets.** Per-community credentials (e.g. a community's own Battle.net
  client) go in `tenant_secrets`, encrypted, under keys named
  `app_<key>_<name>`. Same rules as today: never in `app_config`, never sent
  back over HTTP (`…Set: boolean` metadata only). Whether an app may fall back
  to a deployment-level credential follows `isOnDeploymentDomain`, as Google
  and Brevo do.
- **Scheduled jobs.** `ScheduleModule` is already loaded. An app's job runs
  **per community that has the app granted**, inside that community's tenant
  context (`runWithTenant`), skips itself when the app is not live, and records
  runs in its own `<prefix>_sync_runs`-style table. A shared helper
  (`forEachTenantWithApp(key, fn)`) is the one way to do this.
- **Muse API.** An app may add routes under its own prefix
  (`/api/v1/muse/<key>/…`), using the existing `MuseTokenGuard`, gated by
  `@RequireApp`. Glitch's Stash's recipe routes are the first.
- **Uploads.** Through the shared media pipeline (`v2-61` / `v2-18`), never an
  app-private upload path.
- **Menus.** Through `v2-21`'s menu items, with the app key as the gate.

## The two pilots

### 1. Glitch's Stash (`recipes`): first, because it is the simple case

Proves the six pieces with nothing exotic: no external API, no secrets, no
jobs. Already built to the rules: every table `recipe_*`, no `tenant_id`, recipe
services take a plain user id, Muse code mirrors CommunityEvents file for file.

- Moves: `recipes`, `recipe_ingredients`, `recipe_steps`, `recipe_categories`,
  `recipe_tags`, `recipe_tag_links`, `recipe_import_drafts`, plus photos.
- Stays behind: its `users`, `oauth_accounts`, `api_tokens`.
- Import into one community, remapping `created_by` to that community's users.
- Its public-read mode (anyone with the link) becomes a per-community app
  setting, off by default.
- Proves: the app guard, the grant UI, app-level permission (`editor`), Muse
  routes under a prefix, moving data in.

### 2. WoW Party (`wow`): second, because it adds the hard parts

- Every table `wow_*`; WoW code takes only a user id.
- Adds: **per-community secrets** (Battle.net client), **scheduled jobs**
  (character refresh every 15–30 minutes, rate-limited, per community),
  per-user linked accounts holding **encrypted user tokens**, and possibly a
  later **upload API for an in-game addon's companion uploader**.
- Proves: secrets, the per-tenant job helper, external rate limits shared
  across communities on one deployment (one Battle.net client per community, so
  limits are per community; a deployment fallback client would share them).

## Build order

1. **This doc agreed**, with the open questions below answered.
2. **`v2-21` menu system** (CMS) and **`v2-46`** admin split, or an agreed
   interim place for the operator's grant screen.
3. **Platform item:** `APPS_ENABLED`, `@RequireApp` / `AppGuard` (API and
   frontend), the operator grant screen, `app_member_permissions`,
   `forEachTenantWithApp`. Tested with a do-nothing app.
4. **Glitch's Stash** moves in (its own item, its own import rehearsal on stage).
5. **WoW Party** moves in once its standalone phases have settled what it is.

## Open questions

1. **Allow-list location:** `.env` (operator edits a file, restart) as proposed,
   or a root-tenant setting in the database editable from the operator screen?
   The `.env` is simpler and keeps "what this deployment can do" next to its
   other bootstrap config.
2. **Grant screen before `v2-46`?** If apps come before the admin-menu split,
   where does the operator grant an app: the existing tenant management screen?
3. **Revoke and data:** keep data forever on revoke (proposed), or purge after a
   period?
4. **Public read for recipes:** keep Glitch's Stash's "anyone with the link can
   read", or members only once it lives inside a community?
5. **Deployment-level fallback credentials** for apps (one Battle.net client for
   every community on the deployment domain), or always per community?

## Deferred: pack files

Runtime-installed app packs are deferred, not ruled out. Revisit when one of
these is true:

- the image's size or build time is hurt by apps most deployments don't use;
- someone other than Rob writes apps (a trust boundary is then needed anyway);
- deployments need different **versions** of the same app.

Until then, an app is a folder in this repo, and a deployment chooses with one
setting.
