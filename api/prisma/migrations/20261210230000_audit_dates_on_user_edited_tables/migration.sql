-- Audit dates on every table a person creates or edits (v2-101).
--
-- Rob, 2026-12-10: "anything created or edited by a user should be recorded,
-- anything automatically created, we don't need." Twenty-one tables were short
-- one half of the pair. Sixteen recorded when a row began and never when it
-- changed; five recorded the change and never the beginning.
--
-- Automatic tables are deliberately NOT included -- notifications,
-- login_sessions, oauth_accounts, oauth_handoffs, push_subscriptions,
-- email_queue, email_suppressions, email_log_views, inbound_emails,
-- member_achievements, member_points, the three facebook_* sync tables and
-- audit_log. Nor are join and append-only tables, where a row is inserted and
-- deleted but never edited and `updated_at` would always equal `created_at`:
-- user_city_preferences, release_feedback, feedback_upvotes,
-- event_facebook_links, demo_feedback. A column that always repeats another
-- one is not a record, it is a second thing to keep consistent.
--
-- THE BACKFILL IS THE POINT, and it is why this is not a plain ADD COLUMN.
--
-- A new `updated_at` left at its DEFAULT would read CURRENT_TIMESTAMP -- the
-- moment of the deploy -- so every row in the database would claim it was
-- edited the day this shipped. Rob: "If you have a create but no update,
-- default to update to the create." That is the only honest value: the row
-- has not been edited since it was created, as far as anything stored knows.
-- The same logic runs backwards for the five tables gaining `created_at`,
-- where `updated_at` is the only evidence of when the row existed.
--
-- `@updatedAt` in schema.prisma maintains these from here on, client-side and
-- in UTC. No ON UPDATE CURRENT_TIMESTAMP is added, for the reason v2-100 took
-- the two existing ones away: MySQL evaluates CURRENT_TIMESTAMP against its
-- session zone, which is Eastern on this server, while the application reads
-- these columns as UTC.
--
-- The DEFAULT CURRENT_TIMESTAMP on each new column has that same Eastern
-- problem, and is left in place to match every other timestamp column in this
-- schema rather than being half-fixed here. It fires only for an INSERT that
-- omits the column, which Prisma's `@default(now())` prevents from
-- application code. That is one question for the UTC conversion to answer
-- once, everywhere.


-- Sixteen tables that recorded the beginning but not the change.

ALTER TABLE `achievements` ADD COLUMN `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `achievements` SET `updated_at` = `created_at`;

ALTER TABLE `announcement_comments` ADD COLUMN `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `announcement_comments` SET `updated_at` = `created_at`;

ALTER TABLE `api_tokens` ADD COLUMN `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6);
UPDATE `api_tokens` SET `updated_at` = `created_at`;

ALTER TABLE `avatar` ADD COLUMN `updated_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6);
UPDATE `avatar` SET `updated_at` = `created_at`;

ALTER TABLE `cities` ADD COLUMN `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `cities` SET `updated_at` = `created_at`;

ALTER TABLE `content_flags` ADD COLUMN `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `content_flags` SET `updated_at` = `created_at`;

ALTER TABLE `content_reports` ADD COLUMN `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `content_reports` SET `updated_at` = `created_at`;

ALTER TABLE `custom_icons` ADD COLUMN `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `custom_icons` SET `updated_at` = `created_at`;

ALTER TABLE `demo_requests` ADD COLUMN `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `demo_requests` SET `updated_at` = `created_at`;

ALTER TABLE `event_comment_replies` ADD COLUMN `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `event_comment_replies` SET `updated_at` = `created_at`;

ALTER TABLE `event_comments` ADD COLUMN `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `event_comments` SET `updated_at` = `created_at`;

ALTER TABLE `event_guest_links` ADD COLUMN `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `event_guest_links` SET `updated_at` = `created_at`;

ALTER TABLE `feedback_notes` ADD COLUMN `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `feedback_notes` SET `updated_at` = `created_at`;

ALTER TABLE `invites` ADD COLUMN `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `invites` SET `updated_at` = `created_at`;

ALTER TABLE `location_photos` ADD COLUMN `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `location_photos` SET `updated_at` = `created_at`;

ALTER TABLE `tenants` ADD COLUMN `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `tenants` SET `updated_at` = `created_at`;


-- Five tables that recorded the change but not the beginning.

ALTER TABLE `app_config` ADD COLUMN `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `app_config` SET `created_at` = `updated_at`;

ALTER TABLE `email_provider_config` ADD COLUMN `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `email_provider_config` SET `created_at` = `updated_at`;

ALTER TABLE `merch_config` ADD COLUMN `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `merch_config` SET `created_at` = `updated_at`;

ALTER TABLE `notification_preferences` ADD COLUMN `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `notification_preferences` SET `created_at` = `updated_at`;

ALTER TABLE `tenant_secrets` ADD COLUMN `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE `tenant_secrets` SET `created_at` = `updated_at`;
