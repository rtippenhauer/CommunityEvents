-- Historical timestamps imported from v1 are Eastern; make them UTC (v2-98/62).
--
-- The DinnerBears import copied v1's `created_at`, `updated_at` and every
-- other datetime straight across (`src/import/plan/*.ts` is a column-by-column
-- map, and those columns are `copy()`). v1 ran on a MySQL whose session zone
-- was Eastern and wrote its timestamps with the database clock, so the values
-- it stored were Eastern wall-clock. v2 reads every datetime column as UTC --
-- `timezone: 'Z'` is pinned in PrismaService on purpose -- so every imported
-- row has read five hours early in winter and four in summer since cutover.
--
-- HOW AN IMPORTED VALUE IS RECOGNISED
--
-- Not by its row. The first instinct is "convert every datetime on an imported
-- row", and it is wrong: twelve members have signed in since cutover, so
-- `last_login_at`, `last_qualifying_login_at` and `last_seen_announcement_at`
-- hold true-UTC values on rows whose `created_at` is pre-cutover. Converting
-- by row would shift those five hours and corrupt live data.
--
-- So it is per VALUE: a value below the import instant was written by v1 and is
-- Eastern; a value at or above it was written by v2 through Prisma and is
-- already UTC. Nothing native can sit below the boundary, because the community
-- did not exist in v2 before the import.
--
-- That rule also lands correctly on the import's own side effects. A column the
-- plan did not copy took either a Prisma `@default(now())` -- true UTC, at or
-- above the boundary, skipped -- or a MySQL `DEFAULT CURRENT_TIMESTAMP`, which
-- fired in Eastern and so sits below the boundary and is converted. Both end up
-- UTC without naming either case.
--
-- NEITHER THE TENANT NOR THE BOUNDARY IS HARDCODED
--
-- The tenant is found by slug, and the boundary is that tenant's own
-- `created_at` -- the one timestamp written by Prisma at the moment the import
-- ran, and therefore the import instant in true UTC. Hardcoding id 11 would be
-- actively dangerous: stage assigns its own ids, and a different community
-- sitting at id 11 there would have its pre-cutover data mangled. On any
-- database with no `dinnerbears` tenant -- a fresh install, the e2e harness --
-- `@imported_tenant` is NULL, every `tenant_id = @imported_tenant` matches no
-- row, and the whole file is a no-op.
--
-- WHAT IS DELIBERATELY NOT TOUCHED
--
-- `events.starts_at` is excluded. The previous migration built it from
-- `event_date`/`event_time` through `CONVERT_TZ` already, so it is correct UTC;
-- converting again would move every dinner another five hours.
--
-- `member_points.awarded_at` and `member_achievements.earned_at` are converted
-- by the per-value rule like everything else, but their post-boundary values
-- cannot be repaired here. Both tables are written by Prisma on the normal
-- award path and by raw backfills that used `NOW()` until this branch, so UTC
-- and Eastern values are interleaved above the boundary with nothing in the
-- data to separate them. The source is fixed in code; these few values stay as
-- they are, because any rule that moved them would move correct ones too.
--
-- `tenants.created_at` for the communities created by `bootstrap.ts` is Eastern
-- too -- that INSERT is raw and omits the column, so the Eastern default fired.
-- It is not corrected here for the same reason: which tenant rows came from
-- bootstrap and which from Prisma is not recoverable from the data, and the
-- value is cosmetic.
--
-- SAFETY
--
-- `CONVERT_TZ` returns NULL when the named zone is unknown, which happens when
-- `mysql.time_zone_name` was never populated -- and writing that NULL would
-- destroy the column rather than shift it. Both servers were checked by hand:
-- 1795 zones loaded on the Unraid 26.10.0 instance behind stage and prod, and
-- on local dev. The check is repeated below rather than trusted.
--
-- It makes the file a no-op rather than an error, which is the deliberate
-- choice between two bad options. A migration that FAILS here would be no
-- louder -- `docker/entrypoint.sh` starts the app even when a migration fails
-- -- and it would additionally block every later migration until someone
-- resolved it by hand. A no-op leaves the timestamps Eastern, which is the
-- state they are in today, and is visible from the data. (The obvious idiom
-- for a loud failure, selecting from a table whose name is the error message,
-- does not work: MySQL resolves table references when it prepares the
-- statement, so it errors whether or not the branch is taken. Checked.)
--
-- Every write is additionally wrapped in `IF(... IS NOT NULL, ..., col)`, so
-- even past the guard no statement can replace a value with NULL. Belt and
-- braces, because the failure mode is silent and total.
--
-- AFTER DEPLOYING, CONFIRM IT RAN -- the guard is silent by design, so this
-- is the step that distinguishes "converted" from "no-opped".
--
-- v1 wrote the six scheduled-deletion timestamps at local midnight, so every
-- one reads 00:00:00 before the conversion and 04:00/05:00 after. That is a
-- post-condition the data can answer:
--
--     SELECT COUNT(*) FROM users u JOIN tenants t ON t.id = u.tenant_id
--     WHERE t.slug = 'dinnerbears'
--       AND u.hard_delete_at IS NOT NULL
--       AND TIME(u.hard_delete_at) = '00:00:00';
--
-- 6 before, 0 after. If it still reads 6, the zone guard tripped: check
-- `SELECT CONVERT_TZ('2026-01-15 12:00:00','America/New_York','UTC')` on the
-- server -- a NULL there means the zone tables need loading, and this
-- migration must then be re-applied by hand.
--
-- (An earlier draft of this comment suggested counting pre-cutover
-- `created_at` rows and expecting 0. That is wrong and worth recording:
-- shifting a June timestamp by five hours leaves it in June, so the count is
-- 37 before AND after. A check that cannot fail proves nothing.)
--
-- This file is NOT idempotent -- a second run would shift the same values
-- again -- so it runs inside a transaction. These are all DML, no DDL, so the
-- transaction is real: a failure half way leaves the database untouched and the
-- migration can be fixed and re-run.

