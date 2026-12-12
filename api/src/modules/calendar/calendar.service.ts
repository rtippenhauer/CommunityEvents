import { Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import type { Prisma, users as User } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { EventStatus, InboundEmailOutcome, RsvpStatus } from '../../database/enums';
import { instantToWallClock, wallClockToInstant, zoneAbbreviation } from '../../common/utils/timezone.util';
import { CommunityTimeService } from '../../common/tenant/community-time.service';
import { icsEscape, toIcsUtcString, foldIcsLine, icsSequence, EVENT_DURATION_MS, eventUid, parseEventUid, parseSelftestUid, unfoldIcs } from '../../common/utils/ics.util';
import { LocationVisibilityService } from '../../common/services/location-visibility.service';
import { AppConfigService } from '../app-config/app-config.service';
import { CitiesService } from '../cities/cities.service';
import { CityPreferencesService } from '../cities/city-preferences.service';
import { TenantResolutionService } from '../../common/tenant/tenant-resolution.service';
import { runUnscoped, runWithTenant } from '../../common/tenant/tenant-store';
import type { TenantContext } from '../../common/tenant/tenant-context';
import { extractIcalFromEmail } from './ical-extract.util';
import { MailSelfTestService } from '../email/mail-selftest.service';
import { resolveQuotaTimeZone } from '../../common/email/quota-day';

/**
 * What an inbound calendar reply turned out to mean (v2-34).
 *
 * `processRsvpReply` returns one of these instead of logging and returning
 * `void`, so its caller can write a single row to the inbound log. Everything
 * but `outcome` is best-effort: most failure outcomes stop before there is an
 * event or a member to name, and the screen is honest about that rather than
 * inventing values.
 *
 * `tenantId` is **the community the message turned out to belong to**, which is
 * not necessarily the host it arrived on — see `TENANT_MISMATCH`, where they
 * differ and that difference is the whole finding.
 */
/**
 * The three PARTSTATs a calendar client sends, and what each means to us.
 *
 * Module-level and shared by the event path and the self-test path (v2-48)
 * rather than rebuilt inside the handler: the mapping is a property of the
 * iCalendar spec, not of which kind of reply arrived, and two copies would be
 * two things to keep in step.
 */
const PARTSTAT_TO_RSVP: Record<string, RsvpStatus> = {
  ACCEPTED: RsvpStatus.GOING,
  TENTATIVE: RsvpStatus.MAYBE,
  DECLINED: RsvpStatus.NOT_GOING,
};

export interface RsvpReplyOutcome {
  outcome: InboundEmailOutcome;
  detail?: string;
  tenantId?: number | null;
  eventId?: number | null;
  userId?: number | null;
  rsvpStatus?: string | null;
}

/**
 * The minimum an event needs to expose to be rendered into an .ics entry.
 *
 * Deliberately structural rather than a Prisma type: calendar is fed both by
 * its own queries and by EventsService, and neither should have to hand over a
 * whole row to get an entry rendered.
 *
 * `eventDate: Date | string` and `eventTime: Date | string` stood here until
 * `v2-98` -- a union left over from the TypeORM transition, when the two
 * implementations disagreed about whether a DATE column came back as a Date or
 * a string. Both columns are gone and the start is one instant, so the
 * ambiguity it existed to absorb cannot arise.
 *
 * `tenantId` and `cityId` are here because rendering a time needs the zone,
 * and the zone belongs to the community (and possibly to the city).
 */
export interface IcsEventLike {
  id: number;
  title: string;
  startsAt: Date;
  tenantId: number;
  cityId: number | null;
  updatedAt: Date;
  status: string;
  // Both are NOT NULL in the schema; an event always carries its location
  // snapshot even when the linked location row is gone.
  locationName: string;
  locationAddress: string;
  location?: { id: number; isPrivate: boolean } | null;
}

export interface CalendarSettingsResponse {
  url: string;
  rsvpOnly: boolean;
  /**
   * On/off since v2-24, where it used to be `none | city | all`. Which cities
   * it covers is `cityIds` below, so the two "on" arms collapsed into one flag
   * plus a set that can name more than one city.
   */
  autoInvite: boolean;
  /** The member's chosen cities; **empty means every city**. */
  cityIds: number[];
  /** Active cities to choose from, so the screen needs one request, not two. */
  cities: Array<{ id: number; name: string }>;
  /** False when this community does not use cities at all. */
  citiesEnabled: boolean;
}

interface CacheEntry {
  ics: string;
  expiresAt: number;
}

/**
 * The two per-community addresses an .ics carries: the reply-to shown to
 * members, and the ORGANIZER the calendar client displays. Grouped because they
 * are always resolved and passed together.
 */
interface FeedContacts {
  support: string;
  organizer: string;
}

@Injectable()
export class CalendarService {
  private readonly logger = new Logger(CalendarService.name);
  private readonly cache = new Map<string, CacheEntry>();
  private readonly userTokenMap = new Map<number, string>();
  private readonly TTL_MS = 15 * 60 * 1000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly locationVisibility: LocationVisibilityService,
    private readonly appConfig: AppConfigService,
    private readonly tenantResolution: TenantResolutionService,
    private readonly cities: CitiesService,
    private readonly cityPreferences: CityPreferencesService,
    private readonly selfTest: MailSelfTestService,
    private readonly communityTime: CommunityTimeService,
  ) {}

  // Per-instance branding for generated calendar files (Phase 32/33). Same
  // configurable rows the UI/emails read, so a fork's .ics carries its own
  // name and event term instead of hardcoded "DinnerBears"/"Dinner".
  private async getBrand(): Promise<{ brandName: string; eventSingular: string; eventPlural: string }> {
    const [brandName, eventSingular, eventPlural] = await Promise.all([
      this.appConfig.getSiteSetting('brand_name'),
      this.appConfig.getSiteSetting('term_dinner_singular'),
      this.appConfig.getSiteSetting('term_dinner_plural'),
    ]);
    return { brandName, eventSingular, eventPlural };
  }

  // ── Token management ────────────────────────────────────────────────────────

  async getOrCreateToken(userId: number): Promise<string> {
    const user = await this.prisma.users.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');
    if (user.calendarToken) return user.calendarToken;

    const token = randomUUID();
    await this.prisma.users.update({ where: { id: userId }, data: { calendarToken: token } });
    this.userTokenMap.set(userId, token);
    return token;
  }

  async regenerateToken(userId: number): Promise<string> {
    const user = await this.prisma.users.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    if (user.calendarToken) {
      this.cache.delete(user.calendarToken);
      this.userTokenMap.delete(userId);
    }

    const token = randomUUID();
    await this.prisma.users.update({ where: { id: userId }, data: { calendarToken: token } });
    this.userTokenMap.set(userId, token);
    return token;
  }

  // Async now: the host is the tenant's, not APP_URL's. A feed subscribed on one
  // community's host must keep pointing there -- the token behind it resolves
  // against `users`, which is scoped.
  async feedUrl(token: string): Promise<string> {
    const appUrl = await this.tenantResolution.baseUrlFor();
    return `${appUrl}/api/v1/calendar/feed.ics?token=${token}`;
  }

  // ── Settings ─────────────────────────────────────────────────────────────────

  async getSettings(userId: number): Promise<CalendarSettingsResponse> {
    const user = await this.prisma.users.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const citiesEnabled = await this.cities.isEnabled();
    const [token, cityIds, cities] = await Promise.all([
      this.getOrCreateToken(userId),
      this.cityPreferences.getCityIds(userId),
      citiesEnabled ? this.cities.findAll() : Promise.resolve([]),
    ]);

    return {
      url: await this.feedUrl(token),
      rsvpOnly: user.calendarRsvpOnly ?? false,
      autoInvite: user.calendarAutoInvite ?? false,
      cityIds,
      cities: cities.map((c) => ({ id: c.id, name: c.name })),
      citiesEnabled,
    };
  }

  /**
   * `cityIds` is the whole set, not a delta — an omitted key leaves it alone
   * and an empty array means "every city", which is a choice a member can make
   * and not the same as not mentioning it.
   */
  async updateSettings(
    userId: number,
    dto: { rsvpOnly?: boolean; autoInvite?: boolean; cityIds?: number[] },
  ): Promise<CalendarSettingsResponse> {
    const updates: Prisma.usersUpdateInput = {};
    if (dto.rsvpOnly !== undefined) updates.calendarRsvpOnly = dto.rsvpOnly;
    if (dto.autoInvite !== undefined) updates.calendarAutoInvite = dto.autoInvite;

    if (Object.keys(updates).length > 0) {
      await this.prisma.users.update({ where: { id: userId }, data: updates });
    }
    if (dto.cityIds !== undefined) {
      await this.cityPreferences.setCityIds(userId, dto.cityIds);
    }
    if (Object.keys(updates).length > 0 || dto.cityIds !== undefined) {
      this.invalidateForUser(userId);
    }

    return this.getSettings(userId);
  }

  // ── Feed generation ──────────────────────────────────────────────────────────

  async getFeed(token: string): Promise<string> {
    const cached = this.cache.get(token);
    if (cached && cached.expiresAt > Date.now()) return cached.ics;

    const user = await this.prisma.users.findUnique({ where: { calendarToken: token } });
    if (!user) throw new UnauthorizedException('Invalid calendar token');

    const ics = await this.buildFeed(user);
    this.cache.set(token, { ics, expiresAt: Date.now() + this.TTL_MS });
    this.userTokenMap.set(user.id, token);
    return ics;
  }

  // Stays on APP_URL deliberately: this asks "is this deployment stage", which
  // is a property of the deployment and not of any tenant. It builds no link.
  private appName(brandName: string): string {
    const url = this.config.get<string>('APP_URL', 'https://communityeventsproject.com');
    return url.includes('stage') ? `${brandName} - Stage` : brandName;
  }

  // Resolved once per feed and threaded through, rather than looked up inside
  // buildVEvent: that runs once per event in a .map(), so a read there would be
  // N app_config queries for one feed, and would make the builder async for no
  // reason other than configuration.
  private async contactsFor(tenantId?: number): Promise<FeedContacts> {
    const [support, organizer] = await Promise.all([
      this.appConfig.supportEmail(tenantId),
      this.appConfig.calendarOrganizerEmail(tenantId),
    ]);
    return { support, organizer };
  }

  private async buildFeed(user: User): Promise<string> {
    // The subscriber's own tenant: a feed is fetched by token with no session,
    // so there may be no ambient context to inherit.
    const appUrl = await this.tenantResolution.baseUrlFor(user.tenantId);
    const brand = await this.getBrand();

    const rsvps = await this.prisma.event_rsvps.findMany({
      where: { userId: user.id },
      select: { eventId: true, status: true },
    });
    const rsvpMap = new Map(rsvps.map((r) => [r.eventId, r.status]));

    const today = new Date().toISOString().split('T')[0];

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const cutoffDate = sevenDaysAgo.toISOString().split('T')[0];

    // The same preference set the event list and the auto-invite targeting
    // read, which is what keeps the three from drifting apart. Empty means
    // every city.
    const cityFilter = await this.cityPreferences.eventFilter(user.id);
    const rsvpOnly = user.calendarRsvpOnly ?? false;

    // Published events from today on, plus cancelled ones for a week after --
    // a cancelled event has to keep appearing briefly so subscribed calendars
    // receive the cancellation rather than silently dropping the entry.
    // Bounds are instants now (v2-98). `today` and `cutoffDate` are already
    // the community's own days, so each is anchored to the start of that day
    // where the community is rather than to midnight UTC.
    const feedZone = await this.communityTime.zoneFor();
    let events = await this.prisma.events.findMany({
      where: {
        OR: [
          {
            status: EventStatus.PUBLISHED,
            startsAt: { gte: wallClockToInstant(today, '00:00:00', feedZone) },
          },
          {
            status: EventStatus.CANCELLED,
            startsAt: { gte: wallClockToInstant(cutoffDate, '00:00:00', feedZone) },
          },
        ],
        ...cityFilter,
      },
      include: { location: true },
      orderBy: [{ startsAt: 'asc' }],
    });

    if (rsvpOnly) {
      events = events.filter((e) => rsvpMap.has(e.id));
    }

    if (events.length === 0) return this.emptyFeed(brand);

    // The subscriber's own tenant again, for the same reason appUrl uses it:
    // a feed is fetched by token, so there is no session to inherit from.
    const contacts = await this.contactsFor(user.tenantId);
    const vevents = events.map((e) =>
      this.buildVEvent(e, rsvpMap.get(e.id) ?? null, appUrl, brand, contacts, feedZone),
    );

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      `PRODID:-//${brand.brandName}//${brand.brandName} Calendar//EN`,
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      foldIcsLine(`X-WR-CALNAME:${this.appName(brand.brandName)} — ${user.fullName}`),
      `X-WR-CALDESC:Your upcoming ${brand.brandName} ${brand.eventPlural.toLowerCase()}`,
      'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
      'X-PUBLISHED-TTL:PT15M',
      `X-WR-TIMEZONE:${feedZone}`,
      ...vevents.flat(),
      'END:VCALENDAR',
    ];

    return lines.join('\r\n');
  }

  private buildVEvent(
    event: IcsEventLike,
    rsvpStatus: string | null,
    appUrl: string,
    brand: { brandName: string; eventSingular: string; eventPlural: string },
    contacts: FeedContacts,
    /**
     * The community's zone. Passed in rather than resolved here because this
     * method is synchronous and a feed renders many events at once -- the
     * caller resolves it once for the whole feed.
     */
    zone: string,
  ): string[] {
    const { brandName, eventSingular } = brand;

    // The stored column already *is* the UTC instant RFC 5545 asks for, so
    // there is no conversion left here to get backwards (v2-62).
    const startUtc = event.startsAt;
    const endUtc = new Date(startUtc.getTime() + EVENT_DURATION_MS);
    const dtStart = toIcsUtcString(startUtc);
    const dtEnd = toIcsUtcString(endUtc);
    const lastMod = toIcsUtcString(new Date(event.updatedAt));
    const dtStamp = toIcsUtcString(new Date());
    const sequence = icsSequence(new Date(event.updatedAt));

    const isCancelled = event.status === EventStatus.CANCELLED;

    // The readable body is the instant rendered in the community's zone.
    const wall = instantToWallClock(startUtc, zone);
    const [y, m, d] = wall.date.split('-').map(Number);
    const [h, min] = wall.time.split(':').map(Number);
    const dayName = new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long' });
    const monthName = new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'long' });
    const hour12 = h % 12 || 12;
    const ampm = h >= 12 ? 'PM' : 'AM';
    // The label was a hardcoded `ET`, true only for a community in Eastern.
    const timeStr = `${hour12}:${String(min).padStart(2, '0')} ${ampm} ${zoneAbbreviation(startUtc, zone)}`;

    const rsvpLine = rsvpStatus
      ? `🤝 Your RSVP: ${{ going: 'GOING', maybe: 'MAYBE', not_going: 'NOT GOING' }[rsvpStatus] ?? rsvpStatus.toUpperCase()}`
      : `👉 RSVP now: ${appUrl}/events/${event.id}`;

    const addressVisible = this.locationVisibility.canViewAddressSync(
      event.location ?? { id: -1, isPrivate: false },
      false,
      rsvpStatus === RsvpStatus.GOING,
    );
    const locationAddress = addressVisible ? event.locationAddress : null;

    const description = [
      `${brandName} ${eventSingular}`,
      '',
      `🍽 ${event.locationName}`,
      locationAddress || '',
      '',
      `📅 ${dayName}, ${monthName} ${d} at ${timeStr}`,
      '',
      rsvpLine,
      '',
      `View details: ${appUrl}/events/${event.id}`,
      '',
      '---',
      `Questions? Reply to ${contacts.support}`,
      `To manage your calendar subscription, visit your ${brandName} account settings.`,
    ].filter(Boolean).join('\n');

    const location = locationAddress
      ? `${event.locationName}, ${locationAddress}`
      : event.locationName;

    const lines = [
      'BEGIN:VEVENT',
      `UID:${eventUid(event.id)}`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${dtStart}`,
      `DTEND:${dtEnd}`,
      `LAST-MODIFIED:${lastMod}`,
      `SEQUENCE:${sequence}`,
      foldIcsLine(`SUMMARY:${icsEscape(isCancelled ? `[CANCELLED] ${event.locationName}` : `${brandName} ${eventSingular} at ${event.locationName}`)}`),
      foldIcsLine(`LOCATION:${icsEscape(location)}`),
      foldIcsLine(`DESCRIPTION:${icsEscape(description)}`),
      foldIcsLine(`URL:${appUrl}/events/${event.id}`),
      `ORGANIZER;CN=${brandName}:mailto:${contacts.organizer}`,
      `STATUS:${isCancelled ? 'CANCELLED' : 'CONFIRMED'}`,
      'END:VEVENT',
    ];

    return lines;
  }

  private emptyFeed(brand: { brandName: string; eventPlural: string }): string {
    return [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      `PRODID:-//${brand.brandName}//${brand.brandName} Calendar//EN`,
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${this.appName(brand.brandName)}`,
      `X-WR-CALDESC:Your upcoming ${brand.brandName} ${brand.eventPlural.toLowerCase()}`,
      'REFRESH-INTERVAL;VALUE=DURATION:PT15M',
      'X-PUBLISHED-TTL:PT15M',
      'END:VCALENDAR',
    ].join('\r\n');
  }

  // ── Cache invalidation ────────────────────────────────────────────────────────

  invalidateForUser(userId: number): void {
    const token = this.userTokenMap.get(userId);
    if (token) this.cache.delete(token);
  }

  async invalidateAll(): Promise<void> {
    const users = await this.prisma.users.findMany({
      where: { calendarToken: { not: null } },
      select: { id: true },
    });
    for (const u of users) this.invalidateForUser(u.id);
  }

  // ── iCal helpers ─────────────────────────────────────────────────────────────

  // ── Email attachment (.ics for Phase 16b) ────────────────────────────────────

  // locationAddress override — see buildGoogleCalendarUrl's note in events.service.ts.
  async buildInviteAttachment(
    event: IcsEventLike,
    recipient: { name: string; email: string },
    appUrl: string,
    locationAddress: string | null = event.locationAddress,
    // `v2-50`: the caller may supply the instant so it can derive the SAME
    // SEQUENCE this attachment carries and record it. Defaulted, so every
    // existing call is unchanged. Recomputing `icsSequence(new Date())` at the
    // call site instead would usually agree and occasionally not, which is the
    // worst kind of nearly-right -- the stored value is what a later update is
    // required to exceed.
    at: Date = new Date(),
    /** See the note at `const sequence` below. */
    sequenceOverride?: number,
  ): Promise<string> {
    const { brandName, eventSingular } = await this.getBrand();
    // Ambient tenant here, unlike buildFeed: every caller reaches this from a
    // request or from a sweep that has already re-entered runWithTenant, and
    // resolves the appUrl it passes in the same way.
    const contacts = await this.contactsFor();
    const zone = await this.communityTime.zoneFor({
      tenantId: event.tenantId,
      cityId: event.cityId,
    });
    const startUtc = event.startsAt;
    const endUtc = new Date(startUtc.getTime() + EVENT_DURATION_MS);
    const dtStart = toIcsUtcString(startUtc);
    const dtEnd = toIcsUtcString(endUtc);
    const now = at;
    const lastMod = toIcsUtcString(new Date(event.updatedAt));
    const dtStamp = toIcsUtcString(now);
    // Keyed on when THIS invite was sent, not on when the event was last edited —
    // re-confirming the same RSVP (toggling away and back to Going) re-sends this
    // same UID with the event's unchanged updatedAt, so a SEQUENCE derived from
    // that never advances between sends and the client has no signal that the
    // later email supersedes the earlier one. See icsSequence for why it must
    // also never wrap.
    //
    // `v2-50` lets the caller override it. `icsSequence` has one-second
    // resolution, so a dinner published and then moved inside the same second
    // re-sends the SAME sequence and every client ignores the correction. The
    // requirement is "higher than the last one this address received", which
    // the recorded value knows and the clock does not.
    const sequence = sequenceOverride ?? icsSequence(now);

    // The readable body is the instant rendered in the community's zone.
    const wall = instantToWallClock(startUtc, zone);
    const [y, m, d] = wall.date.split('-').map(Number);
    const [h, min] = wall.time.split(':').map(Number);
    const dayName = new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long' });
    const monthName = new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'long' });
    const hour12 = h % 12 || 12;
    const ampm = h >= 12 ? 'PM' : 'AM';
    // The label was a hardcoded `ET`, true only for a community in Eastern.
    const timeStr = `${hour12}:${String(min).padStart(2, '0')} ${ampm} ${zoneAbbreviation(startUtc, zone)}`;

    const description = [
      `${brandName} ${eventSingular}`,
      '',
      `🍽 ${event.locationName}`,
      locationAddress || '',
      '',
      `📅 ${dayName}, ${monthName} ${d} at ${timeStr}`,
      '',
      `View details and RSVP: ${appUrl}/events/${event.id}`,
      '',
      '---',
      `Questions? Reply to ${contacts.support}`,
    ].join('\n');

    const location = locationAddress
      ? `${event.locationName}, ${locationAddress}`
      : event.locationName;

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      `PRODID:-//${brandName}//${brandName} Calendar//EN`,
      'CALSCALE:GREGORIAN',
      'METHOD:REQUEST',
      'BEGIN:VEVENT',
      `UID:${eventUid(event.id)}`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART:${dtStart}`,
      `DTEND:${dtEnd}`,
      `LAST-MODIFIED:${lastMod}`,
      `SEQUENCE:${sequence}`,
      foldIcsLine(`SUMMARY:${icsEscape(`${brandName} ${eventSingular} at ${event.locationName}`)}`),
      foldIcsLine(`LOCATION:${icsEscape(location)}`),
      foldIcsLine(`DESCRIPTION:${icsEscape(description)}`),
      foldIcsLine(`URL:${appUrl}/events/${event.id}`),
      `ORGANIZER;CN=${brandName}:mailto:${contacts.organizer}`,
      foldIcsLine(`ATTENDEE;CN=${icsEscape(recipient.name)};RSVP=TRUE:mailto:${recipient.email}`),
      'STATUS:CONFIRMED',
      'END:VEVENT',
      'END:VCALENDAR',
    ];

    return lines.join('\r\n');
  }

  /**
   * The withdrawal of an invite this service previously sent (`v2-50`).
   *
   * Until this existed, cancelling a published event mailed everyone a notice
   * and left the calendar entry sitting there. `grep "METHOD:" api/src` found
   * PUBLISH, REQUEST and the inbound REPLY/COUNTER, and nothing else -- there
   * has never been a way to remove an entry an invite created.
   *
   * **The UID is the whole mechanism**, and it is already right: `eventUid`
   * derives from the event id alone, so a CANCEL carries the same UID as the
   * REQUEST that created the entry however much the event has since been
   * edited. A client matches on it and withdraws the entry; get it wrong and
   * the member keeps the original and gains nothing.
   *
   * Deliberately thinner than the invite. No DESCRIPTION, no URL, no LOCATION:
   * a cancellation has nothing to tell anybody and no address to leak, which
   * also means it needs no visibility argument. DTSTART stays because RFC 5546
   * requires it, and SUMMARY stays so the client can name what it removed.
   *
   * `recipient` is not optional even though a CANCEL is valid without an
   * ATTENDEE, because Google matches the withdrawal against the attendee line
   * of the invite it is withdrawing. The caller holds the recorded address for
   * exactly this reason.
   */
  async buildCancelAttachment(
    event: IcsEventLike,
    recipient: { name: string; email: string },
    at: Date = new Date(),
    /** See buildInviteAttachment's -- the same guarantee, for the same reason. */
    sequenceOverride?: number,
  ): Promise<string> {
    const { brandName, eventSingular } = await this.getBrand();
    const contacts = await this.contactsFor();
    // The stored column already *is* the UTC instant RFC 5545 asks for, so
    // there is no conversion left here to get backwards (v2-62).
    const startUtc = event.startsAt;
    const endUtc = new Date(startUtc.getTime() + EVENT_DURATION_MS);

    // Same clock-derived sequence as the invite, for the same reason: it has to
    // be strictly higher than whatever the last REQUEST carried, and the event's
    // own updatedAt does not advance reliably between sends. Overridable for
    // the same reason the invite's is -- one-second resolution is not a
    // guarantee, and a withdrawal a client ignores leaves the entry in place.
    const sequence = sequenceOverride ?? icsSequence(at);

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      `PRODID:-//${brandName}//${brandName} Calendar//EN`,
      'CALSCALE:GREGORIAN',
      'METHOD:CANCEL',
      'BEGIN:VEVENT',
      `UID:${eventUid(event.id)}`,
      `DTSTAMP:${toIcsUtcString(at)}`,
      `DTSTART:${toIcsUtcString(startUtc)}`,
      `DTEND:${toIcsUtcString(endUtc)}`,
      `SEQUENCE:${sequence}`,
      foldIcsLine(`SUMMARY:${icsEscape(`${brandName} ${eventSingular} at ${event.locationName}`)}`),
      `ORGANIZER;CN=${brandName}:mailto:${contacts.organizer}`,
      foldIcsLine(`ATTENDEE;CN=${icsEscape(recipient.name)}:mailto:${recipient.email}`),
      'STATUS:CANCELLED',
      'END:VEVENT',
      'END:VCALENDAR',
    ];

    return lines.join('\r\n');
  }

  // ── Inbound reply processing (Phase 16c) ─────────────────────────────────────

  /**
   * `requestTenant` is the community whose host the reply was POSTed to, which
   * is NOT necessarily the one the reply is about. The Cloudflare Worker posts
   * everything arriving at a calendar address to one API_URL, and a community on
   * a subdomain of this deployment shares the deployment's calendar address --
   * so a reply about any of those communities' events lands on the root host.
   * The community is therefore taken from the event the UID names (event ids are
   * unique across the database), and everything after that runs inside it. The
   * host only narrows: a reply POSTed to a non-root community's own host is
   * accepted only for that community's events.
   */
  /**
   * Work out what an inbound reply means, and say so.
   *
   * **Returns an outcome rather than logging one** (v2-34). Every exit below
   * used to be a `logger.warn` and a bare `return`, which made the failure mode
   * "a member pressed Accept and their RSVP did not change", with a container
   * log line as the only evidence. The caller records what comes back, so the
   * thirteen places this can stop all reach the log through one write — Rob's
   * call (2026-10-20) and the reason this signature is not `void`.
   *
   * The logger lines stay. They cost nothing and the log row is a database
   * write that can itself fail, which is exactly when you want the old
   * evidence.
   */
  async processRsvpReply(
    rawEmail: string,
    requestTenant?: TenantContext,
  ): Promise<RsvpReplyOutcome> {
    const ical = extractIcalFromEmail(rawEmail);
    if (!ical) {
      this.logger.warn('rsvp-reply: no iCal block found in email');
      return { outcome: InboundEmailOutcome.NO_ICAL };
    }

    if (!/METHOD:REPLY/i.test(ical)) {
      // "Propose new time" in Google Calendar sends METHOD:COUNTER, and it is
      // the one non-reply a member sends on purpose. Reported as itself rather
      // than lumped in below: a counter-proposal is somebody asking for a
      // different time, and an admin can act on that -- where "not a calendar
      // reply" reads as though the message were irrelevant (Rob, stage,
      // 2026-10-21). Nothing automates it; a different time is a different
      // event, which is the organiser's call.
      if (/METHOD:COUNTER/i.test(ical)) {
        const proposed = this.proposedTimeFrom(ical);
        this.logger.log(`rsvp-reply: counter-proposal${proposed ? ` for ${proposed}` : ''}`);
        return {
          outcome: InboundEmailOutcome.COUNTER_PROPOSAL,
          detail: proposed ? `proposed ${proposed}` : 'proposed a different time',
          eventId: parseEventUid(ical) ?? undefined,
        };
      }
      this.logger.debug('rsvp-reply: not a METHOD:REPLY, ignoring');
      return { outcome: InboundEmailOutcome.NOT_A_REPLY };
    }

    // **The self-test is asked about first, not as a third UID alternative**
    // (v2-48). `parseEventUid` matches two literal event shapes and returns
    // null for everything else, and the next check turns null into
    // `UNKNOWN_UID` and discards the message -- so a self-test reply handled
    // further down would be thrown away before it ever got there.
    const selftestNonce = parseSelftestUid(ical);
    if (selftestNonce !== null) return this.processSelfTestReply(ical, selftestNonce);

    const eventId = parseEventUid(ical);
    if (eventId === null) {
      this.logger.warn('rsvp-reply: unrecognized UID format');
      return { outcome: InboundEmailOutcome.UNKNOWN_UID };
    }

    const { attendeeLine, partstatMatch, emailMatch } = this.parseAttendee(ical);

    if (!partstatMatch || !emailMatch) {
      this.logger.warn(`rsvp-reply: could not parse ATTENDEE line: ${attendeeLine || '(not found)'}`);
      this.logger.debug(`rsvp-reply: iCal snippet: ${ical.slice(0, 400)}`);
      return {
        outcome: InboundEmailOutcome.UNPARSEABLE_ATTENDEE,
        // The line itself, because this is the one failure where the fix
        // depends on what the sender actually wrote.
        detail: attendeeLine || '(no ATTENDEE line found)',
        eventId,
      };
    }

    const partstat = partstatMatch[1].toUpperCase();
    const attendeeEmail = emailMatch[1].trim().toLowerCase();

    const rsvpStatus = PARTSTAT_TO_RSVP[partstat];
    if (!rsvpStatus) {
      this.logger.debug(`rsvp-reply: unhandled PARTSTAT=${partstat}, ignoring`);
      return {
        outcome: InboundEmailOutcome.UNHANDLED_PARTSTAT,
        detail: `PARTSTAT=${partstat}`,
        eventId,
      };
    }

    const event = await runUnscoped(
      'calendar reply: the UID names an event, and the event names its community',
      async () =>
        await this.prisma.events.findUnique({
          where: { id: eventId },
          select: { id: true, tenantId: true, status: true },
        }),
    );
    if (!event || event.status !== EventStatus.PUBLISHED) {
      this.logger.warn(`rsvp-reply: event ${eventId} not found or not published`);
      return {
        outcome: InboundEmailOutcome.EVENT_NOT_FOUND,
        detail: event ? `event ${eventId} is ${event.status}, not published` : undefined,
        eventId,
      };
    }
    if (requestTenant && !requestTenant.isRoot && requestTenant.id !== event.tenantId) {
      this.logger.warn(
        `rsvp-reply: event ${eventId} belongs to tenant ${event.tenantId}, but the reply was posted to tenant ${requestTenant.id}'s host`,
      );
      // **The multi-tenant fault.** Recorded against the tenant that OWNS the
      // event, not the host the reply landed on: the question an operator is
      // answering is "whose reply went astray", and the event's community is
      // the one missing an RSVP. The host is in the detail so both ends of the
      // mismatch are on the row.
      return {
        outcome: InboundEmailOutcome.TENANT_MISMATCH,
        detail: `event belongs to tenant ${event.tenantId}, reply arrived on tenant ${requestTenant.id}'s host`,
        tenantId: event.tenantId,
        eventId,
      };
    }

    return runWithTenant(event.tenantId, async () =>
      this.recordRsvpReply(eventId, attendeeEmail, rsvpStatus, event.tenantId),
    );
  }

  /**
   * The ATTENDEE line's PARTSTAT and address, with RFC 5545 continuations
   * unfolded first.
   *
   * Shared by the event path and the self-test path rather than written twice:
   * the two differ in what the UID means, not in how a client states who
   * replied and what they said.
   */
  private parseAttendee(ical: string): {
    attendeeLine: string;
    partstatMatch: RegExpMatchArray | null;
    emailMatch: RegExpMatchArray | null;
  } {
    // The same helper the UID parsers use. It was this line's inline copy,
    // which ran *after* the UID was parsed -- which is precisely how a folded
    // self-test UID reached stage and came back `unknown_uid`.
    const attendeeLine = unfoldIcs(ical).match(/^ATTENDEE[^:\r\n]*:[^\r\n]+/im)?.[0] ?? '';
    return {
      attendeeLine,
      partstatMatch: attendeeLine.match(/PARTSTAT=([A-Z-]+)/i),
      emailMatch: attendeeLine.match(/:mailto:([^\s;,\r\n]+)/i),
    };
  }

  /**
   * A reply to the mail-chain self-test (v2-48).
   *
   * **No `event_rsvps` row is ever written here**, and there is no event id to
   * write one against — which is what the separate UID namespace buys. The only
   * state this moves is the community's own self-test row, found from the nonce
   * with no ambient tenant.
   *
   * The replying address is deliberately not checked against anything. The
   * invite went to one address, chosen by the deployment from the session and
   * not by the request, and a client is free to reply as a delegate or from an
   * alias of the same mailbox — refusing those would fail the test for a
   * configuration that works.
   *
   * `tenantId` is set on every outcome this can reach, the unknown one
   * included, where it is explicitly null. "This arrived and matched no
   * community" is the most diagnostic row the inbound log can hold, and
   * `undefined` would make the caller fall back to whichever host the Worker
   * happened to POST to.
   */
  private async processSelfTestReply(ical: string, nonce: string): Promise<RsvpReplyOutcome> {
    const { attendeeLine, partstatMatch } = this.parseAttendee(ical);
    if (!partstatMatch) {
      this.logger.warn(
        `rsvp-reply: self-test reply with no PARTSTAT: ${attendeeLine || '(no ATTENDEE line found)'}`,
      );
      return {
        outcome: InboundEmailOutcome.UNPARSEABLE_ATTENDEE,
        detail: attendeeLine || '(no ATTENDEE line found)',
      };
    }

    const partstat = partstatMatch[1].toUpperCase();
    const rsvpStatus = PARTSTAT_TO_RSVP[partstat];
    if (!rsvpStatus) {
      this.logger.debug(`rsvp-reply: self-test reply with unhandled PARTSTAT=${partstat}`);
      return { outcome: InboundEmailOutcome.UNHANDLED_PARTSTAT, detail: `PARTSTAT=${partstat}` };
    }

    const result = await this.selfTest.recordReply(nonce, rsvpStatus);
    if (!result) {
      // A replayed invite, or one whose community has since had its Brevo key
      // replaced -- which resets the nonce deliberately, because a test that
      // passed against a key that is gone says nothing about the key in place.
      this.logger.warn('rsvp-reply: self-test nonce matches no community');
      return {
        outcome: InboundEmailOutcome.SELFTEST_UNKNOWN,
        detail: 'no community holds this self-test nonce',
        tenantId: null,
      };
    }

    this.logger.log(
      `rsvp-reply: self-test reply ${result.replyCount} for tenant ${result.tenantId} (${rsvpStatus})`,
    );
    return {
      outcome: InboundEmailOutcome.SELFTEST_REPLY,
      // The count is what makes accept-then-decline legible in the log, rather
      // than the second reply looking like a duplicate delivery of the first.
      detail: `self-test reply ${result.replyCount}: ${partstat}`,
      tenantId: result.tenantId,
      rsvpStatus,
    };
  }

  /** The write half of a reply, run inside the event's own community. */
  /**
   * The time a counter-proposal is asking for, in words, or null.
   *
   * Best-effort on purpose: this decorates a log row, so an unparseable DTSTART
   * costs the detail and nothing else — `processRsvpReply` still reports the
   * outcome.
   *
   * **Rendered in the deployment's configured zone, not UTC** (Rob, stage,
   * 2026-10-22). The first version printed "proposed 2026-10-27 21:00 UTC",
   * which is correct and reads as wrong: every other time on that screen is
   * rendered in the viewer's own zone by the date pipe, so the one line a
   * human has to act on was the only one in a different zone — five hours out
   * from the time the member actually asked for. `EMAIL_QUOTA_TIMEZONE` is the
   * existing answer to "the operator's calendar", so it answers this too, and
   * the zone is named in the text rather than left to be assumed.
   */
  private proposedTimeFrom(ical: string): string | null {
    // The COUNTER's VEVENT carries the proposed start. `DTSTART;TZID=...:` and
    // the bare UTC `DTSTART:...Z` form are both in the wild.
    const match = ical.match(/^DTSTART[^:\r\n]*:(\d{8}T\d{6})Z?/im);
    if (!match) return null;
    const [, stamp] = match;
    const iso = `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(
      9,
      11,
    )}:${stamp.slice(11, 13)}:${stamp.slice(13, 15)}Z`;
    const when = new Date(iso);
    if (Number.isNaN(when.getTime())) return null;

    const { timeZone } = resolveQuotaTimeZone(this.config.get<string>('EMAIL_QUOTA_TIMEZONE'));
    try {
      return new Intl.DateTimeFormat('en-US', {
        timeZone,
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
      }).format(when);
    } catch {
      // A container built without full ICU knows only UTC. Falling back to the
      // instant is better than losing the detail, and saying so is better than
      // printing a local-looking time that is not local.
      return `${when.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
    }
  }

  private async recordRsvpReply(
    eventId: number,
    attendeeEmail: string,
    rsvpStatus: RsvpStatus,
    tenantId: number,
  ): Promise<RsvpReplyOutcome> {
    // findFirst: the address is only unique within a tenant. The extension
    // supplies the tenant, which processRsvpReply has just set to the event's
    // own -- so this finds the member the invitation was sent to, not a
    // same-address account in whichever community the reply was posted to.
    const user = await this.prisma.users.findFirst({ where: { email: attendeeEmail } });
    if (!user) {
      this.logger.warn(`rsvp-reply: no user found for ${attendeeEmail}`);
      return {
        outcome: InboundEmailOutcome.MEMBER_NOT_FOUND,
        detail: `no member of this community holds ${attendeeEmail}`,
        tenantId,
        eventId,
        rsvpStatus,
      };
    }

    const existing = await this.prisma.event_rsvps.findFirst({
      where: { eventId, userId: user.id },
    });
    if (existing) {
      // Understood, and it already said this. Reported as its own outcome
      // rather than as `recorded`: "we changed nothing" answers a different
      // question than "it worked", and a member asking why their reply did
      // nothing deserves the honest one.
      if (existing.status === rsvpStatus) {
        return {
          outcome: InboundEmailOutcome.UNCHANGED,
          tenantId,
          eventId,
          userId: user.id,
          rsvpStatus,
        };
      }
      await this.prisma.event_rsvps.update({
        where: { id: existing.id },
        data: { status: rsvpStatus },
      });
    } else {
      await this.prisma.event_rsvps.create({
        data: { eventId, userId: user.id, status: rsvpStatus, additionalGuests: 0 },
      });
    }

    this.invalidateForUser(user.id);
    this.logger.log(`rsvp-reply: ${attendeeEmail} → ${rsvpStatus} for event ${eventId}`);
    return {
      outcome: InboundEmailOutcome.RECORDED,
      tenantId,
      eventId,
      userId: user.id,
      rsvpStatus,
    };
  }
}
