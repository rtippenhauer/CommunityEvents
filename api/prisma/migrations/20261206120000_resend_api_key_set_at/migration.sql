-- The overflow provider's key gains the timestamp the primary one already had,
-- so the two credential panels can say the same thing about the same fact.
-- Additive and nullable: existing rows report "no date recorded" rather than a
-- wrong one, which is honest -- nothing knows when those keys were set.
ALTER TABLE `email_provider_config`
  ADD COLUMN `resend_api_key_set_at` DATETIME NULL AFTER `brevo_api_key_set_at`;
