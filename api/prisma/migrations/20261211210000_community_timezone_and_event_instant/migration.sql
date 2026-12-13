-- v2-98 — a community owns a timezone, and an event owns an instant.
--
-- `events.event_date` (DATE) + `events.event_time` (TIME) held a wall-clock
-- with no zone recorded anywhere, and `America/New_York` was hardcoded in
-- eleven places. This migration gives the community the zone and the event a
-- real UTC instant, then removes the two columns so there is one source of
-- truth for one fact.
--
-- **This migration moves data and cannot be undone by running it backwards.**
-- Dropping the wall-clock columns means the only record of an event's local
-- time afterwards is `starts_at` plus the zone that converted it. A verified
-- restorable database backup is required before this is deployed (Rob,
-- 2026-12-10: "we will need to do a backup before we roll out anything that
-- migrates dates") -- a conversion applied twice, or applied to a column that
-- was already UTC, is not something the data itself can tell you about
-- afterwards.
--
-- `CONVERT_TZ` with named zones needs MySQL's `mysql.time_zone_name` table
-- populated; with it empty the function returns NULL rather than erroring.
-- Verified loaded before writing this (1795 zones on the dev 9.7.2 and on the
-- Unraid 26.10.0 that serves stage and prod). The NOT NULL in step 5 is the
-- backstop: if the conversion ever yields NULL the migration fails there
-- rather than writing a wrong instant.

-- 1. The community's zone. Defaulted, not nullable, so step 4 has something to
--    read for every existing row -- the zone has to be populated before the
--    backfill, in that order. Eastern is correct for every tenant that exists
--    today; UTC would have moved every dinner five hours.
ALTER TABLE `tenants`
  ADD COLUMN `timezone` VARCHAR(64) NOT NULL DEFAULT 'America/New_York';

-- 2. The per-city override. NULL everywhere today, meaning "use the
--    community's". Added now rather than later so that a community spanning
--    two states is a data change instead of a second pass over every caller.
ALTER TABLE `cities`
  ADD COLUMN `timezone` VARCHAR(64) NULL;

-- 3. The instant, nullable for the moment so the backfill has somewhere to
--    write.
ALTER TABLE `events`
  ADD COLUMN `starts_at` DATETIME(0) NULL;

-- 4. Backfill, through each event's own zone rather than one zone for the
--    table: the city's if it has one, else the community's. `TIMESTAMP(d, t)`
--    glues the two columns into the naive wall-clock they always meant.
--
--    An ambiguous wall-clock (the repeated hour at fall-back) or a nonexistent
--    one (the skipped hour at spring-forward) is resolved by MySQL rather than
--    by us. No dinner is scheduled at 02:30, and the alternative -- converting
--    1066 rows in application code to match the runtime's tie-breaking exactly
--    -- buys nothing for times nobody books.
UPDATE `events` `e`
  LEFT JOIN `cities` `c` ON `c`.`id` = `e`.`city_id`
  INNER JOIN `tenants` `t` ON `t`.`id` = `e`.`tenant_id`
  SET `e`.`starts_at` = CONVERT_TZ(
    TIMESTAMP(`e`.`event_date`, `e`.`event_time`),
    COALESCE(`c`.`timezone`, `t`.`timezone`),
    'UTC'
  );

-- 5. Now that every row has one. This fails loudly if step 4 produced a NULL
--    for any row, which is the only signal that `CONVERT_TZ` silently declined
--    to do its job.
ALTER TABLE `events`
  MODIFY COLUMN `starts_at` DATETIME(0) NOT NULL;

-- 6. The Upcoming filter is now one indexable comparison against an instant
--    (v2-99) rather than raw SQL over a computed expression across two
--    columns.
--
--    **Created before the old one is dropped, not after.** `idx_city_date` is
--    the index InnoDB uses to enforce `fk_event_city`, so dropping it first
--    fails with "needed in a foreign key constraint" -- found by hand-testing
--    this migration against a copy of production rather than against the empty
--    database the e2e harness builds. With `(city_id, starts_at)` already in
--    place the FK has a leftmost `city_id` prefix to fall back on and the drop
--    is allowed.
--
--    The new index is named for the column it is on. The old name described a
--    column that is about to stop existing, and reusing it would have forced a
--    rename step for no benefit.
CREATE INDEX `idx_city_starts_at` ON `events`(`city_id`, `starts_at`);
DROP INDEX `idx_city_date` ON `events`;

-- 7. The wall-clock columns go. Keeping them would mean two sources of truth
--    for one fact, and any code path still reading them would keep the
--    original zoneless bug alive.
ALTER TABLE `events`
  DROP COLUMN `event_date`,
  DROP COLUMN `event_time`;