START TRANSACTION;

-- The imported community, and the instant its import ran, both derived.
SELECT id, created_at INTO @imported_tenant, @import_boundary
FROM tenants WHERE slug = 'dinnerbears' LIMIT 1;

-- The zone guard. With no usable zone table every `CONVERT_TZ` below would
-- return NULL, so the tenant is blanked instead and every statement in the
-- file matches no row at all.
SET @imported_tenant = IF(
  CONVERT_TZ('2026-01-15 12:00:00', 'America/New_York', 'UTC') IS NULL,
  NULL,
  @imported_tenant
);

-- STEP 1 -- the forward-looking columns, which the per-value rule cannot see.
--
-- These four hold values ABOVE the boundary on imported rows: an expiry is in
-- the future by definition, so "below the import instant" never matches it even
-- though v1 wrote it in Eastern. Each is anchored on the timestamp that was
-- written at the same moment as it, which IS below the boundary.
--
-- They run before step 2 so those anchors are still in their original state,
-- and step 2 cannot touch these values afterwards because it only converts what
-- is below the boundary.
--
-- Measured on the production copy: 6 `hard_delete_at`, 2 invite expiries, 2
-- guest-link expiries, 1 API token expiry. Eleven values.

-- `hard_delete_at` is set when a member asks for deletion, not when the row was
-- created, so `deleted_at` is its anchor -- `created_at` would wrongly include
-- a member who asked for deletion AFTER the cutover.
UPDATE users
SET hard_delete_at = IF(
      CONVERT_TZ(hard_delete_at, 'America/New_York', 'UTC') IS NOT NULL,
      CONVERT_TZ(hard_delete_at, 'America/New_York', 'UTC'),
      hard_delete_at)
WHERE tenant_id = @imported_tenant
  AND hard_delete_at IS NOT NULL
  AND hard_delete_at >= @import_boundary
  AND deleted_at IS NOT NULL
  AND deleted_at < @import_boundary;

-- An invite's, guest link's and API token's expiry are all written at creation,
-- so `created_at` is the right anchor for each.
UPDATE invites
SET expires_at = IF(
      CONVERT_TZ(expires_at, 'America/New_York', 'UTC') IS NOT NULL,
      CONVERT_TZ(expires_at, 'America/New_York', 'UTC'),
      expires_at)
WHERE tenant_id = @imported_tenant
  AND expires_at IS NOT NULL
  AND expires_at >= @import_boundary
  AND created_at < @import_boundary;

