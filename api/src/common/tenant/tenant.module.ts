import { Global, Module } from '@nestjs/common';
import { TenantResolutionService } from './tenant-resolution.service';
import { TenantOAuthService } from './tenant-oauth.service';
import { CommunityTimeService } from './community-time.service';
import { TimeZoneChangeService } from './timezone-change.service';

/**
 * Global because the resolution cache must be one instance process-wide — a
 * per-module copy would multiply the database lookups it exists to avoid, and
 * clearing one would leave the others stale. `CommunityTimeService` caches
 * resolved timezones and is here for the same reason.
 */
@Global()
@Module({
  providers: [TenantResolutionService, TenantOAuthService, CommunityTimeService, TimeZoneChangeService],
  exports: [TenantResolutionService, TenantOAuthService, CommunityTimeService, TimeZoneChangeService],
})
export class TenantModule {}
