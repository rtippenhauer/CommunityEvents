import { Injectable } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma/prisma.service';
import { currentTenantId, runUnscoped, runWithTenant } from './tenant-store';
import {
  DEFAULT_COMMUNITY_TIME_ZONE,
  instantToWallClock,
  resolveTimeZone,
  todayInZone,
  wallClockToInstant,
} from '../utils/timezone.util';

/**
 * What time it is in a community, for code that has a database (v2-98).
 *
 * `timezone.util.ts` is the pure arithmetic; this is the part that knows where
 * the zone is stored. **The split is the point.** Services ask this service and
 * never touch `tenants.timezone` or `cities.timezone`, so when a third level of
 * override appears there is one place to change rather than a hunt through
 * every caller — the same reason `resolveDefaultCityId` is the single answer to
 * which city is the default.
 *
 * **A city's zone overrides its community's**, which is why every method takes
 * an optional `cityId` rather than only a tenant: a community spanning two
 * states is expected rather than hypothetical (Rob, 2026-12-10).
 */
@Injectable()
export class CommunityTimeService {
  private readonly logger = new Logger(CommunityTimeService.name);

  /**
   * Resolved zones, keyed by `tenantId:cityId`.
   *
   * A community's zone is read on nearly every event render and changes about
   * never, so without this the Upcoming list would issue two extra queries per
   * event. The TTL is short because the alternative -- invalidating from the
   * admin write path -- is a second thing to remember, and a minute of staleness
   * after an admin changes their community's zone is not a defect anybody can
   * observe except by watching for it.
   */
  private readonly cache = new Map<string, { zone: string; expires: number }>();
  private static readonly CACHE_TTL_MS = 60_000;

  /** Zones already reported as unusable, so the log records each one once. */
  private readonly warned = new Set<string>();

  constructor(private readonly prisma: PrismaService) {}

  /**
   * The zone a community's times are in.
   *
   * `tenantId` defaults to the ambient scope, which is what a request handler
   * wants. A cron sweeping every community must pass it explicitly -- that is
   * the `runUnscoped` finding rows / `runWithTenant` rendering content
   * distinction, and rendering a time is rendering.
   */
  async zoneFor(opts: { tenantId?: number; cityId?: number | null } = {}): Promise<string> {
    const tenantId = opts.tenantId ?? currentTenantId() ?? undefined;
    if (!tenantId) {
      // No context at all. Returning the default rather than throwing because
      // the callers that can reach here are startup paths and the fallback is
      // the behaviour every one of them had before this column existed.
      return DEFAULT_COMMUNITY_TIME_ZONE;
    }

    const cityId = opts.cityId ?? null;
    const key = `${tenantId}:${cityId ?? ''}`;
    const hit = this.cache.get(key);
    if (hit && hit.expires > Date.now()) return hit.zone;

    // `tenants` is a global model -- it is the registry the scoping reads from
    // -- so this lookup is deliberately outside any tenant filter and says so.
    // Awaited *inside* the callback, not outside: a Prisma promise is lazy, so
    // `runUnscoped(..., () => prisma.x.find())` builds the query in context and
    // runs it after the context has already exited.
    const tenant = await runUnscoped(
      'read a community own timezone for rendering its event times',
      async () =>
        await this.prisma.tenants.findUnique({
          where: { id: tenantId },
          select: { timezone: true },
        }),
    );

    // `cities` is scoped, so the lookup has to run in the community's context
    // rather than the caller's. Not filtered on `isActive`: hiding a city from
    // a chooser and hiding it from resolution are different questions, and a
    // retired city's events still happen at a real time.
    const city = cityId
      ? await runWithTenant(
          tenantId,
          async () =>
            await this.prisma.cities.findUnique({
              where: { id: cityId },
              select: { timezone: true },
            }),
        )
      : null;

    const resolved = resolveTimeZone({
      tenantTimeZone: tenant?.timezone,
      cityTimeZone: city?.timezone,
    });

    if (resolved.invalid && !this.warned.has(resolved.invalid)) {
      this.warned.add(resolved.invalid);
      this.logger.warn(
        `Stored timezone "${resolved.invalid}" is not a zone this runtime knows ` +
          `(tenant ${tenantId}${cityId ? `, city ${cityId}` : ''}); ` +
          `falling back to ${resolved.timeZone}.`,
      );
    }

    this.cache.set(key, {
      zone: resolved.timeZone,
      expires: Date.now() + CommunityTimeService.CACHE_TTL_MS,
    });
    return resolved.timeZone;
  }

  /** Today's date in the community's zone, as `YYYY-MM-DD`. */
  async today(
    opts: { tenantId?: number; cityId?: number | null; now?: Date } = {},
  ): Promise<string> {
    return todayInZone(await this.zoneFor(opts), opts.now ?? new Date());
  }

  /**
   * The instant at which a wall-clock date and time occurs in the community's
   * zone -- what an admin typed into the form, turned into a real moment.
   */
  async toInstant(
    dateStr: string,
    timeStr: string,
    opts: { tenantId?: number; cityId?: number | null } = {},
  ): Promise<Date> {
    return wallClockToInstant(dateStr, timeStr, await this.zoneFor(opts));
  }

  /**
   * An instant as the community sees it on a clock.
   *
   * This is what puts `eventDate` and `eventTime` back into an HTTP response
   * after `v2-98` dropped the columns behind them, so the frontend is unchanged.
   */
  async toWallClock(
    instant: Date,
    opts: { tenantId?: number; cityId?: number | null } = {},
  ): Promise<{ date: string; time: string }> {
    return instantToWallClock(instant, await this.zoneFor(opts));
  }

  /**
   * Forget every cached zone.
   *
   * For the admin write path that changes a community's or a city's zone, where
   * waiting out the TTL would make the change look like it had not been saved.
   */
  invalidate(): void {
    this.cache.clear();
  }
}
