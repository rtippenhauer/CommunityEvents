-- `updated_at` stopped moving at the cutover (v2-100).
--
-- v1 stamped the column through TypeORM's `@UpdateDateColumn`, on every write.
-- The Prisma rewrite carried the column over and dropped the behaviour, so 16
-- of the 17 models holding it have had a frozen `updated_at` since the cutover
-- -- it equals `created_at` for every row written by v2. Production event 91
-- was created at 01:36:03, cancelled at 01:44:56 and published at 01:45:03,
-- and still reports 01:36:03.
--
-- The repair is `@updatedAt` in schema.prisma, which is client-side and needs
-- no DDL: Prisma supplies the value on every update, in UTC, through the same
-- path as every other write.
--
-- THIS FILE EXISTS FOR THE OPPOSITE REASON -- to take a database-level
-- mechanism AWAY.
--
-- `facebook_accounts` and `facebook_event_attendees` were given
-- `ON UPDATE CURRENT_TIMESTAMP(6)` when the Muse sync tables were added. They
-- are the only two whose `updated_at` has kept moving, which made them look
-- like the ones that were right. They are not. `CURRENT_TIMESTAMP` is
-- evaluated by MySQL against its session time zone, and this server runs
-- `SYSTEM` -- Eastern. Measured on stage while writing this:
--
--     NOW()            2026-12-10 21:31:20
--     UTC_TIMESTAMP()  2026-12-11 02:31:20
--
-- The application reads these columns as UTC (`timezone: 'Z'` is pinned in
-- PrismaService, deliberately -- see the comment there). So every row these
-- two tables have touched carries a timestamp five hours early in winter and
-- four in summer, and leaving the default in place as a "backstop" would keep
-- writing new ones underneath the Prisma fix.
--
-- The `DEFAULT CURRENT_TIMESTAMP(6)` is left alone. It has the same Eastern
-- problem, but it only fires for an INSERT that omits the column, and Prisma's
-- `@default(now())` means that does not happen from application code. Every
-- such default in the schema is one question, answered once, by the UTC
-- conversion -- not piecemeal here.
--
-- No row is rewritten. Existing frozen and Eastern-stamped values stay exactly
-- as they are; this changes only what happens from the next write onward.
ALTER TABLE `facebook_accounts`
  MODIFY COLUMN `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6);

ALTER TABLE `facebook_event_attendees`
  MODIFY COLUMN `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6);