UPDATE event_guest_links
SET expires_at = IF(
      CONVERT_TZ(expires_at, 'America/New_York', 'UTC') IS NOT NULL,
      CONVERT_TZ(expires_at, 'America/New_York', 'UTC'),
      expires_at)
WHERE tenant_id = @imported_tenant
  AND expires_at IS NOT NULL
  AND expires_at >= @import_boundary
  AND created_at < @import_boundary;

UPDATE api_tokens
SET expires_at = IF(
      CONVERT_TZ(expires_at, 'America/New_York', 'UTC') IS NOT NULL,
      CONVERT_TZ(expires_at, 'America/New_York', 'UTC'),
      expires_at)
WHERE tenant_id = @imported_tenant
  AND expires_at IS NOT NULL
  AND expires_at >= @import_boundary
  AND created_at < @import_boundary;

-- STEP 2 -- every datetime column of every tenant-scoped table, per value.
--
-- One statement per table, each column guarded on its own, so a table's
-- columns never have to agree about whether they were imported. Generated from
-- the Prisma DMMF's view of the schema (information_schema, filtered to tables
-- carrying `tenant_id`) rather than typed out, so a column cannot be missed --
-- and a column the import never wrote is simply NULL on these rows and is
-- skipped by its own guard.

UPDATE `achievements` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `announcement_comments` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `deleted_at` = IF(`deleted_at` < @import_boundary
              AND CONVERT_TZ(`deleted_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`deleted_at`, 'America/New_York', 'UTC'),
            `deleted_at`),
  `edited_at` = IF(`edited_at` < @import_boundary
              AND CONVERT_TZ(`edited_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`edited_at`, 'America/New_York', 'UTC'),
            `edited_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `announcements` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `published_at` = IF(`published_at` < @import_boundary
              AND CONVERT_TZ(`published_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`published_at`, 'America/New_York', 'UTC'),
            `published_at`),
  `updated_at` = IF(`updated_at` < @import_boundary
              AND CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC'),
            `updated_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `api_tokens` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `expires_at` = IF(`expires_at` < @import_boundary
              AND CONVERT_TZ(`expires_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`expires_at`, 'America/New_York', 'UTC'),
            `expires_at`),
  `last_used_at` = IF(`last_used_at` < @import_boundary
              AND CONVERT_TZ(`last_used_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`last_used_at`, 'America/New_York', 'UTC'),
            `last_used_at`),
  `revoked_at` = IF(`revoked_at` < @import_boundary
              AND CONVERT_TZ(`revoked_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`revoked_at`, 'America/New_York', 'UTC'),
            `revoked_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `app_config` SET
  `updated_at` = IF(`updated_at` < @import_boundary
              AND CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC'),
            `updated_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `audit_log` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `avatar` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `cities` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `content_flags` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `reviewed_at` = IF(`reviewed_at` < @import_boundary
              AND CONVERT_TZ(`reviewed_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`reviewed_at`, 'America/New_York', 'UTC'),
            `reviewed_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `content_reports` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `reviewed_at` = IF(`reviewed_at` < @import_boundary
              AND CONVERT_TZ(`reviewed_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`reviewed_at`, 'America/New_York', 'UTC'),
            `reviewed_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `custom_icons` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `email_log_views` SET
  `last_viewed_at` = IF(`last_viewed_at` < @import_boundary
              AND CONVERT_TZ(`last_viewed_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`last_viewed_at`, 'America/New_York', 'UTC'),
            `last_viewed_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `email_provider_config` SET
  `brevo_api_key_set_at` = IF(`brevo_api_key_set_at` < @import_boundary
              AND CONVERT_TZ(`brevo_api_key_set_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`brevo_api_key_set_at`, 'America/New_York', 'UTC'),
            `brevo_api_key_set_at`),
  `last_reset_date` = IF(`last_reset_date` < @import_boundary
              AND CONVERT_TZ(`last_reset_date`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`last_reset_date`, 'America/New_York', 'UTC'),
            `last_reset_date`),
  `last_successful_send_at` = IF(`last_successful_send_at` < @import_boundary
              AND CONVERT_TZ(`last_successful_send_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`last_successful_send_at`, 'America/New_York', 'UTC'),
            `last_successful_send_at`),
  `selftest_delivered_at` = IF(`selftest_delivered_at` < @import_boundary
              AND CONVERT_TZ(`selftest_delivered_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`selftest_delivered_at`, 'America/New_York', 'UTC'),
            `selftest_delivered_at`),
  `selftest_last_reply_at` = IF(`selftest_last_reply_at` < @import_boundary
              AND CONVERT_TZ(`selftest_last_reply_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`selftest_last_reply_at`, 'America/New_York', 'UTC'),
            `selftest_last_reply_at`),
  `selftest_passed_at` = IF(`selftest_passed_at` < @import_boundary
              AND CONVERT_TZ(`selftest_passed_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`selftest_passed_at`, 'America/New_York', 'UTC'),
            `selftest_passed_at`),
  `selftest_sent_at` = IF(`selftest_sent_at` < @import_boundary
              AND CONVERT_TZ(`selftest_sent_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`selftest_sent_at`, 'America/New_York', 'UTC'),
            `selftest_sent_at`),
  `updated_at` = IF(`updated_at` < @import_boundary
              AND CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC'),
            `updated_at`),
  `webhook_rotated_at` = IF(`webhook_rotated_at` < @import_boundary
              AND CONVERT_TZ(`webhook_rotated_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`webhook_rotated_at`, 'America/New_York', 'UTC'),
            `webhook_rotated_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `email_queue` SET
  `body_cleared_at` = IF(`body_cleared_at` < @import_boundary
              AND CONVERT_TZ(`body_cleared_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`body_cleared_at`, 'America/New_York', 'UTC'),
            `body_cleared_at`),
  `claimed_at` = IF(`claimed_at` < @import_boundary
              AND CONVERT_TZ(`claimed_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`claimed_at`, 'America/New_York', 'UTC'),
            `claimed_at`),
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `last_attempt_at` = IF(`last_attempt_at` < @import_boundary
              AND CONVERT_TZ(`last_attempt_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`last_attempt_at`, 'America/New_York', 'UTC'),
            `last_attempt_at`),
  `send_after` = IF(`send_after` < @import_boundary
              AND CONVERT_TZ(`send_after`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`send_after`, 'America/New_York', 'UTC'),
            `send_after`),
  `sent_at` = IF(`sent_at` < @import_boundary
              AND CONVERT_TZ(`sent_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`sent_at`, 'America/New_York', 'UTC'),
            `sent_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `event_comment_replies` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `deleted_at` = IF(`deleted_at` < @import_boundary
              AND CONVERT_TZ(`deleted_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`deleted_at`, 'America/New_York', 'UTC'),
            `deleted_at`),
  `edited_at` = IF(`edited_at` < @import_boundary
              AND CONVERT_TZ(`edited_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`edited_at`, 'America/New_York', 'UTC'),
            `edited_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `event_comments` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `deleted_at` = IF(`deleted_at` < @import_boundary
              AND CONVERT_TZ(`deleted_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`deleted_at`, 'America/New_York', 'UTC'),
            `deleted_at`),
  `edited_at` = IF(`edited_at` < @import_boundary
              AND CONVERT_TZ(`edited_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`edited_at`, 'America/New_York', 'UTC'),
            `edited_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `event_facebook_links` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `last_extracted_at` = IF(`last_extracted_at` < @import_boundary
              AND CONVERT_TZ(`last_extracted_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`last_extracted_at`, 'America/New_York', 'UTC'),
            `last_extracted_at`),
  `last_synced_at` = IF(`last_synced_at` < @import_boundary
              AND CONVERT_TZ(`last_synced_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`last_synced_at`, 'America/New_York', 'UTC'),
            `last_synced_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `event_guest_links` SET
  `cancelled_at` = IF(`cancelled_at` < @import_boundary
              AND CONVERT_TZ(`cancelled_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`cancelled_at`, 'America/New_York', 'UTC'),
            `cancelled_at`),
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `expires_at` = IF(`expires_at` < @import_boundary
              AND CONVERT_TZ(`expires_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`expires_at`, 'America/New_York', 'UTC'),
            `expires_at`),
  `used_at` = IF(`used_at` < @import_boundary
              AND CONVERT_TZ(`used_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`used_at`, 'America/New_York', 'UTC'),
            `used_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `event_rsvps` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `updated_at` = IF(`updated_at` < @import_boundary
              AND CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC'),
            `updated_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `events` SET
  `cancelled_at` = IF(`cancelled_at` < @import_boundary
              AND CONVERT_TZ(`cancelled_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`cancelled_at`, 'America/New_York', 'UTC'),
            `cancelled_at`),
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `published_at` = IF(`published_at` < @import_boundary
              AND CONVERT_TZ(`published_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`published_at`, 'America/New_York', 'UTC'),
            `published_at`),
  `reservation_confirmed_at` = IF(`reservation_confirmed_at` < @import_boundary
              AND CONVERT_TZ(`reservation_confirmed_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`reservation_confirmed_at`, 'America/New_York', 'UTC'),
            `reservation_confirmed_at`),
  `updated_at` = IF(`updated_at` < @import_boundary
              AND CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC'),
            `updated_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `facebook_accounts` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `last_seen_at` = IF(`last_seen_at` < @import_boundary
              AND CONVERT_TZ(`last_seen_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`last_seen_at`, 'America/New_York', 'UTC'),
            `last_seen_at`),
  `linked_at` = IF(`linked_at` < @import_boundary
              AND CONVERT_TZ(`linked_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`linked_at`, 'America/New_York', 'UTC'),
            `linked_at`),
  `updated_at` = IF(`updated_at` < @import_boundary
              AND CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC'),
            `updated_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `facebook_event_attendees` SET
  `updated_at` = IF(`updated_at` < @import_boundary
              AND CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC'),
            `updated_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `feedback` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `resolved_at` = IF(`resolved_at` < @import_boundary
              AND CONVERT_TZ(`resolved_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`resolved_at`, 'America/New_York', 'UTC'),
            `resolved_at`),
  `seen_at` = IF(`seen_at` < @import_boundary
              AND CONVERT_TZ(`seen_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`seen_at`, 'America/New_York', 'UTC'),
            `seen_at`),
  `updated_at` = IF(`updated_at` < @import_boundary
              AND CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC'),
            `updated_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `feedback_notes` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `feedback_upvotes` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `inbound_emails` SET
  `received_at` = IF(`received_at` < @import_boundary
              AND CONVERT_TZ(`received_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`received_at`, 'America/New_York', 'UTC'),
            `received_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `invites` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `expires_at` = IF(`expires_at` < @import_boundary
              AND CONVERT_TZ(`expires_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`expires_at`, 'America/New_York', 'UTC'),
            `expires_at`),
  `redeemed_at` = IF(`redeemed_at` < @import_boundary
              AND CONVERT_TZ(`redeemed_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`redeemed_at`, 'America/New_York', 'UTC'),
            `redeemed_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `location_photos` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `location_ratings` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `updated_at` = IF(`updated_at` < @import_boundary
              AND CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC'),
            `updated_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `locations` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `enriched_at` = IF(`enriched_at` < @import_boundary
              AND CONVERT_TZ(`enriched_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`enriched_at`, 'America/New_York', 'UTC'),
            `enriched_at`),
  `updated_at` = IF(`updated_at` < @import_boundary
              AND CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC'),
            `updated_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `login_sessions` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `last_active_at` = IF(`last_active_at` < @import_boundary
              AND CONVERT_TZ(`last_active_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`last_active_at`, 'America/New_York', 'UTC'),
            `last_active_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `member_achievements` SET
  `earned_at` = IF(`earned_at` < @import_boundary
              AND CONVERT_TZ(`earned_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`earned_at`, 'America/New_York', 'UTC'),
            `earned_at`),
  `seen_at` = IF(`seen_at` < @import_boundary
              AND CONVERT_TZ(`seen_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`seen_at`, 'America/New_York', 'UTC'),
            `seen_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `member_points` SET
  `awarded_at` = IF(`awarded_at` < @import_boundary
              AND CONVERT_TZ(`awarded_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`awarded_at`, 'America/New_York', 'UTC'),
            `awarded_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `merch_config` SET
  `updated_at` = IF(`updated_at` < @import_boundary
              AND CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC'),
            `updated_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `notification_preferences` SET
  `updated_at` = IF(`updated_at` < @import_boundary
              AND CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC'),
            `updated_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `notifications` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `read_at` = IF(`read_at` < @import_boundary
              AND CONVERT_TZ(`read_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`read_at`, 'America/New_York', 'UTC'),
            `read_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `oauth_accounts` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `oauth_handoffs` SET
  `consumed_at` = IF(`consumed_at` < @import_boundary
              AND CONVERT_TZ(`consumed_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`consumed_at`, 'America/New_York', 'UTC'),
            `consumed_at`),
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `expires_at` = IF(`expires_at` < @import_boundary
              AND CONVERT_TZ(`expires_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`expires_at`, 'America/New_York', 'UTC'),
            `expires_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `push_subscriptions` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `tenant_secrets` SET
  `updated_at` = IF(`updated_at` < @import_boundary
              AND CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC'),
            `updated_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `user_city_preferences` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`)
WHERE tenant_id = @imported_tenant;

UPDATE `users` SET
  `created_at` = IF(`created_at` < @import_boundary
              AND CONVERT_TZ(`created_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`created_at`, 'America/New_York', 'UTC'),
            `created_at`),
  `deleted_at` = IF(`deleted_at` < @import_boundary
              AND CONVERT_TZ(`deleted_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`deleted_at`, 'America/New_York', 'UTC'),
            `deleted_at`),
  `email_verification_expires_at` = IF(`email_verification_expires_at` < @import_boundary
              AND CONVERT_TZ(`email_verification_expires_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`email_verification_expires_at`, 'America/New_York', 'UTC'),
            `email_verification_expires_at`),
  `email_verified_at` = IF(`email_verified_at` < @import_boundary
              AND CONVERT_TZ(`email_verified_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`email_verified_at`, 'America/New_York', 'UTC'),
            `email_verified_at`),
  `hard_delete_at` = IF(`hard_delete_at` < @import_boundary
              AND CONVERT_TZ(`hard_delete_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`hard_delete_at`, 'America/New_York', 'UTC'),
            `hard_delete_at`),
  `last_failed_login_at` = IF(`last_failed_login_at` < @import_boundary
              AND CONVERT_TZ(`last_failed_login_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`last_failed_login_at`, 'America/New_York', 'UTC'),
            `last_failed_login_at`),
  `last_login_at` = IF(`last_login_at` < @import_boundary
              AND CONVERT_TZ(`last_login_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`last_login_at`, 'America/New_York', 'UTC'),
            `last_login_at`),
  `last_qualifying_login_at` = IF(`last_qualifying_login_at` < @import_boundary
              AND CONVERT_TZ(`last_qualifying_login_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`last_qualifying_login_at`, 'America/New_York', 'UTC'),
            `last_qualifying_login_at`),
  `last_seen_announcement_at` = IF(`last_seen_announcement_at` < @import_boundary
              AND CONVERT_TZ(`last_seen_announcement_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`last_seen_announcement_at`, 'America/New_York', 'UTC'),
            `last_seen_announcement_at`),
  `last_seen_release_at` = IF(`last_seen_release_at` < @import_boundary
              AND CONVERT_TZ(`last_seen_release_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`last_seen_release_at`, 'America/New_York', 'UTC'),
            `last_seen_release_at`),
  `login_locked_until` = IF(`login_locked_until` < @import_boundary
              AND CONVERT_TZ(`login_locked_until`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`login_locked_until`, 'America/New_York', 'UTC'),
            `login_locked_until`),
  `membership_expires_at` = IF(`membership_expires_at` < @import_boundary
              AND CONVERT_TZ(`membership_expires_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`membership_expires_at`, 'America/New_York', 'UTC'),
            `membership_expires_at`),
  `password_reset_expires_at` = IF(`password_reset_expires_at` < @import_boundary
              AND CONVERT_TZ(`password_reset_expires_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`password_reset_expires_at`, 'America/New_York', 'UTC'),
            `password_reset_expires_at`),
  `updated_at` = IF(`updated_at` < @import_boundary
              AND CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC') IS NOT NULL,
            CONVERT_TZ(`updated_at`, 'America/New_York', 'UTC'),
            `updated_at`)
WHERE tenant_id = @imported_tenant;

COMMIT;
