import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { randomBytes, randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import type {
  events as EventRow,
  event_guest_links as EventGuestLink,
  event_rsvps as EventRsvp,
  users as User,
} from '@prisma/client';
import { requireTenantId, runUnscoped, runWithTenant } from '../../common/tenant/tenant-store';
import { FacebookHeadcountService } from '../facebook/facebook-headcount.service';
import { AuditService } from '../audit/audit.service';
import { CitiesService } from '../cities/cities.service';
import { CityPreferencesService } from '../cities/city-preferences.service';
import { PrismaService } from '../../database/prisma/prisma.service';
import {
  EventStatus,
  InviteFlavor,
  InviteType,
  RsvpSource,
  RsvpStatus,
  UserRole,
  UserStatus,
} from '../../database/enums';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { SetReservationDto } from './dto/set-reservation.dto';
import { EmailService } from '../email/email.service';
import { EmailCategory } from '../email/email.constants';
import { CalendarService } from '../calendar/calendar.service';
import { PointsService, SecretDinnerResync } from '../community/points.service';
import { AchievementsService } from '../community/achievements.service';
import { ConfigService } from '@nestjs/config';
import {
  isPastRsvpCutoff,
  isPastUpcomingWindow,
  upcomingCutoffInstant,
} from '../../common/utils/rsvp-cutoff.util';
import { instantToWallClock, wallClockToInstant } from '../../common/utils/timezone.util';
import { CommunityTimeService } from '../../common/tenant/community-time.service';
import { toPublicUser } from '../../common/utils/public-user.util';
import { emailPalette, type EmailPalette } from '../../common/utils/color.util';
import { emailFooterRows } from '../../common/utils/email-footer.util';
import { icsEscape, toIcsUtcString, foldIcsLine, icsSequence, EVENT_DURATION_MS, eventUid } from '../../common/utils/ics.util';
import { LocationVisibilityService } from '../../common/services/location-visibility.service';

/** An event with its location (and that location's photos) loaded. */
type EventWithLocation = Prisma.eventsGetPayload<{
  include: { location: { include: { photos: true } } };
}>;

/** The fully-loaded shape findOne returns. */
type EventDetailRow = Prisma.eventsGetPayload<{
  include: {
    city: true;
    location: { include: { photos: true } };
    createdByUser: true;
    rsvps: { include: { user: true; guestLinks: true } };
    reservationAssignee: true;
  };
}>;

/** The shape findAll returns, before the computed counts are attached. */
type EventListRow = Prisma.eventsGetPayload<{
  include: {
    city: true;
    location: { include: { photos: true } };
    createdByUser: true;
    reservationAssignee: true;
  };
}>;
import { AppConfigService } from '../app-config/app-config.service';
import { coerceRawRows } from '../../common/utils/prisma-raw.util';
import { isElevatedRole } from '../../common/utils/roles.util';
import { TenantResolutionService } from '../../common/tenant/tenant-resolution.service';

export interface EventFilters {
  cityId?: number;
  /**
   * Cities the caller wants, when that is a *set* rather than one id — the
   * signed-in member's own preferences, applied as the list's default (v2-24).
   *
   * Separate from `cityId` because they come from different places and the
   * explicit one wins: `cityId` is a filter the member just chose on the
   * screen, `cityIds` is the standing preference the screen opens with.
   */
  cityIds?: number[];
  upcoming?: boolean;
  fromDate?: string;
  status?: EventStatus;
  isAdminOrMod?: boolean;
  userId?: number;
  callerRole?: UserRole;
}

@Injectable()
export class EventsService {
  private readonly logger = new Logger(EventsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
    private readonly calendarService: CalendarService,
    private readonly pointsService: PointsService,
    private readonly achievementsService: AchievementsService,
    private readonly config: ConfigService,
    private readonly locationVisibility: LocationVisibilityService,
    private readonly appConfig: AppConfigService,
    private readonly tenantResolution: TenantResolutionService,
    private readonly facebookHeadcount: FacebookHeadcountService,
    private readonly auditService: AuditService,
    private readonly cities: CitiesService,
    private readonly cityPreferences: CityPreferencesService,
    private readonly communityTime: CommunityTimeService,
  ) {}

  // Per-instance branding for transactional emails / calendar files. Reads the
  // same configurable rows the UI uses (Phase 32) so a fork's emails carry its
  // own name/tagline/event term instead of hardcoded "DinnerBears". The event
  // term (`term_dinner_*`) is title-case in config (DinnerBears pins "Dinner");
  // lowercase variants are provided for mid-sentence use.
  private async getEmailBrand(): Promise<{
    brandName: string;
    tagline: string;
    eventSingular: string;
    eventPlural: string;
    eventSingularLower: string;
    eventPluralLower: string;
    logoUrl: string;
    footerImageUrl: string;
    colors: EmailPalette;
  }> {
    const [brandName, tagline, eventSingular, eventPlural, logoUrl, footerImageUrl, primary, background] =
      await Promise.all([
        this.appConfig.getSiteSetting('brand_name'),
        this.appConfig.getSiteSetting('brand_tagline'),
        this.appConfig.getSiteSetting('term_dinner_singular'),
        this.appConfig.getSiteSetting('term_dinner_plural'),
        // This community's uploaded logo, else the platform mark (v2-10). The
        // fallback used to be DinnerBears' /assets/logo.png, so every community
        // that had not uploaded one mailed out another community's artwork.
        this.appConfig.absoluteLogoUrl(),
        // Empty unless this community uploaded one (v2-55); no platform default.
        this.appConfig.absoluteEmailFooterUrl(),
        this.appConfig.getSiteSetting('theme_color_primary'),
        this.appConfig.getSiteSetting('theme_color_background'),
      ]);
    // Every colour in these templates used to be a DinnerBears literal, so a
    // community that had set its own palette still mailed out amber and brown
    // (v2-10). Email cannot use CSS custom properties -- each value has to be
    // in the markup at send time -- so the shades are derived here from the
    // community's own primary, using the same lightness targets
    // BrandConfigService.applyChrome uses for the app's chrome. An amber
    // primary therefore reproduces very nearly the palette these templates
    // were hand-written in.
    const colors = emailPalette(primary, background);
    return {
      brandName,
      tagline,
      eventSingular,
      eventPlural,
      eventSingularLower: eventSingular.toLowerCase(),
      eventPluralLower: eventPlural.toLowerCase(),
      logoUrl,
      footerImageUrl,
      colors,
    };
  }

  async findAll(filters: EventFilters): Promise<(EventRow & { goingCount: number; totalAttending: number; attendeeSnippet: { fullName: string; profilePhotoPath: string | null }[]; myRsvpStatus: string | null })[]> {
    const where: Prisma.eventsWhereInput = {};
    if (filters.cityId) {
      where.cityId = filters.cityId;
    } else if (filters.cityIds?.length) {
      // An event with no city is always included. With the feature on every
      // event has one, so this only bites in the window between a community
      // turning cities on and filing everything -- and in that window hiding
      // events from members is worse than showing one they did not ask for.
      where.OR = [{ cityId: { in: filters.cityIds } }, { cityId: null }];
    }
    if (filters.status) {
      where.status = filters.status;
    } else if (!filters.isAdminOrMod) {
      where.status = { not: EventStatus.DRAFT };
    }

    // One comparison against a stored instant, indexable against
    // `idx_city_starts_at` (v2-98/v2-99). This was a date-string comparison
    // against a DATE column, with "today" computed through a hardcoded
    // America/New_York -- so a community anywhere else got Eastern's idea of
    // which day it was.
    const zone = await this.communityTime.zoneFor({ cityId: filters.cityId ?? null });
    let orderBy: Prisma.eventsOrderByWithRelationInput[];
    if (filters.fromDate) {
      // A 'YYYY-MM-DD' bound means "from the start of that day where the
      // community is", not from midnight UTC.
      where.startsAt = { gte: wallClockToInstant(filters.fromDate, '00:00:00', zone) };
      orderBy = [{ startsAt: 'asc' }];
    } else {
      // Upcoming holds an event until two hours past its start, so a dinner in
      // progress is still live rather than history (v2-99). The two branches
      // are deliberately exact complements -- `gt` here and `lte` there around
      // the same instant -- because an event must belong to exactly one list
      // and never fall out of both.
      const bound = upcomingCutoffInstant();
      if (filters.upcoming === true) {
        where.startsAt = { gt: bound };
        orderBy = [{ startsAt: 'asc' }];
      } else if (filters.upcoming === false) {
        where.startsAt = { lte: bound };
        orderBy = [{ startsAt: 'desc' }];
      } else {
        orderBy = [{ startsAt: 'desc' }];
      }
    }

    const events = await this.prisma.events.findMany({
      where,
      orderBy,
      include: {
        city: true,
        // Photos ordered explicitly: every caller treats photos[0] as "the
        // cover photo", and an unordered join makes the same location show a
        // different card image on different pages.
        location: { include: { photos: { orderBy: { id: 'asc' } } } },
        createdByUser: true,
        reservationAssignee: true,
      },
    });
    if (events.length === 0) {
      return events as (EventListRow & { goingCount: number; totalAttending: number; attendeeSnippet: { fullName: string; profilePhotoPath: string | null }[]; myRsvpStatus: string | null })[];
    }

    const ids = events.map((e) => e.id);

    // One query: all going+maybe RSVPs with user names for counts and avatar snippet
    // status ascending puts 'going' before 'maybe' -- the enum's declaration
    // order, which is what the attendee snippet relies on.
    const rsvpRowsRaw = await this.prisma.event_rsvps.findMany({
      where: { eventId: { in: ids }, status: { in: [RsvpStatus.GOING, RsvpStatus.MAYBE] } },
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
      select: {
        eventId: true,
        status: true,
        additionalGuests: true,
        user: { select: { fullName: true, profilePhotoPath: true } },
      },
    });
    const rsvpRows = rsvpRowsRaw.map((r) => ({
      eventId: r.eventId,
      status: r.status,
      additionalGuests: r.additionalGuests,
      fullName: r.user?.fullName ?? '',
      profilePhotoPath: r.user?.profilePhotoPath ?? null,
    }));

    // `goingCount` comes from the shared headcount, not from the loop below:
    // the Muse contract defines it as members Going plus their website guests
    // and Facebook +1s, plus Facebook-only attendees and their +1s. Computing
    // it here as well would be the same number implemented twice, which is how
    // `v2-43` ended up reporting "2 community members" in one community and one
    // name in another.
    const goingCountMap = await this.facebookHeadcount.goingCountsFor(ids);
    const totalMap = new Map<number, number>();
    const snippetMap = new Map<number, { fullName: string; profilePhotoPath: string | null }[]>();

    for (const row of rsvpRows) {
      const eid = Number(row.eventId);
      const guests = Number(row.additionalGuests) || 0;
      const seats = row.status === RsvpStatus.GOING ? 1 + guests : 1;

      // Deliberately does not touch goingCountMap -- see above. `totalMap`
      // (going + maybe) and the avatar snippet have nothing to do with
      // Facebook and stay here.
      totalMap.set(eid, (totalMap.get(eid) ?? 0) + seats);

      const snippet = snippetMap.get(eid) ?? [];
      if (snippet.length < 3) {
        snippet.push({ fullName: row.fullName, profilePhotoPath: row.profilePhotoPath });
        snippetMap.set(eid, snippet);
      }
    }

    // Current user's RSVP status per event
    let myRsvpMap = new Map<number, string>();
    if (filters.userId) {
      const myRows = await this.prisma.event_rsvps.findMany({
        where: { eventId: { in: ids }, userId: filters.userId },
        select: { eventId: true, status: true },
      });
      myRsvpMap = new Map(myRows.map((r) => [Number(r.eventId), r.status]));
    }

    const isValidatedMember =
      filters.callerRole != null &&
      filters.callerRole !== UserRole.NON_VALIDATED;
    const isPrivileged = isElevatedRole(filters.callerRole);

    return events.map((e) => {
      (e as any).createdByUser = toPublicUser(e.createdByUser);
      delete (e as any).reservationConfirmToken;
      if (!isValidatedMember) {
        (e as any).reservationAssignee = null;
        (e as any).reservationAssigneeId = null;
        (e as any).reservationContactName = null;
        (e as any).reservationContactEmail = null;
        (e as any).reservationConfirmedBy = null;
        (e as any).reservationConfirmedNote = null;
      } else {
        (e as any).reservationAssignee = toPublicUser(e.reservationAssignee);
        if (!isPrivileged) (e as any).reservationContactEmail = null;
      }

      const hasGoingRsvp = myRsvpMap.get(e.id) === RsvpStatus.GOING;
      if (e.location && !this.locationVisibility.canViewAddressSync(e.location, isPrivileged, hasGoingRsvp)) {
        e.locationAddress = null as unknown as string;
        e.locationLat = null;
        e.locationLng = null;
        (e.location as any).address = null;
        (e.location as any).lat = null;
        (e.location as any).lng = null;
        // Withhold photos too — a private venue's picture can reveal it.
        (e.location as any).photos = [];
      }

      return Object.assign(e, {
        goingCount: goingCountMap.get(e.id) ?? 0,
        totalAttending: totalMap.get(e.id) ?? 0,
        attendeeSnippet: isValidatedMember ? (snippetMap.get(e.id) ?? []) : [],
        myRsvpStatus: myRsvpMap.get(e.id) ?? null,
      });
    });
  }

  async findOne(id: number, callerRole?: UserRole, callerId?: number): Promise<EventDetailRow & { publicRsvps: Pick<EventGuestLink, 'id' | 'recipientName' | 'cancelledAt'>[] }> {
    const event = await this.prisma.events.findFirst({
      where: { id },
      include: {
        city: true,
        // Keep photos[0] ("the cover photo") consistent with findAll's ordering.
        location: { include: { photos: { orderBy: { id: 'asc' } } } },
        createdByUser: true,
        rsvps: { include: { user: true, guestLinks: true } },
        reservationAssignee: true,
      },
    });
    if (!event) throw new NotFoundException(`Event ${id} not found`);

    const isValidatedMember = callerRole != null && callerRole !== UserRole.NON_VALIDATED;
    const isPrivileged = isElevatedRole(callerRole);

    const hasGoingRsvp =
      callerId != null &&
      (event.rsvps?.some((r) => r.userId === callerId && r.status === RsvpStatus.GOING) ?? false);
    if (event.location && !this.locationVisibility.canViewAddressSync(event.location, isPrivileged, hasGoingRsvp)) {
      event.locationAddress = null as unknown as string;
      event.locationLat = null;
      event.locationLng = null;
      (event.location as any).address = null;
      (event.location as any).lat = null;
      (event.location as any).lng = null;
      // A private venue's photos can reveal the address too (Street View, a
      // house shot) — withhold them until the viewer earns visibility. Emptied
      // server-side so the image URLs never reach the client.
      (event.location as any).photos = [];
    }

    // Unauthenticated/non-validated callers don't get to know member identities
    // at all; validated members can see who's going (name/photo) but never the
    // other attendee's raw account (password hash, calendar token, etc.).
    if (event.rsvps) {
      for (const rsvp of event.rsvps) {
        (rsvp as any).user = isValidatedMember ? toPublicUser(rsvp.user) : null;
      }
    }

    // Never expose the raw createdByUser/reservationAssignee entities (password
    // hash, calendar token, email, etc.) — reduce to safe display fields.
    (event as any).createdByUser = toPublicUser(event.createdByUser);
    (event as any).reservationAssignee = toPublicUser(event.reservationAssignee);

    // The confirm token is only used in the email confirm-link flow and should
    // never appear in a general read.
    delete (event as any).reservationConfirmToken;

    // The whole Reservation Coordinator panel is a members-only feature —
    // unauthenticated and non-validated (guest) callers get none of it, not
    // just the contact email.
    if (!isValidatedMember) {
      (event as any).reservationAssignee = null;
      (event as any).reservationAssigneeId = null;
      (event as any).reservationContactName = null;
      (event as any).reservationContactEmail = null;
      (event as any).reservationConfirmedBy = null;
      (event as any).reservationConfirmedNote = null;
    } else if (!isPrivileged) {
      // Validated members can see who's coordinating, but the contact email
      // is only for admins/moderators managing the reservation.
      (event as any).reservationContactEmail = null;
    }

    const publicRsvps = await this.prisma.event_guest_links.findMany({
      where: { eventId: id, source: 'public', cancelledAt: null },
      select: { id: true, recipientName: true, cancelledAt: true },
      orderBy: { createdAt: 'asc' },
    });

    // The Facebook mirror (v2-29): people Going on Facebook who are not linked
    // to a member, and the merged headcount that includes them. Served to every
    // caller who can see the event, because the event page shows them beside
    // the member RSVPs -- a seat count that excluded them would disagree with
    // what Muse writes into the Facebook description.
    //
    // A linked member's Facebook +1s need nothing here: they are columns on
    // their own RSVP row, which this query already returns whole.
    const counted = await this.facebookHeadcount.forEvent(id);

    return Object.assign(event, {
      publicRsvps,
      facebookAttendees: counted.facebookOnly,
      totalGoing: counted.totalGoing,
    });
  }

  async create(dto: CreateEventDto, userId: number): Promise<EventRow> {
    const location = await this.prisma.locations.findFirst({
      where: { id: dto.locationId },
      include: {
        city: true,
      },
    });
    if (!location) throw new NotFoundException(`Restaurant ${dto.locationId} not found`);

    // The database stopped requiring a city in v2-24 (every `city_id` is
    // nullable, so the toggle can turn cities off at all), so the requirement
    // lives here -- this is the only layer that can see the community's flag.
    // With cities off this resolves to null whatever the client sent.
    const cityId = await this.cities.resolveRequiredCityId(dto.cityId);

    const data: Prisma.eventsUncheckedCreateInput = ({
      cityId,
      locationId: location.id,
      locationName: location.name,
      locationAddress: location.address,
      locationLat: location.lat,
      locationLng: location.lng,
      title: dto.title,
      description: dto.description ?? null,
      additionalInfo: dto.additionalInfo ?? null,
      // The DTO still carries 'YYYY-MM-DD' and 'HH:MM' -- the admin form sends
      // what was typed and converts nothing, which is exactly right once the
      // zone is the community's rather than the browser's (v2-98). The
      // conversion to an instant happens here, on the way in, through the city
      // the event is being filed under.
      startsAt: await this.communityTime.toInstant(dto.eventDate, dto.eventTime, { cityId }),
      status: dto.status ?? EventStatus.DRAFT,
      isSecret: dto.isSecret ?? false,
      createdById: userId,
    });

    if (data.status === EventStatus.PUBLISHED) {
      data.publishedAt = new Date();
    }

    const saved = await this.prisma.events.create({ data });

    // Created already Published: do what publishing a draft in update() does --
    // refresh the calendar feeds and send the auto-invites. Without this, an
    // event created straight as Published reached nobody's inbox or calendar
    // (v1 PR #42). A draft sends nothing.
    if (saved.status === EventStatus.PUBLISHED) {
      void this.calendarService.invalidateAll();
      const full = await this.findOne(saved.id, UserRole.ADMIN);
      void this.sendPublishInvites(full);
    }

    return saved;
  }

  async update(id: number, dto: UpdateEventDto, callerRole?: UserRole): Promise<EventRow & { secretDinnerResync?: SecretDinnerResync }> {
    const event = await this.findOne(id, callerRole);

    const isRestoring = event.status === EventStatus.CANCELLED && dto.status === EventStatus.DRAFT;
    if (event.status === EventStatus.CANCELLED && !isRestoring) {
      throw new BadRequestException('Cannot edit a cancelled event');
    }

    const wasPublished = event.status === EventStatus.PUBLISHED;
    const wasSecret = event.isSecret;

    // Track meaningful changes for update-notification email.
    //
    // The stored value is an instant now, so it is rendered back into the
    // community's wall-clock before being compared with what the DTO sent --
    // the admin form still speaks 'YYYY-MM-DD' and 'HH:MM' (v2-98).
    const before = await this.eventDisplay(event);
    const changedDate = dto.eventDate !== undefined && dto.eventDate !== before.date;
    const changedTime =
      dto.eventTime !== undefined && dto.eventTime !== before.time.substring(0, 5);
    const changedLocation = dto.locationId !== undefined && dto.locationId !== event.locationId;

    const cityBefore = event.cityId;
    if (dto.cityId !== undefined) {
      event.cityId = await this.cities.resolveRequiredCityId(dto.cityId);
    }
    const changedCity = event.cityId !== cityBefore;

    if (dto.locationId && dto.locationId !== event.locationId) {
      const location = await this.prisma.locations.findUnique({
        where: { id: dto.locationId },
      });
      if (!location) throw new NotFoundException(`Restaurant ${dto.locationId} not found`);
      // No relation object to set: the patch below carries locationId, and
      // Prisma writes the column directly rather than inferring it from a
      // loaded relation the way TypeORM's save() did.
      event.locationId = location.id;
      event.locationName = location.name;
      event.locationAddress = location.address;
      event.locationLat = location.lat;
      event.locationLng = location.lng;
    } else if (event.locationId && !isPastUpcomingWindow(event.startsAt)) {
      // Same location: still re-copy its current name/address, so a location
      // fixed after the event was created is picked up by saving the event.
      // Past events keep the details they had at the time. Not a location
      // change, so it sends no "details changed" email.
      //
      // "Past" is the Upcoming window, not a calendar day (v2-97) -- the same
      // boundary the events list uses, so an event that has dropped off
      // Upcoming is the one that stops being re-copied. The day comparison this
      // replaces needed the community's zone to evaluate and sat anywhere from
      // 0 to 24 hours away from the event depending on its start time.
      const location = await this.prisma.locations.findFirst({ where: { id: event.locationId } });
      if (location) {
        event.locationName = location.name;
        event.locationAddress = location.address;
        event.locationLat = location.lat;
        event.locationLng = location.lng;
      }
    }

    if (dto.title !== undefined) event.title = dto.title;
    if ('description' in dto) event.description = dto.description ?? null;
    if ('additionalInfo' in dto) event.additionalInfo = dto.additionalInfo ?? null;
    if ('facebookShareText' in dto) event.facebookShareText = dto.facebookShareText ?? null;
    if (dto.isSecret !== undefined) event.isSecret = dto.isSecret;
    // Recomputed when the date, the time *or the city* moves. The city matters
    // because a city may carry its own zone: moving an event to another city
    // keeps the wall-clock the restaurant expects and therefore changes the
    // instant. Omitted halves fall back to what the event already said.
    if (dto.eventDate !== undefined || dto.eventTime !== undefined || changedCity) {
      event.startsAt = await this.communityTime.toInstant(
        dto.eventDate ?? before.date,
        dto.eventTime ?? before.time,
        { cityId: event.cityId },
      );
    }

    if (dto.status !== undefined && dto.status !== event.status) {
      if (dto.status === EventStatus.PUBLISHED && !wasPublished) {
        event.publishedAt = new Date();
        void this.calendarService.invalidateAll();
      }
      if (dto.status === EventStatus.CANCELLED) {
        event.cancelledAt = new Date();
        event.cancelledReason = dto.cancelledReason ?? null;
      }
      event.status = dto.status;
    }

    // The in-memory row was mutated above exactly as before; only the write
    // changes. Naming the columns keeps the loaded relations out of the patch.
    await this.prisma.events.update({
      where: { id: event.id },
      data: {
        cityId: event.cityId,
        locationId: event.locationId,
        locationName: event.locationName,
        locationAddress: event.locationAddress,
        locationLat: event.locationLat,
        locationLng: event.locationLng,
        title: event.title,
        description: event.description,
        additionalInfo: event.additionalInfo,
        facebookShareText: event.facebookShareText,
        isSecret: event.isSecret,
        startsAt: event.startsAt,
        status: event.status,
        publishedAt: event.publishedAt,
        cancelledAt: event.cancelledAt,
        cancelledReason: event.cancelledReason,
      },
    });

    // Reload with fresh relations so the response reflects any location/city change
    const saved = await this.findOne(event.id, callerRole);

    if (saved.status === EventStatus.CANCELLED && wasPublished) {
      void this.sendCancellationEmails(saved);
      void this.calendarService.invalidateAll();
    } else if (wasPublished && saved.status === EventStatus.PUBLISHED && (changedDate || changedTime || changedLocation)) {
      void this.sendUpdateEmails(saved);
      void this.calendarService.invalidateAll();
    } else if (!wasPublished && saved.status === EventStatus.PUBLISHED) {
      void this.sendPublishInvites(saved);
    }

    let secretDinnerResync: SecretDinnerResync | undefined;
    if (dto.isSecret !== undefined && dto.isSecret !== wasSecret) {
      secretDinnerResync = await this.pointsService.resyncSecretDinnerForEvent(event.id, dto.isSecret);
    }

    return { ...saved, secretDinnerResync };
  }

  private async sendCancellationEmails(event: EventWithLocation): Promise<void> {
    const { brandName, tagline, eventSingularLower, logoUrl, footerImageUrl, colors } = await this.getEmailBrand();
    const { dateDisplay, timeDisplay } = await this.eventDisplay(event);

    const reasonBlock = event.cancelledReason
      ? `<p style="margin:16px 0 0;padding:12px 16px;background:${colors.surfaceAlt};border-left:3px solid #e65100;border-radius:4px;font-size:0.9rem;color:#444">${event.cancelledReason}</p>`
      : '';

    const buildHtml = (recipientName: string) => `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:${colors.pageBg};font-family:'Helvetica Neue',Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td align="center" style="padding:24px 16px">
<table role="presentation" width="100%" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(61,28,5,0.12)">
  <tr><td style="background:${colors.band};padding:20px;text-align:center">
    <img src="${logoUrl}" alt="${brandName}" height="100" style="display:inline-block;height:100px" />
  </td></tr>
  <tr><td style="padding:32px 36px 24px">
    <p style="margin:0 0 8px;font-size:0.95rem;color:#666">Hi ${recipientName},</p>
    <h1 style="margin:0 0 20px;font-size:1.4rem;font-weight:700;color:#c62828;line-height:1.2">This event has been cancelled</h1>
    <table role="presentation" width="100%" style="background:${colors.surfaceAlt};border:1px solid ${colors.rule};border-radius:8px;margin-bottom:20px">
      <tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">🍽️</span><strong>${event.title}</strong>
      </td></tr>
      <tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">📅</span>${dateDisplay} at ${timeDisplay}
      </td></tr>
      <tr><td style="padding:10px 16px;font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">🍽️</span>${event.locationName}
      </td></tr>
    </table>
    ${reasonBlock}
    <p style="margin:20px 0 0;font-size:0.88rem;color:#888">We hope to see you at the next ${brandName} ${eventSingularLower}!</p>
  </td></tr>
${emailFooterRows({ brandName, tagline, footerImageUrl, colors })}</table>
</td></tr>
</table>
</body>
</html>`;

    // Everyone holding a calendar entry an invite created (v2-50). Until this,
    // there was no METHOD:CANCEL anywhere in the codebase, so a cancelled
    // dinner stayed in every one of these calendars for good -- the notice
    // below was the only thing that ever went out.
    const invited = new Map(
      (await this.calendarInviteRecipients(event.id)).map((r) => [r.email.toLowerCase(), r]),
    );
    const mailed = new Set<string>();

    // Guaranteed higher than anything already sent -- see the note in
    // sendUpdateEmails. A cancellation a client ignores is worse than most
    // ignored messages: the entry stays, for a dinner that is not happening.
    const at = new Date();
    // Reduced rather than spread into Math.max: the spread is one argument per
    // invited member, and a large community is exactly where that stops being
    // a theoretical limit.
    const sequence = [...invited.values()].reduce(
      (highest, r) => Math.max(highest, r.lastSequence + 1),
      icsSequence(at),
    );

    /**
     * The withdrawal for one recipient, or `undefined` when they hold no entry.
     *
     * No visibility argument, unlike the update's: a cancellation carries no
     * LOCATION, so there is no address for it to leak.
     */
    const cancelFor = async (email: string, name: string) => {
      if (!invited.has(email.toLowerCase())) return undefined;
      const ics = await this.calendarService.buildCancelAttachment(
        event,
        { name, email },
        at,
        sequence,
      );
      return [
        { content: ics, name: 'dinner-cancelled.ics', contentType: 'text/calendar; method=CANCEL' },
      ];
    };

    // Members who RSVPd
    const rsvps = await this.prisma.event_rsvps.findMany({
      where: { eventId: event.id },
      include: {
        user: true,
      },
    });
    for (const rsvp of rsvps) {
      if (!rsvp.user?.email) continue;
      await this.emailService.queue({
        category: EmailCategory.EVENT_CANCELLED,
        toEmail: rsvp.user.email,
        toName: rsvp.user.fullName,
        subject: `Cancelled: ${event.title}`,
        htmlBody: buildHtml(rsvp.user.fullName),
        attachments: await cancelFor(rsvp.user.email, rsvp.user.fullName),
      });
      mailed.add(rsvp.user.email.toLowerCase());
    }

    // Guest link holders (member-invited + public RSVPs) with an email who haven't already cancelled
    const guestLinks = await this.prisma.event_guest_links.findMany({
      where: { eventId: event.id, cancelledAt: null },
    });
    for (const link of guestLinks) {
      if (!link.recipientEmail) continue;
      const name = link.recipientName ?? link.recipientEmail;
      await this.emailService.queue({
        category: EmailCategory.EVENT_CANCELLED,
        toEmail: link.recipientEmail,
        toName: name,
        subject: `Cancelled: ${event.title}`,
        htmlBody: buildHtml(name),
        attachments: await cancelFor(link.recipientEmail, name),
      });
      mailed.add(link.recipientEmail.toLowerCase());
    }

    // Auto-invited members who never answered -- the group no cancellation
    // notice has ever reached, still holding an entry for a dinner that is not
    // happening.
    for (const record of invited.values()) {
      if (mailed.has(record.email.toLowerCase())) continue;
      const name = record.user?.fullName ?? record.email;
      await this.emailService.queue({
        category: EmailCategory.EVENT_CANCELLED,
        toEmail: record.email,
        toName: name,
        subject: `Cancelled: ${event.title}`,
        htmlBody: buildHtml(name),
        attachments: await cancelFor(record.email, name),
      });
    }

    await this.bumpInviteSequence(event.id, sequence);
  }

  private async sendUpdateEmails(event: EventWithLocation): Promise<void> {
    const appUrl = await this.tenantResolution.baseUrlFor();
    const { brandName, tagline, logoUrl, footerImageUrl, colors } = await this.getEmailBrand();
    const { dateDisplay, timeDisplay } = await this.eventDisplay(event);
    const eventUrl = `${appUrl}/events/${event.id}`;

    const buildHtml = (recipientName: string, showAddress: boolean) => `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:${colors.pageBg};font-family:'Helvetica Neue',Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td align="center" style="padding:24px 16px">
<table role="presentation" width="100%" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(61,28,5,0.12)">
  <tr><td style="background:${colors.band};padding:20px;text-align:center">
    <img src="${logoUrl}" alt="${brandName}" height="100" style="display:inline-block;height:100px" />
  </td></tr>
  <tr><td style="padding:32px 36px 24px">
    <p style="margin:0 0 8px;font-size:0.95rem;color:#666">Hi ${recipientName},</p>
    <h1 style="margin:0 0 20px;font-size:1.4rem;font-weight:700;color:${colors.ink};line-height:1.2">Event details have been updated</h1>
    <table role="presentation" width="100%" style="background:${colors.surfaceAlt};border:1px solid ${colors.rule};border-radius:8px;margin-bottom:24px">
      <tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">🍽️</span><strong>${event.title}</strong>
      </td></tr>
      <tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">📅</span>${dateDisplay} at ${timeDisplay}
      </td></tr>
      <tr><td style="padding:10px 16px;font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">📍</span>${event.locationName}${showAddress && event.locationAddress ? ` — ${event.locationAddress}` : ''}
      </td></tr>
    </table>
    <p style="text-align:center;margin:0 0 24px">
      <a href="${eventUrl}" style="background:${colors.primary};color:${colors.onPrimary};padding:14px 28px;border-radius:8px;text-decoration:none;font-weight:600;font-size:0.95rem;display:inline-block">View Updated Event</a>
    </p>
    <p style="margin:0;font-size:0.85rem;color:#888">If you can no longer attend, you can update your RSVP on the event page.</p>
  </td></tr>
${emailFooterRows({ brandName, tagline, footerImageUrl, colors })}</table>
</td></tr>
</table>
</body>
</html>`;

    // Everyone holding a calendar entry an invite created (v2-50), keyed by
    // address -- the ATTENDEE identity a client matches a later REQUEST
    // against. Before this, the mail below went out with no `.ics` at all, so
    // a member's calendar kept the old date however many notices they read.
    const invited = new Map(
      (await this.calendarInviteRecipients(event.id)).map((r) => [r.email.toLowerCase(), r]),
    );
    // Addresses the loops below have mailed, so the sweep over invite
    // recipients does not send a second copy to someone who also holds an RSVP.
    const mailed = new Set<string>();

    // One instant for every attachment in this run, so they all carry the same
    // SEQUENCE and one statement can record it.
    //
    // **Not simply `icsSequence(at)`.** That has one-second resolution, so a
    // dinner published and then moved inside the same second re-sends the same
    // SEQUENCE and every client ignores the correction -- the member keeps the
    // old date and we have told ourselves we fixed it. The requirement is
    // "higher than the last one these addresses received", which the record
    // knows; the clock is only a convenient way of usually satisfying it.
    const at = new Date();
    // Reduced rather than spread into Math.max: the spread is one argument per
    // invited member, and a large community is exactly where that stops being
    // a theoretical limit.
    const sequence = [...invited.values()].reduce(
      (highest, r) => Math.max(highest, r.lastSequence + 1),
      icsSequence(at),
    );

    /**
     * The corrected invite for one recipient, or `undefined` when they hold no
     * entry to correct -- an RSVP holder who was never sent a REQUEST, or a
     * guest-link holder, who never receives one at all.
     *
     * **`showAddress` is the caller's, not this event's.** The publish sweep
     * can use a blanket `!isPrivate` because every recipient there is a
     * non-responder; here the recipients include Going members, who have
     * earned the address. Passing the event's own value would put a private
     * venue's address into the calendar entry of somebody the email body hides
     * it from -- and a calendar entry outlives the email.
     */
    const inviteFor = async (email: string, name: string, showAddress: boolean) => {
      if (!invited.has(email.toLowerCase())) return undefined;
      const ics = await this.calendarService.buildInviteAttachment(
        event,
        { name, email },
        appUrl,
        showAddress ? event.locationAddress : null,
        at,
        sequence,
      );
      return [
        { content: ics, name: 'dinner-invite.ics', contentType: 'text/calendar; method=REQUEST' },
      ];
    };

    const rsvps = await this.prisma.event_rsvps.findMany({
      where: { eventId: event.id },
      include: {
        user: true,
      },
    });
    for (const rsvp of rsvps) {
      if (!rsvp.user?.email) continue;
      const showAddress = this.locationVisibility.canViewAddressSync(
        event.location ?? { id: -1, isPrivate: false },
        this.locationVisibility.isAdminOrMod(rsvp.user),
        rsvp.status === RsvpStatus.GOING,
      );
      await this.emailService.queue({
        category: EmailCategory.EVENT_CHANGED,
        toEmail: rsvp.user.email,
        toName: rsvp.user.fullName,
        subject: `Updated: ${event.title}`,
        htmlBody: buildHtml(rsvp.user.fullName, showAddress),
        attachments: await inviteFor(rsvp.user.email, rsvp.user.fullName, showAddress),
      });
      mailed.add(rsvp.user.email.toLowerCase());
    }

    const guestLinks = await this.prisma.event_guest_links.findMany({
      where: { eventId: event.id, cancelledAt: null },
      include: {
        memberRsvp: true,
      },
    });
    for (const link of guestLinks) {
      if (!link.recipientEmail) continue;
      const name = link.recipientName ?? link.recipientEmail;
      // A public/self-service guest RSVP is itself a confirmed "Going" —
      // a member-invited guest link inherits the inviting member's status.
      const showAddress =
        link.source === 'public' ||
        this.locationVisibility.canViewAddressSync(
          event.location ?? { id: -1, isPrivate: false },
          false,
          link.memberRsvp?.status === RsvpStatus.GOING,
        );
      await this.emailService.queue({
        category: EmailCategory.EVENT_CHANGED,
        toEmail: link.recipientEmail,
        toName: name,
        subject: `Updated: ${event.title}`,
        htmlBody: buildHtml(name, showAddress),
        // Returns undefined today: nothing sends a guest link a REQUEST, so
        // there is no entry of theirs to move. Routed through the same helper
        // so that stops being true the moment a record exists for them.
        attachments: await inviteFor(link.recipientEmail, name, showAddress),
      });
      mailed.add(link.recipientEmail.toLowerCase());
    }

    // **The group this method never reached.** Members the publish sweep
    // invited who have not answered have no RSVP row and no guest link, so
    // every notice above skipped them -- while holding, by definition, a
    // calendar entry on the old date. They are the reported defect's worst
    // case: told nothing, and shown something wrong.
    for (const record of invited.values()) {
      if (mailed.has(record.email.toLowerCase())) continue;
      const name = record.user?.fullName ?? record.email;
      // No RSVP, so no earned visibility. An admin or moderator still sees the
      // address by role, which is why the user row is loaded with the record.
      const showAddress = this.locationVisibility.canViewAddressSync(
        event.location ?? { id: -1, isPrivate: false },
        record.user ? this.locationVisibility.isAdminOrMod(record.user) : false,
        false,
      );
      await this.emailService.queue({
        category: EmailCategory.EVENT_CHANGED,
        toEmail: record.email,
        toName: name,
        subject: `Updated: ${event.title}`,
        htmlBody: buildHtml(name, showAddress),
        attachments: await inviteFor(record.email, name, showAddress),
      });
    }

    await this.bumpInviteSequence(event.id, sequence);
  }

  async remove(id: number): Promise<void> {
    const event = await this.findOne(id);
    if (event.status === EventStatus.PUBLISHED) {
      throw new BadRequestException('Cannot delete a published event — cancel it first');
    }
    await this.prisma.events.delete({ where: { id: event.id } });
  }

  /**
   * An admin putting somebody on the Going list from the attendance dialog
   * (v2-29, "admin Add to Going").
   *
   * Deliberately **not** `upsertRsvp` with an admin role, because it has to
   * skip two gates that exist to govern what a *member* may do to their own
   * RSVP: the 2.5-hour cutoff and the membership-fee requirement. An organiser
   * adding somebody who turned up, or who said yes in person, is not the case
   * either gate is about -- and the dialog is open precisely when the cutoff
   * has passed.
   *
   * What it does not skip: the event must be published and must not be in the
   * past. Those are not permissions, they are statements about whether the
   * dinner is a thing anybody can be Going to.
   *
   * `source` is `admin`, which is what keeps the Facebook sync from ever
   * removing this RSVP (rule 8) -- it may only delete its own.
   */
  async addToGoing(eventId: number, userId: number, actorId: number): Promise<EventRsvp> {
    const event = await this.prisma.events.findFirst({ where: { id: eventId } });
    if (!event) throw new NotFoundException(`Event ${eventId} not found`);
    if (event.status !== EventStatus.PUBLISHED) {
      throw new BadRequestException('Can only add someone to a published event');
    }
    // **No time limit, deliberately** (v2-97, Rob 2026-12-14: "I'm ok with
    // being to add people to old events"). This is an admin or moderator
    // recording who actually ate a dinner, which is knowable only afterwards
    // and sometimes long afterwards -- a guest who had no account on the night,
    // or somebody a Facebook RSVP never named because they came with a friend.
    //
    // It reads like a missing validation and is not one. `markAttendance` has
    // never had a limit either, and it is an `updateMany` filtered on
    // `status: GOING`: no Going row means that person cannot be marked attended
    // at all, so a gate here does not inconvenience the attendance pass, it
    // removes somebody from it. `addWalkin` creates the same row and has never
    // been gated, so a gate here only decided whether a late correction got
    // filed as a walk-in.
    //
    // There were day comparisons here and in `setRsvp` until v2-97. The only
    // boundaries now are the two windows measured from `starts_at` --
    // `RSVP_CUTOFF_MINUTES_BEFORE` and `UPCOMING_GRACE_MINUTES_AFTER` -- and
    // neither applies to this route.

    const member = await this.prisma.users.findFirst({
      where: { id: userId },
      select: { id: true, isServiceAccount: true },
    });
    if (member === null) throw new NotFoundException('No such member');
    if (member.isServiceAccount) {
      throw new BadRequestException('An integration account cannot be added to an event');
    }

    const existing = await this.prisma.event_rsvps.findFirst({
      where: { eventId, userId },
      select: { id: true, status: true },
    });

    if (existing !== null) {
      // Already here. Move them to Going and leave `source` alone -- rewriting
      // a member's own RSVP as `admin` would make the sync's removal rule treat
      // it as the organiser's rather than theirs.
      const updated = await this.prisma.event_rsvps.update({
        where: { id: existing.id },
        data: { status: RsvpStatus.GOING },
      });
      return updated;
    }

    const created = await this.prisma.event_rsvps.create({
      data: {
        eventId,
        userId,
        status: RsvpStatus.GOING,
        source: RsvpSource.ADMIN,
        additionalGuests: 0,
      },
    });

    await this.auditService.log({
      userId: actorId,
      action: 'rsvp.admin_add',
      entityType: 'event',
      entityId: eventId,
      metadata: { targetUserId: userId },
    });

    // The confirmation says an organiser did it, so somebody who never pressed
    // anything is not left wondering why they are on a list.
    void this.sendRsvpConfirmation(event as EventRow, userId, {
      note: 'An organizer added you to this event.',
    });

    return created;
  }

  async upsertRsvp(
    eventId: number,
    userId: number,
    status: RsvpStatus,
    additionalGuests: number,
    guestNames?: string[],
    bringingItem?: string,
    userRole?: UserRole,
  ): Promise<EventRsvp> {
    const event = await this.prisma.events.findFirst({ where: { id: eventId } });
    if (!event) throw new NotFoundException(`Event ${eventId} not found`);
    if (event.status !== EventStatus.PUBLISHED) {
      throw new BadRequestException('Can only RSVP to published events');
    }

    // A day comparison stood here until v2-97, and it was redundant as well as
    // the wrong shape: `isPastRsvpCutoff` below closes RSVPs 150 minutes before
    // the start, which is always earlier than the day rolling over, so an
    // ordinary member was never reaching this check first. What it did do was
    // refuse an elevated role -- the one caller meant to be able to act after
    // the fact. The cutoff is the only boundary now, and it already knows who
    // may cross it.

    const existing = await this.prisma.event_rsvps.findFirst({ where: { eventId, userId } });

    const isPastCutoff = isPastRsvpCutoff(event.startsAt);
    const isPrivileged = isElevatedRole(userRole);

    // Past the cutoff an ordinary member may not change their RSVP at all
    // (v2-80, Rob: "do not allow any changes except admin/moderator").
    //
    // This used to block only the moves that *raised* the headcount -- an
    // upgrade to Going and an increase in guests -- on the reasoning that a
    // member may always give a place back. It made the cutoff a one-way door.
    // Somebody who was Going could press Maybe inside the window and had no
    // way back, because nothing records that they were ever Going, so the
    // service cannot tell a mis-tap from a change of heart. Worse, the
    // frontend's Not Going calls `removeRsvp` below, which had no cutoff gate
    // of any kind: a confirmed attendee could delete themselves out of a
    // reservation minutes before the dinner.
    //
    // A single gate, both directions. The cutoff exists so an organiser can
    // hold a headcount to a restaurant, and that is as much about the number
    // falling as rising. After it passes, changes go through an organiser --
    // `addToGoing` and the attendance dialog exist for exactly that and
    // deliberately skip this check.
    if (isPastCutoff && !isPrivileged) {
      throw new ForbiddenException('RSVP is closed — the deadline has passed');
    }

    // Membership fee (Phase 35): once a member has attended at least one event
    // (their free first meeting), a Going RSVP requires an active, non-expired
    // membership. Maybe is never blocked — only a Going RSVP unlocks address/
    // location visibility, so gating Maybe wouldn't serve the fee's purpose.
    if (status === RsvpStatus.GOING && !isPrivileged) {
      const requireMembership = await this.appConfig.isFeatureEnabled('feature_require_membership');
      if (requireMembership) {
        const user = await this.prisma.users.findFirst({ where: { id: userId } });
        const hasActiveMembership = !!user?.hasMembership &&
          !!user.membershipExpiresAt &&
          user.membershipExpiresAt > new Date();
        if (!hasActiveMembership) {
          const hasAttendedBefore = (await this.prisma.event_rsvps.count({ where: { userId, attended: true } })) > 0;
          if (hasAttendedBefore) {
            throw new ForbiddenException(
              'An active membership is required to RSVP — your first meeting is free, but this one needs a membership. Contact an admin.',
            );
          }
        }
      }
    }

    let saved: EventRsvp;
    if (existing) {
      const patch: Prisma.event_rsvpsUncheckedUpdateInput = { status, additionalGuests };
      if (guestNames !== undefined) {
        patch.guestNames = guestNames.length > 0 ? guestNames : Prisma.DbNull;
      }
      if (bringingItem !== undefined) {
        patch.bringingItem = bringingItem.trim() || null;
      }
      saved = await this.prisma.event_rsvps.update({ where: { id: existing.id }, data: patch });
    } else {
      saved = await this.prisma.event_rsvps.create({
        data: ({
          eventId,
          userId,
          status,
          additionalGuests,
          guestNames: guestNames && guestNames.length > 0 ? guestNames : Prisma.DbNull,
          bringingItem: bringingItem?.trim() || null,
        }),
      });
    }

    this.calendarService.invalidateForUser(userId);

    // Send .ics confirmation when a member newly commits to Going
    const wasGoingBefore = existing?.status === RsvpStatus.GOING;
    if (status === RsvpStatus.GOING && !wasGoingBefore) {
      void this.sendRsvpConfirmation(event, userId);
    }

    return saved;
  }

  private async sendPublishInvites(event: EventWithLocation): Promise<void> {
    const appUrl = await this.tenantResolution.baseUrlFor();
    const { brandName, tagline, eventSingularLower, logoUrl, footerImageUrl, colors } = await this.getEmailBrand();
    // Every recipient here is, by construction, someone who hasn't RSVP'd yet
    // (see the rsvpedIds filter below) — so for a private location, none of
    // them have earned address visibility regardless of role.
    const addressVisible = !event.location?.isPrivate;
    const locationAddress = addressVisible ? event.locationAddress : null;

    // Auto-invite opt-in. A single on/off since v2-24, where it used to be
    // `none | city | all`; which cities a member wants is their
    // `user_city_preferences` set, and **no rows means every city**.
    //
    // So the targeting is "opted in, AND (has no preferences OR one of them
    // names this event's city)". The second arm is not an optimisation: a
    // member who named Dayton must not be mailed about Cincinnati, which is
    // exactly what the old flattened filter would have done.
    const members = await this.prisma.users.findMany({
      where: {
        // The original filtered `status IN ('active','non_validated')`, but
        // non_validated is a ROLE, not a status -- the status enum only has
        // active/suspended/deleted, so that arm never matched anything and the
        // effective filter was always status = 'active'. Preserved as-is: if
        // non-validated members are meant to receive auto-invites, that is a
        // deliberate change against users.role, not something to slip into a
        // refactor.
        status: UserStatus.ACTIVE,
        calendarAutoInvite: true,
        ...(event.cityId === null
          ? {}
          : {
              OR: [
                { userCityPreferences: { none: {} } },
                { userCityPreferences: { some: { cityId: event.cityId } } },
              ],
            }),
      },
    });

    if (members.length === 0) return;

    const existingRsvps = await this.prisma.event_rsvps.findMany({ where: { eventId: event.id }, select: { userId: true } });
    const rsvpedIds = new Set(existingRsvps.map((r) => r.userId));

    const { dateDisplayNoYear: dateDisplay, timeDisplay } = await this.eventDisplay(event);
    const eventUrl = `${appUrl}/events/${event.id}`;

    for (const member of members) {
      if (!member.email || rsvpedIds.has(member.id)) continue;
      if (['bounced', 'complained'].includes(member.emailStatus as string)) continue;

      const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:${colors.pageBg};font-family:'Helvetica Neue',Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td align="center" style="padding:24px 16px">
<table role="presentation" width="100%" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(61,28,5,0.12)">
  <tr><td style="background:${colors.band};padding:20px;text-align:center">
    <img src="${logoUrl}" alt="${brandName}" height="100" style="display:inline-block;height:100px" />
  </td></tr>
  <tr><td style="padding:32px 36px 24px">
    <p style="margin:0 0 8px;font-size:0.95rem;color:#666">Hi ${member.fullName},</p>
    <h1 style="margin:0 0 20px;font-size:1.4rem;font-weight:700;color:${colors.ink};line-height:1.2">You're invited to ${eventSingularLower}!</h1>
    <table role="presentation" width="100%" style="background:${colors.surfaceAlt};border:1px solid ${colors.rule};border-radius:8px;margin-bottom:24px">
      <tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">🍽️</span><strong>${event.locationName}</strong>
      </td></tr>
      <tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">📅</span>${dateDisplay} at ${timeDisplay} ET
      </td></tr>
      ${locationAddress ? `<tr><td style="padding:10px 16px;font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">📍</span>${locationAddress}
      </td></tr>` : ''}
    </table>
    <p style="margin:0 0 24px;font-size:0.9rem;color:#555">Open the attached calendar invite to Accept, Maybe, or Decline — your RSVP will update automatically. Or tap the button below to RSVP on the ${brandName} site.</p>
    <p style="text-align:center;margin:0 0 24px">
      <a href="${eventUrl}" style="background:${colors.primary};color:${colors.onPrimary};padding:14px 28px;border-radius:8px;text-decoration:none;font-weight:600;font-size:0.95rem;display:inline-block">View &amp; RSVP</a>
    </p>
  </td></tr>
${emailFooterRows({ brandName, tagline, footerImageUrl, colors })}</table>
</td></tr>
</table>
</body>
</html>`;

      // One instant for both, so the SEQUENCE recorded is the SEQUENCE sent
      // (v2-50). See buildInviteAttachment's `at` parameter.
      const at = new Date();
      const icsContent = await this.calendarService.buildInviteAttachment(
        event,
        { name: member.fullName, email: member.email },
        appUrl,
        locationAddress,
        at,
      );

      try {
        await this.emailService.sendNow({
          category: EmailCategory.EVENT_PUBLISHED,
          toEmail: member.email,
          toName: member.fullName,
          subject: `${brandName} ${eventSingularLower} at ${event.locationName} — ${dateDisplay}`,
          htmlBody: html,
          attachments: [{ content: icsContent, name: 'dinner-invite.ics', contentType: 'text/calendar; method=REQUEST' }],
        });
        // Recorded only on a send that did not throw, which is the whole point
        // of the record: it answers "does this address hold a calendar entry",
        // not "did we intend to send one". A `.catch` used to swallow the
        // failure here and the restructure is what makes the difference
        // observable.
        await this.recordCalendarInvite(event.id, member.email, member.id, icsSequence(at));
      } catch (err: unknown) {
        this.logger.warn(`Publish invite failed for ${member.email}: ${(err as Error)?.message}`);
      }
    }
  }

  /**
   * Remember that a `METHOD:REQUEST` reached this address for this event
   * (`v2-50`).
   *
   * Upserted rather than inserted: re-confirming an RSVP re-sends the same UID
   * to the same address, and what matters afterwards is the LATEST sequence,
   * since the next update has to exceed it. `sentAt` is left alone on the
   * update so it keeps meaning "when did this entry appear in their calendar".
   *
   * A failure here must not fail the send. The member has the invite either
   * way, and losing the row costs them a future update -- bad, but strictly
   * better than an exception unwinding a loop that still has members to mail.
   */
  private async recordCalendarInvite(
    eventId: number,
    email: string,
    userId: number | null,
    sequence: number,
  ): Promise<void> {
    try {
      await this.prisma.event_calendar_invites.upsert({
        // A compound unique carrying the tenant cannot be merged with an
        // injected filter, so it names the tenant explicitly -- the same
        // escape hatch app_config.upsert uses, and it throws rather than
        // guessing when there is no tenant in context.
        where: {
          tenantId_eventId_email: {
            tenantId: requireTenantId('record calendar invite'),
            eventId,
            email: email.toLowerCase(),
          },
        },
        update: { lastSequence: sequence, userId },
        create: { eventId, email: email.toLowerCase(), userId, lastSequence: sequence },
      });
    } catch (err: unknown) {
      this.logger.warn(
        `Could not record calendar invite for ${email} on event ${eventId}: ${(err as Error)?.message}`,
      );
    }
  }

  /**
   * Everyone holding a calendar entry this event's invites created (`v2-50`).
   *
   * The user row comes along because address visibility is decided per
   * recipient -- an admin or moderator sees a private venue's address where an
   * ordinary non-responder does not.
   */
  private async calendarInviteRecipients(eventId: number) {
    return this.prisma.event_calendar_invites.findMany({
      where: { eventId },
      include: { user: true },
    });
  }

  /**
   * Record the SEQUENCE every recipient of this event just received (`v2-50`).
   *
   * One statement for the whole event, because every recorded recipient gets an
   * attachment in the same sweep -- there is no subset to track. The stored
   * value is what the NEXT change has to exceed, and `icsSequence` is derived
   * from the clock, so the next one always will.
   *
   * Written after the sends rather than before, but the direction of error is
   * safe either way: a stored sequence higher than one a member actually
   * received still makes the following send higher than both.
   *
   * `updateMany`, not `update` -- there is no single row here, and a row may
   * have gone (a member deleted mid-sweep cascades theirs away), which
   * `update` answers with P2025 inside a `void`ed call and so an unhandled
   * rejection.
   */
  private async bumpInviteSequence(eventId: number, sequence: number): Promise<void> {
    try {
      await this.prisma.event_calendar_invites.updateMany({
        where: { eventId },
        data: { lastSequence: sequence },
      });
    } catch (err: unknown) {
      this.logger.warn(
        `Could not record invite sequence for event ${eventId}: ${(err as Error)?.message}`,
      );
    }
  }

  /**
   * The Facebook sync's entry point into the ordinary RSVP confirmation
   * (v2-29, rule 7).
   *
   * Public, and it loads the event itself, because the sync has an event id
   * rather than a row -- and because the alternative was a second template.
   * `v2-10` and `v2-43` both found what happens when one message exists twice:
   * the copies drift and only one gets fixed.
   *
   * The note is what tells the member why they are getting it. Somebody who
   * pressed Going on Facebook and has never used the website would otherwise
   * receive an unexplained confirmation for a dinner they do not remember
   * signing up to here.
   */
  async sendSyncedRsvpConfirmation(eventId: number, userId: number): Promise<void> {
    const event = await this.prisma.events.findFirst({ where: { id: eventId } });
    if (event === null) return;

    await this.sendRsvpConfirmation(event as EventRow, userId, {
      note: 'We added you because you marked yourself Going on Facebook.',
    });
  }

  private async sendRsvpConfirmation(
    event: EventRow,
    userId: number,
    options?: { note?: string },
  ): Promise<void> {
    const user = await this.prisma.users.findFirst({ where: { id: userId } });
    if (!user?.email) return;

    const appUrl = await this.tenantResolution.baseUrlFor();
    const { brandName, tagline, eventSingularLower, logoUrl, footerImageUrl, colors } = await this.getEmailBrand();
    const { dateDisplayNoYear: dateDisplay, timeDisplay } = await this.eventDisplay(event);
    const eventUrl = `${appUrl}/events/${event.id}`;

    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:${colors.pageBg};font-family:'Helvetica Neue',Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td align="center" style="padding:24px 16px">
<table role="presentation" width="100%" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(61,28,5,0.12)">
  <tr><td style="background:${colors.band};padding:20px;text-align:center">
    <img src="${logoUrl}" alt="${brandName}" height="100" style="display:inline-block;height:100px" />
  </td></tr>
  <tr><td style="padding:32px 36px 24px">
    <p style="margin:0 0 8px;font-size:0.95rem;color:#666">Hi ${user.fullName},</p>
    <h1 style="margin:0 0 20px;font-size:1.4rem;font-weight:700;color:${colors.ink};line-height:1.2">You're going! 🎉</h1>
    <table role="presentation" width="100%" style="background:${colors.surfaceAlt};border:1px solid ${colors.rule};border-radius:8px;margin-bottom:24px">
      <tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">🍽️</span><strong>${event.locationName}</strong>
      </td></tr>
      <tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">📅</span>${dateDisplay} at ${timeDisplay} ET
      </td></tr>
      ${event.locationAddress ? `<tr><td style="padding:10px 16px;font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">📍</span>${event.locationAddress}
      </td></tr>` : ''}
    </table>
    ${options?.note ? `<p style="margin:0 0 20px;font-size:0.9rem;color:#555;padding:12px 16px;background:${colors.surfaceAlt};border-left:3px solid ${colors.primary};border-radius:4px">${options.note}</p>` : ''}
    <p style="margin:0 0 24px;font-size:0.9rem;color:#555">A calendar invite is attached — open it to add this ${eventSingularLower} to your calendar. You can Accept, Maybe, or Decline directly from the invite.</p>
    <p style="text-align:center;margin:0 0 24px">
      <a href="${eventUrl}" style="background:${colors.primary};color:${colors.onPrimary};padding:14px 28px;border-radius:8px;text-decoration:none;font-weight:600;font-size:0.95rem;display:inline-block">View Event</a>
    </p>
  </td></tr>
${emailFooterRows({ brandName, tagline, footerImageUrl, colors })}</table>
</td></tr>
</table>
</body>
</html>`;

    // One instant for the attachment and the record (v2-50).
    const at = new Date();
    const icsContent = await this.calendarService.buildInviteAttachment(
      event,
      { name: user.fullName, email: user.email },
      appUrl,
      undefined,
      at,
    );

    try {
      await this.emailService.sendNow({
        category: EmailCategory.RSVP_CONFIRMATION,
        toEmail: user.email,
        toName: user.fullName,
        subject: `You're going to ${brandName} at ${event.locationName}!`,
        htmlBody: html,
        attachments: [{ content: icsContent, name: 'dinner-invite.ics', contentType: 'text/calendar; method=REQUEST' }],
      });
      await this.recordCalendarInvite(event.id, user.email, user.id, icsSequence(at));
    } catch (err: unknown) {
      this.logger.warn(`RSVP confirmation email failed for user ${userId}: ${(err as Error)?.message}`);
    }
  }

  /**
   * A member withdrawing their own RSVP. `userRole` is the caller's, and it is
   * required rather than optional: this is the path the frontend's "Not Going"
   * takes, so an omitted role here reopens the hole `v2-80` closed -- a member
   * deleting themselves out of a held reservation after the cutoff.
   */
  async removeRsvp(eventId: number, userId: number, userRole: UserRole): Promise<void> {
    const rsvp = await this.prisma.event_rsvps.findFirst({ where: { eventId, userId } });
    if (rsvp) {
      // Same gate as `upsertRsvp` (v2-80). Checked only when there is a row to
      // delete, so a no-op withdrawal does not need the event loaded.
      const event = await this.prisma.events.findFirst({ where: { id: eventId } });
      if (
        event &&
        !isElevatedRole(userRole) &&
        isPastRsvpCutoff(event.startsAt)
      ) {
        throw new ForbiddenException('RSVP is closed — the deadline has passed');
      }

      await this.prisma.event_rsvps.delete({ where: { id: rsvp.id } });
      this.calendarService.invalidateForUser(userId);
    }
  }

  /**
   * An organiser taking a member off the list (v2-103).
   *
   * The counterpart to `addToGoing`. Adding without unadding leaves an
   * organiser who picked the wrong name from a search with no way back except
   * the database, and the two Robs in that search are not hypothetical.
   *
   * Separate from `removeRsvp` rather than a flag on it, because they are
   * different acts: that one is a member withdrawing and is bounded by the
   * cutoff, this one is an organiser correcting the list and is not. Taking a
   * `targetUserId` from the body of the route that already knows the caller
   * would make the owner of the row ambiguous at the one call site where it
   * must not be.
   *
   * No time limit, for the same reason `addToGoing` has none: a list being
   * wrong is not something that stops mattering.
   *
   * **A `facebook_sync` row will come back.** Rule 8 lets the sync delete only
   * its own RSVPs, but it recreates them from the comments it reads, so
   * removing one here holds only until the next run. The member's Facebook
   * comment is the thing to change. Left possible rather than blocked: an
   * organiser clearing a list before an event should not have one name they
   * cannot touch, and a row that returns is visible, where a refusal to try
   * would not be.
   */
  async removeMemberRsvp(eventId: number, targetUserId: number, actorId: number): Promise<void> {
    const event = await this.prisma.events.findFirst({ where: { id: eventId } });
    if (!event) throw new NotFoundException(`Event ${eventId} not found`);

    const rsvp = await this.prisma.event_rsvps.findFirst({
      where: { eventId, userId: targetUserId },
      select: { id: true, source: true },
    });
    if (rsvp === null) return;

    await this.prisma.event_rsvps.delete({ where: { id: rsvp.id } });
    this.calendarService.invalidateForUser(targetUserId);

    await this.auditService.log({
      userId: actorId,
      action: 'rsvp.admin_remove',
      entityType: 'event',
      entityId: eventId,
      metadata: { targetUserId, source: rsvp.source },
    });
  }

  async getGuestLink(token: string) {
    const link = await this.prisma.event_guest_links.findFirst({
      where: { token },
      include: {
        event: { include: {
          location: { include: {
            photos: true,
          } },
        } },
        createdBy: true,
      },
    });
    if (!link) throw new NotFoundException('Guest link not found');

    const event = link.event;
    const photoUrl = event.location?.photos?.[0]?.filePath ?? null;
    // A guest link is inherently pre-RSVP and unauthenticated, so a private
    // location's address is always withheld here.
    const addressVisible = this.locationVisibility.canViewAddressSync(
      event.location ?? { id: -1, isPrivate: false },
      false,
      false,
    );
    const wallClock = await this.eventDisplay(event);

    return {
      eventTitle: event.title,
      // Still the 'YYYY-MM-DD' / 'HH:MM:SS' strings the API has always
      // returned -- rendered from the stored instant in the community's zone
      // now that the two wall-clock columns are gone (v2-98).
      eventDate: wallClock.date,
      eventTime: wallClock.time,
      eventStatus: event.status,
      locationName: event.locationName,
      locationAddress: addressVisible ? event.locationAddress : null,
      locationLat: addressVisible && event.locationLat !== null ? Number(event.locationLat) : null,
      locationLng: addressVisible && event.locationLng !== null ? Number(event.locationLng) : null,
      locationPhotoUrl: photoUrl,
      invitedByName: link.createdBy?.fullName ?? (await this.appConfig.getSiteSetting('brand_name')),
      recipientName: link.recipientName,
      usedAt: link.usedAt,
      cancelledAt: link.cancelledAt,
      expiresAt: link.expiresAt,
    };
  }

  async removeGuestLink(linkId: number, userId: number): Promise<void> {
    const link = await this.prisma.event_guest_links.findFirst({
      where: { id: linkId },
      include: {
        memberRsvp: { include: {
          guestLinks: true,
        } },
      },
    });
    if (!link) throw new NotFoundException('Link not found');

    const rsvp = link.memberRsvp;
    if (!rsvp) throw new BadRequestException('Cannot remove a public guest RSVP this way');
    if (rsvp.userId !== userId) throw new ForbiddenException('Not your RSVP');

    // Find this link's position in the sorted array to know which name to drop
    const sorted = [...rsvp.guestLinks].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
    const idx = sorted.findIndex((l) => l.id === linkId);

    // guest_names is a Json column, so Prisma types it as JsonValue. It has
    // only ever held an array of names.
    const guestNames = (rsvp.guestNames as string[] | null) ?? null;
    const remainingGuests = Math.max(0, rsvp.additionalGuests - 1);
    if (guestNames && idx >= 0 && idx < guestNames.length) {
      guestNames.splice(idx, 1);
    }
    const nextGuestNames = guestNames && guestNames.length > 0 ? guestNames : null;

    // Removing the guest link and decrementing the member's guest count are
    // one change: leaving either half applied would misstate the headcount.
    await this.prisma.$transaction([
      this.prisma.event_guest_links.delete({ where: { id: link.id } }),
      this.prisma.event_rsvps.update({
        where: { id: rsvp.id },
        data: {
          additionalGuests: remainingGuests,
          guestNames: nextGuestNames === null ? Prisma.DbNull : nextGuestNames,
        },
      }),
    ]);
  }

  async cancelGuestRsvp(token: string): Promise<void> {
    const link = await this.prisma.event_guest_links.findFirst({ where: { token } });
    if (!link) throw new NotFoundException('Guest link not found');
    if (new Date() > link.expiresAt) throw new BadRequestException('This link has expired');
    await this.prisma.event_guest_links.update({
      where: { id: link.id },
      data: { cancelledAt: new Date() },
    });
  }

  async useGuestLink(token: string, guestName?: string): Promise<{ message: string }> {
    const link = await this.prisma.event_guest_links.findFirst({ where: { token } });
    if (!link) throw new NotFoundException('Guest link not found');
    if (link.usedAt && !link.cancelledAt) throw new BadRequestException('This link has already been used');
    if (new Date() > link.expiresAt) throw new BadRequestException('This link has expired');

    await this.prisma.event_guest_links.update({
      where: { id: link.id },
      data: {
        usedAt: new Date(),
        cancelledAt: null,
        ...(guestName?.trim() ? { recipientName: guestName.trim() } : {}),
      },
    });
    return { message: 'RSVP confirmed' };
  }

  private formatEventTimeDisplay(hour: number, minute: number): string {
    return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
  }

  /**
   * An event's date and time as a member reads them, in the community's own
   * zone (v2-98).
   *
   * Eleven callers built these two strings by hand from the `event_date` and
   * `event_time` columns, each re-splitting the wall-clock and each assuming
   * Eastern. They are built once here now, which is also the only way the
   * zone stays a single question: a caller that wants to render a time no
   * longer has to know where the community is.
   *
   * `toLocaleDateString` is given the *parts* rather than the instant on
   * purpose -- constructing `new Date(y, m - 1, d)` makes a local-midnight date
   * whose weekday and month names are then read without a zone, so the name
   * cannot drift off by a day the way formatting the raw instant in the
   * server's zone would.
   */
  private async eventDisplay(event: {
    startsAt: Date;
    tenantId: number;
    cityId: number | null;
  }): Promise<{
    date: string;
    time: string;
    dateDisplay: string;
    /** Without the year — what the reminder and publish emails use. */
    dateDisplayNoYear: string;
    timeDisplay: string;
    hour: number;
    minute: number;
  }> {
    const zone = await this.communityTime.zoneFor({
      tenantId: event.tenantId,
      cityId: event.cityId,
    });
    const { date, time } = instantToWallClock(event.startsAt, zone);
    const [y, m, d] = date.split('-').map(Number);
    const [hour, minute] = time.split(':').map(Number);
    return {
      date,
      time,
      dateDisplay: new Date(y, m - 1, d).toLocaleDateString('en-US', {
        weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
      }),
      dateDisplayNoYear: new Date(y, m - 1, d).toLocaleDateString('en-US', {
        weekday: 'long', month: 'long', day: 'numeric',
      }),
      timeDisplay: this.formatEventTimeDisplay(hour, minute),
      hour,
      minute,
    };
  }

  // locationAddress override lets callers pass '' when the viewer/recipient
  // hasn't earned visibility into a private location's address — otherwise
  // this "Add to Calendar" link would leak it even when the email body itself
  // was correctly redacted.
  // `appUrl` is passed in rather than read from config: it is the tenant's host
  // now, which only an async lookup can resolve, and every caller has already
  // resolved it for its own message.
  private buildGoogleCalendarUrl(
    event: EventRow,
    appUrl: string,
    locationAddress = event.locationAddress,
  ): string {
    // UTC with the trailing `Z`, from the stored instant (v2-98).
    //
    // This used to emit a *floating* `20260714T183000` with no zone at all,
    // which Google resolves in whoever is clicking's local time -- so a member
    // abroad got the dinner at 6:30 PM wherever they were standing. It also
    // wrote the end hour as `pad(h + 2)`, which renders as "24" or "25" for a
    // late event rather than rolling into the next day. Both go away by
    // formatting an instant instead of arithmetic on a wall-clock.
    const start = toIcsUtcString(event.startsAt);
    const end = toIcsUtcString(new Date(event.startsAt.getTime() + EVENT_DURATION_MS));
    const details: string[] = [`🍽️ ${event.locationName}`];
    if (event.description) details.push(event.description);
    if (event.additionalInfo) details.push(event.additionalInfo);
    details.push(`View event: ${appUrl}/events/${event.id}`);
    const p = new URLSearchParams({
      action: 'TEMPLATE', text: event.title,
      dates: `${start}/${end}`, location: locationAddress,
      details: details.join('\n\n'),
    });
    return `https://calendar.google.com/calendar/render?${p.toString()}`;
  }

  private buildGuestEmail(params: {
    appUrl: string;
    brandName: string;
    tagline: string;
    eventSingularLower: string;
    logoUrl: string;
    footerImageUrl: string;
    colors: EmailPalette;
    inviterName: string | null;
    subject: string;
    eventTitle: string;
    eventDateDisplay: string;
    eventTimeDisplay: string;
    locationName: string;
    locationAddress: string;
    locationLat: number | null;
    locationLng: number | null;
    photoUrl: string | null;
    description: string | null;
    additionalInfo: string | null;
    manageUrl: string;
    googleCalUrl: string;
    icsUrl: string;
  }): string {
    const {
      appUrl, brandName, tagline, eventSingularLower, logoUrl, footerImageUrl, colors, inviterName, eventTitle, eventDateDisplay, eventTimeDisplay,
      locationName, locationAddress, locationLat, locationLng,
      photoUrl, description, additionalInfo, manageUrl, googleCalUrl, icsUrl,
    } = params;

    const mapsUrl = (locationLat && locationLng)
      ? `https://www.google.com/maps?q=${locationLat},${locationLng}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(locationAddress)}`;

    const icsHost = appUrl.replace(/^https?:\/\//, '');
    const appleCalUrl = `webcal://${icsHost}${icsUrl.replace(appUrl, '')}`;

    const photoRow = photoUrl
      ? `<tr><td style="padding:0;line-height:0"><img src="${appUrl}${photoUrl}" alt="${locationName}" width="600" style="display:block;width:100%;max-height:260px;object-fit:cover" /></td></tr>`
      : '';

    const inviterRow = inviterName
      ? `<p style="margin:0 0 16px;font-size:1rem;color:${colors.inkMuted}">🎉 <strong>${inviterName}</strong> invited you to ${eventSingularLower}!</p>`
      : `<p style="margin:0 0 16px;font-size:1rem;color:${colors.inkMuted}">🎉 You're on the guest list for a ${brandName} ${eventSingularLower}!</p>`;

    const descriptionBlock = description
      ? `<p style="margin:16px 0 0;font-size:0.95rem;color:#444;line-height:1.6">${description}</p>`
      : '';

    const additionalInfoBlock = additionalInfo
      ? `<p style="margin:12px 0 0;font-size:0.88rem;color:#666;line-height:1.5;padding:10px 14px;background:${colors.pageBg};border-radius:6px">${additionalInfo}</p>`
      : '';

    const btn = (href: string, label: string, bg: string, fg: string) =>
      `<a href="${href}" style="display:inline-block;padding:8px 16px;background:${bg};color:${fg};text-decoration:none;border-radius:6px;font-size:0.8rem;font-weight:600;border:1px solid ${bg}">${label}</a>`;

    return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:${colors.pageBg};font-family:'Helvetica Neue',Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td align="center" style="padding:24px 16px">
<table role="presentation" width="100%" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(61,28,5,0.12)">

  <!-- Header -->
  <tr><td style="background:${colors.band};padding:20px;text-align:center">
    <img src="${logoUrl}" alt="${brandName}" height="100" style="display:inline-block;height:100px" />
  </td></tr>

  <!-- Hero photo -->
  ${photoRow}

  <!-- Content -->
  <tr><td style="padding:32px 36px 24px">
    ${inviterRow}
    <h1 style="margin:0 0 20px;font-size:1.5rem;font-weight:700;color:${colors.ink};line-height:1.2">${eventTitle}</h1>

    <!-- Details card -->
    <table role="presentation" width="100%" style="background:${colors.surfaceAlt};border:1px solid ${colors.rule};border-radius:8px;margin-bottom:20px">
      <tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">📅</span>
        <strong>${eventDateDisplay}</strong> at ${eventTimeDisplay}
      </td></tr>
      <tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">🍽️</span>${locationName}
      </td></tr>
      <tr><td style="padding:10px 16px;font-size:0.9rem">
        <span style="color:${colors.primary};margin-right:8px">📍</span>
        <a href="${mapsUrl}" style="color:${colors.primary};text-decoration:none">${locationAddress}</a>
      </td></tr>
    </table>

    ${descriptionBlock}
    ${additionalInfoBlock}

    <!-- Manage RSVP button -->
    <div style="text-align:center;margin:28px 0 20px">
      <a href="${manageUrl}" style="display:inline-block;padding:14px 32px;background:${colors.primary};color:${colors.onPrimary};text-decoration:none;border-radius:8px;font-size:1rem;font-weight:700">
        Manage Your RSVP
      </a>
    </div>

    <!-- Calendar -->
    <table role="presentation" width="100%" style="background:${colors.surfaceAlt};border:1px solid ${colors.rule};border-radius:8px;margin-top:20px">
      <tr><td style="padding:14px 16px">
        <p style="margin:0 0 10px;font-size:0.8rem;font-weight:700;color:${colors.ink};text-transform:uppercase;letter-spacing:0.05em">Add to Calendar</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${btn(googleCalUrl, '📅 Google Calendar', '#fff', '#1a73e8')}
          &nbsp;
          ${btn(appleCalUrl, '🗓 Apple Calendar', '#fff', '#1d1d1f')}
          &nbsp;
          ${btn(`${appUrl}${icsUrl.replace(appUrl, '')}`, '⬇ Download .ics', '#fff', '#555')}
        </div>
      </td></tr>
    </table>
  </td></tr>

${emailFooterRows({
    brandName,
    tagline,
    footerImageUrl,
    note: "This link is yours — don't share it. It expires when the event starts.",
    colors,
  })}
</table>
</td></tr>
</table>
</body>
</html>`;
  }

  // organizerEmail is passed in for the same reason appUrl is: both are
  // per-tenant now, both need an await to resolve, and this stays synchronous
  // so it can be called from string building.
  private buildIcs(
    event: EventRow,
    brand: { brandName: string; eventSingular: string },
    appUrl: string,
    organizerEmail: string,
    descriptionSuffix?: string,
  ): string {
    const { brandName, eventSingular } = brand;

    // No conversion left to get wrong: the column *is* the UTC instant
    // RFC 5545 wants (v2-98). `eventTimeToUtc` rebuilt it from the Eastern
    // wall-clock here.
    const startUtc = event.startsAt;
    const endUtc = new Date(startUtc.getTime() + EVENT_DURATION_MS);

    const lastMod = toIcsUtcString(new Date(event.updatedAt));
    // Must only ever increase for this UID — see icsSequence.
    const sequence = icsSequence(new Date(event.updatedAt));

    const descParts: string[] = [`🍽️ ${event.locationName}`];
    if (event.locationAddress) descParts.push(event.locationAddress);
    if (event.description) descParts.push('', event.description);
    if (event.additionalInfo) descParts.push('', event.additionalInfo);
    if (descriptionSuffix) descParts.push('', descriptionSuffix);

    const location = event.locationAddress
      ? `${event.locationName}, ${event.locationAddress}`
      : event.locationName;

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      `PRODID:-//${brandName}//${brandName} Calendar//EN`,
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:${eventUid(event.id)}`,
      `DTSTART:${toIcsUtcString(startUtc)}`,
      `DTEND:${toIcsUtcString(endUtc)}`,
      `LAST-MODIFIED:${lastMod}`,
      `SEQUENCE:${sequence}`,
      `STATUS:${event.status === EventStatus.CANCELLED ? 'CANCELLED' : 'CONFIRMED'}`,
      foldIcsLine(`SUMMARY:${icsEscape(`${brandName} ${eventSingular} at ${event.locationName}`)}`),
      foldIcsLine(`LOCATION:${icsEscape(location)}`),
      foldIcsLine(`DESCRIPTION:${icsEscape(descParts.join('\n'))}`),
      foldIcsLine(`URL:${appUrl}/events/${event.id}`),
      `ORGANIZER;CN=${brandName}:mailto:${organizerEmail}`,
      'END:VEVENT',
      'END:VCALENDAR',
    ];

    return lines.join('\r\n');
  }

  async generateIcs(id: number): Promise<string> {
    const event = await this.findOne(id);
    const appUrl = await this.tenantResolution.baseUrlFor();
    const { brandName, eventSingular } = await this.getEmailBrand();
    const organizerEmail = await this.appConfig.eventOrganizerEmail();
    return this.buildIcs(
      event,
      { brandName, eventSingular },
      appUrl,
      organizerEmail,
      `View event: ${appUrl}/events/${id}`,
    );
  }

  async generateGuestIcs(token: string): Promise<{ ics: string; eventId: number }> {
    const link = await this.prisma.event_guest_links.findFirst({
      where: { token },
      include: {
        event: true,
      },
    });
    if (!link) throw new NotFoundException('Guest link not found');
    const appUrl = await this.tenantResolution.baseUrlFor();
    const manageUrl = `${appUrl}/rsvp-guest?token=${token}`;
    const { brandName, eventSingular } = await this.getEmailBrand();
    const organizerEmail = await this.appConfig.eventOrganizerEmail();
    const ics = this.buildIcs(
      link.event,
      { brandName, eventSingular },
      appUrl,
      organizerEmail,
      `Manage your RSVP: ${manageUrl}`,
    );
    return { ics, eventId: link.event.id };
  }

  async generateGuestLink(
    eventId: number,
    userId: number,
    recipientName?: string,
    recipientEmail?: string,
  ): Promise<EventGuestLink> {
    const event = await this.prisma.events.findFirst({
      where: { id: eventId },
      include: {
        // Keep photos[0] ("the cover photo") consistent with findAll/findOne's ordering.
        location: { include: { photos: { orderBy: { id: 'asc' } } } },
      },
    });
    if (!event) throw new NotFoundException(`Event ${eventId} not found`);
    if (event.status !== EventStatus.PUBLISHED) {
      throw new BadRequestException('Event is not published');
    }

    const rsvp = await this.prisma.event_rsvps.findFirst({
      where: { eventId, userId },
      include: { user: true },
    });
    if (!rsvp) throw new BadRequestException('You must RSVP before generating a guest link');

    const existingLinks = await this.prisma.event_guest_links.count({ where: { memberRsvpId: rsvp.id } });
    if (existingLinks >= rsvp.additionalGuests) {
      throw new BadRequestException(
        `You already have ${existingLinks} guest link(s) — increase your additional guests count to generate more`,
      );
    }

    const token = randomBytes(20).toString('hex');

    // The link expires when the event starts. This built a Date from the
    // wall-clock parts with `new Date(y, m - 1, d, h, min)`, which interprets
    // them in the *server's* zone -- so the expiry was correct only while the
    // container and the community happened to agree. The stored instant is the
    // answer directly (v2-98).
    const expiresAt = event.startsAt;

    const linkData: Prisma.event_guest_linksUncheckedCreateInput = ({
      eventId,
      createdById: userId,
      memberRsvpId: rsvp.id,
      deliveryType: 'shareable',
      recipientName: recipientName ?? null,
      recipientEmail: recipientEmail ?? null,
      token,
      expiresAt,
    });

    const saved = await this.prisma.event_guest_links.create({ data: linkData });

    // Fire-and-forget — email delivery is best-effort and must not block returning the link
    if (recipientEmail) {
      const appUrl = await this.tenantResolution.baseUrlFor();
      const { brandName, tagline, eventSingularLower, logoUrl, footerImageUrl, colors } = await this.getEmailBrand();
      const manageUrl = `${appUrl}/rsvp-guest?token=${saved.token}`;
      const icsUrl = `${appUrl}/api/v1/events/guest-ics/${saved.token}`;

      const { dateDisplay: eventDateDisplay, timeDisplay: eventTimeDisplay } =
        await this.eventDisplay(event);
      const photoUrl = event.location?.photos?.[0]?.filePath ?? null;
      const inviterName = rsvp.user?.fullName ?? null;
      // The inviting member already has legitimate access (they RSVP'd Going
      // themselves); a guest they personally invite inherits that visibility.
      const addressVisible = this.locationVisibility.canViewAddressSync(
        event.location ?? { id: -1, isPrivate: false },
        false,
        rsvp.status === RsvpStatus.GOING,
      );

      void this.emailService.queue({
        category: EmailCategory.EVENT_INVITE,
        toEmail: recipientEmail,
        toName: recipientName ?? undefined,
        subject: `You're invited to a ${brandName} ${eventSingularLower}!`,
        htmlBody: this.buildGuestEmail({
          appUrl,
          brandName,
          tagline,
          eventSingularLower,
          logoUrl,
          footerImageUrl,
          colors,
          inviterName,
          subject: `You're invited to a ${brandName} ${eventSingularLower}!`,
          eventTitle: event.title,
          eventDateDisplay,
          eventTimeDisplay,
          locationName: event.locationName ?? '',
          locationAddress: addressVisible ? (event.locationAddress ?? '') : '',
          // lat/lng are DECIMAL columns, which Prisma returns as Decimal
          // objects; the email template expects plain numbers.
          locationLat: addressVisible && event.locationLat !== null ? Number(event.locationLat) : null,
          locationLng: addressVisible && event.locationLng !== null ? Number(event.locationLng) : null,
          photoUrl,
          description: event.description ?? null,
          additionalInfo: event.additionalInfo ?? null,
          manageUrl,
          googleCalUrl: this.buildGoogleCalendarUrl(event, appUrl, addressVisible ? event.locationAddress : ''),
          icsUrl,
        }),
      }).catch((err: unknown) => {
        this.logger.warn(`Failed to queue guest invite email to ${recipientEmail}: ${(err as Error)?.message}`);
      });
    }

    return saved;
  }

  async createPublicRsvp(eventId: number, name: string, email: string): Promise<void> {
    const event = await this.prisma.events.findFirst({
      where: { id: eventId },
      include: {
        city: true,
        // Keep photos[0] ("the cover photo") consistent with findAll/findOne's ordering.
        location: { include: { photos: { orderBy: { id: 'asc' } } } },
      },
    });
    if (!event) throw new NotFoundException(`Event ${eventId} not found`);
    if (event.status !== EventStatus.PUBLISHED) {
      throw new BadRequestException('RSVPs are not open for this event');
    }
    // This parsed `'YYYY-MM-DD' + 'T' + 'HH:MM:SS'` with no zone suffix, which
    // JavaScript resolves in the *server's* zone rather than the community's.
    if (new Date() >= event.startsAt) {
      throw new BadRequestException('This event has already started');
    }

    const existingMember = await this.prisma.users.findFirst({
      where: { email: email.trim().toLowerCase(), status: { not: UserStatus.DELETED } },
    });
    if (existingMember) throw new BadRequestException('already_a_member');

    const existing = await this.prisma.event_guest_links.findFirst({
      where: { eventId, recipientEmail: email.toLowerCase(), source: 'public', cancelledAt: null },
    });
    if (existing) throw new BadRequestException('An RSVP for this email already exists for this event');

    const token = randomBytes(32).toString('hex');
    const linkData: Prisma.event_guest_linksUncheckedCreateInput = ({
      eventId,
      source: 'public',
      memberRsvpId: null,
      createdById: null,
      recipientName: name.trim(),
      recipientEmail: email.trim().toLowerCase(),
      token,
      // The link is good until the event starts.
      expiresAt: event.startsAt,
      usedAt: new Date(),
      deliveryType: 'email',
    });
    const saved = await this.prisma.event_guest_links.create({ data: linkData });

    const appUrl = await this.tenantResolution.baseUrlFor();
    const { brandName, tagline, eventSingularLower, logoUrl, footerImageUrl, colors } = await this.getEmailBrand();
    const manageUrl = `${appUrl}/rsvp-guest?token=${saved.token}`;
    const icsUrl = `${appUrl}/api/v1/events/guest-ics/${saved.token}`;

    const { dateDisplay: eventDateDisplay, timeDisplay: eventTimeDisplay } =
      await this.eventDisplay(event);
    const photoUrl = event.location?.photos?.[0]?.filePath ?? null;

    await this.emailService.queue({
      category: EmailCategory.GUEST_RSVP_CONFIRMATION,
      toEmail: email,
      toName: name,
      subject: `You're going to a ${brandName} ${eventSingularLower}!`,
      htmlBody: this.buildGuestEmail({
        appUrl,
        brandName,
        tagline,
        eventSingularLower,
        logoUrl,
        footerImageUrl,
        colors,
        inviterName: null,
        subject: `You're going to a ${brandName} ${eventSingularLower}!`,
        eventTitle: event.title,
        eventDateDisplay,
        eventTimeDisplay,
        locationName: event.locationName ?? '',
        locationAddress: event.locationAddress ?? '',
        locationLat: event.locationLat !== null ? Number(event.locationLat) : null,
        locationLng: event.locationLng !== null ? Number(event.locationLng) : null,
        photoUrl,
        description: event.description ?? null,
        additionalInfo: event.additionalInfo ?? null,
        manageUrl,
        googleCalUrl: this.buildGoogleCalendarUrl(event, appUrl),
        icsUrl,
      }),
    });
  }

  async getAttendance(eventId: number): Promise<{
    type: 'member' | 'guest' | 'facebook';
    userId?: number;
    guestLinkId?: number;
    /** v2-29: identifies a Facebook-only row for the attendance write. */
    facebookAccountId?: number;
    memberName: string;
    recipientEmail?: string | null;
    attended: boolean | null;
    isWalkin: boolean;
    fromOtherCity: boolean;
    linkUsed: boolean;
    /**
     * v2-29. Who created a member's RSVP, so the dialog can say why somebody is
     * on the list -- a member who never pressed anything on the website
     * otherwise looks like they did.
     */
    source?: string;
    /** A Facebook-only person's merged +1s, for the row's label. */
    plusOnes?: number;
  }[]> {
    const event = await this.prisma.events.findFirst({ where: { id: eventId } });
    if (!event) throw new NotFoundException('Event not found');

    const [rsvps, guestLinks] = await Promise.all([
      this.prisma.event_rsvps.findMany({
        where: { eventId, status: RsvpStatus.GOING },
        include: {
          user: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.event_guest_links.findMany({
        where: { eventId },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const members = rsvps.map((r) => ({
      type: 'member' as const,
      userId: r.userId,
      memberName: r.user?.fullName ?? 'Member',
      // `attended` is a plain tinyint column, not TypeORM's `boolean` type — MySQL
      // hands back a raw 0/1 number here, not a real boolean. The attendance
      // dialog highlights buttons with a strict `=== true`/`=== false` check, which
      // a number never satisfies, so this must be coerced before it leaves the API.
      attended: r.attended === null ? null : !!r.attended,
      isWalkin: r.isWalkin,
      fromOtherCity: r.fromOtherCity,
      linkUsed: false,
      source: r.source,
    }));

    const guests = guestLinks
      .filter((l) => !l.cancelledAt)
      .map((l) => ({
        type: 'guest' as const,
        guestLinkId: l.id,
        memberName: l.recipientName ?? l.recipientEmail ?? 'Guest',
        recipientEmail: l.recipientEmail,
        attended: l.attended === null ? null : !!l.attended,
        isWalkin: false,
        fromOtherCity: false,
        linkUsed: !!l.usedAt,
      }));

    // v2-29: people Going on Facebook whose account nobody has linked to a
    // member. They are at the table and the headcount counts them, so the
    // attendance dialog has to be able to mark them -- otherwise an organiser
    // can record attendance for everyone except the people the mirror brought.
    //
    // No points or achievements follow from this: those attach to an account,
    // and a Facebook-only person has none. Linking them later is what turns
    // this history into attended RSVPs through the normal path (rule 14).
    const counted = await this.facebookHeadcount.forEvent(eventId);
    const facebookOnly = counted.facebookOnly.map((person) => ({
      type: 'facebook' as const,
      facebookAccountId: person.facebookAccountId,
      memberName: person.name,
      attended: person.attended,
      isWalkin: false,
      fromOtherCity: false,
      linkUsed: false,
      plusOnes: person.plusOnes,
    }));

    return [...members, ...guests, ...facebookOnly];
  }

  async markAttendance(eventId: number, attendances: { userId: number; attended: boolean; fromOtherCity?: boolean }[]): Promise<void> {
    const event = await this.prisma.events.findFirst({ where: { id: eventId } });
    if (!event) throw new NotFoundException('Event not found');

    for (const entry of attendances) {
      const update: Prisma.event_rsvpsUncheckedUpdateInput = { attended: entry.attended };
      if (entry.fromOtherCity !== undefined) update.fromOtherCity = entry.fromOtherCity;

      // updateMany: the criteria are a guard as much as a selector -- only a
      // GOING rsvp for this event may be marked attended.
      await this.prisma.event_rsvps.updateMany({
        where: { eventId, userId: entry.userId, status: RsvpStatus.GOING },
        data: update,
      });
      if (entry.attended) {
        await this.pointsService.awardAttendance(entry.userId, eventId).catch(() => {});
        // Award coordinator if this member made the reservation
        const coordinatorId = event.reservationAssigneeId ?? null;
        if (coordinatorId === entry.userId) {
          await this.pointsService.awardCoordinator(entry.userId, eventId).catch(() => {});
        }
        // Award event-specific one-time achievement if this event has one
        await this.achievementsService.checkEventAchievement(entry.userId, eventId).catch(() => {});
        // City Hopper: mark as from another city, or take it back when the
        // tick comes off while the attendance itself stands.
        if (entry.fromOtherCity) {
          await this.pointsService.awardCityHopper(entry.userId, eventId).catch(() => {});
        } else if (entry.fromOtherCity === false) {
          await this.revokeQuietly(() => this.pointsService.revokeCityHopper(entry.userId, eventId));
        }
        // Secret Dinner: award if this event is marked secret
        if (event.isSecret) {
          await this.pointsService.awardSecretDinner(entry.userId, eventId).catch(() => {});
        }
      } else {
        // No-show is a correction, not an absence of information (v2-97):
        // the dinner did not happen for this member, so the points and the
        // achievements that stood on it come back off.
        await this.revokeQuietly(() => this.pointsService.revokeAttendance(entry.userId, eventId));
      }
    }
  }

  /**
   * Awards here are deliberately swallowed so one member's scoring cannot
   * fail the whole pass, and a revocation is held to the same bargain --
   * but silently, it would leave a point standing that the organiser has
   * been told is gone, so it is logged.
   */
  private async revokeQuietly(run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (err) {
      this.logger.error(`Failed to revoke attendance scoring: ${String(err)}`);
    }
  }

  async markGuestAttendance(guestLinkId: number, attended: boolean): Promise<void> {
    const link = await this.prisma.event_guest_links.findFirst({ where: { id: guestLinkId } });
    if (!link) throw new NotFoundException('Guest link not found');
    await this.prisma.event_guest_links.update({ where: { id: guestLinkId }, data: { attended } });
  }

  async resendGuestInvite(guestLinkId: number): Promise<void> {
    const link = await this.prisma.event_guest_links.findFirst({
      where: { id: guestLinkId },
      include: {
        event: { include: {
          location: { include: {
            photos: true,
          } },
        } },
        memberRsvp: { include: {
          user: true,
        } },
      },
    });
    if (!link) throw new NotFoundException('Guest link not found');
    if (!link.recipientEmail) throw new BadRequestException('This guest link has no email address to resend to');

    const event = link.event;
    const appUrl = await this.tenantResolution.baseUrlFor();
    const { brandName, tagline, eventSingularLower, logoUrl, footerImageUrl, colors } = await this.getEmailBrand();
    const manageUrl = `${appUrl}/rsvp-guest?token=${link.token}`;
    const icsUrl = `${appUrl}/api/v1/events/guest-ics/${link.token}`;

    const { dateDisplay: eventDateDisplay, timeDisplay: eventTimeDisplay } =
      await this.eventDisplay(event);
    const photoUrl = event.location?.photos?.[0]?.filePath ?? null;
    const inviterName = link.memberRsvp?.user?.fullName ?? null;
    const addressVisible = this.locationVisibility.canViewAddressSync(
      event.location ?? { id: -1, isPrivate: false },
      false,
      link.memberRsvp?.status === RsvpStatus.GOING,
    );

    await this.emailService.queue({
      category: EmailCategory.EVENT_INVITE,
      toEmail: link.recipientEmail,
      toName: link.recipientName ?? undefined,
      subject: `You're invited to a ${brandName} ${eventSingularLower}!`,
      htmlBody: this.buildGuestEmail({
        appUrl,
        brandName,
        tagline,
        logoUrl,
        footerImageUrl,
        eventSingularLower,
        colors,
        inviterName,
        subject: `You're invited to a ${brandName} ${eventSingularLower}!`,
        eventTitle: event.title,
        eventDateDisplay,
        eventTimeDisplay,
        locationName: event.locationName ?? '',
        locationAddress: addressVisible ? (event.locationAddress ?? '') : '',
        locationLat: addressVisible && event.locationLat !== null ? Number(event.locationLat) : null,
        locationLng: addressVisible && event.locationLng !== null ? Number(event.locationLng) : null,
        photoUrl,
        description: event.description ?? null,
        additionalInfo: event.additionalInfo ?? null,
        manageUrl,
        googleCalUrl: this.buildGoogleCalendarUrl(event, appUrl, addressVisible ? event.locationAddress : ''),
        icsUrl,
      }),
    });
  }

  async searchMembersForWalkin(eventId: number, query: string, excludeGoing = true): Promise<{ id: number; fullName: string }[]> {
    const where: Prisma.usersWhereInput = { status: UserStatus.ACTIVE };

    if (excludeGoing) {
      const existingRsvps = await this.prisma.event_rsvps.findMany({
        where: { eventId, status: RsvpStatus.GOING },
        select: { userId: true },
      });
      const excludeIds = existingRsvps.map((r) => r.userId);
      if (excludeIds.length > 0) {
        where.id = { notIn: excludeIds };
      }
    }

    if (query.trim()) {
      where.fullName = { contains: query.trim() };
    }

    const users = await this.prisma.users.findMany({
      where,
      select: { id: true, fullName: true },
      orderBy: { fullName: 'asc' },
      take: 20,
    });
    return users.map((u) => ({ id: u.id, fullName: u.fullName }));
  }

  async getReservationInfo(token: string): Promise<{ eventTitle: string; locationName: string; eventDate: string; eventTime: string; inviteToken?: string }> {
    const event = await this.prisma.events.findFirst({ where: { reservationConfirmToken: token } });
    if (!event) throw new NotFoundException('Confirmation link not found');
    let inviteToken: string | undefined;
    if (event.reservationContactEmail) {
      const invite = await this.prisma.invites.findFirst({
        where: {
          type: InviteType.EVENT_INVITE,
          eventId: event.id,
          boundToEmail: event.reservationContactEmail.toLowerCase(),
          isRevoked: false,
          redeemedAt: null,
        },
      });
      if (invite) inviteToken = invite.token;
    }
    const wallClock = await this.eventDisplay(event);
    return {
      eventTitle: event.title,
      locationName: event.locationName,
      // Still the 'YYYY-MM-DD' / 'HH:MM:SS' strings the API has always
      // returned -- rendered from the stored instant in the community's zone
      // now that the two wall-clock columns are gone (v2-98).
      eventDate: wallClock.date,
      eventTime: wallClock.time,
      ...(inviteToken ? { inviteToken } : {}),
    };
  }

  /**
   * The assignee's own "I made the reservation". setReservation already treats
   * a caller who is the assignee as a self-confirm; this is the route that lets
   * that caller reach it without admin rights. Tenant-scoped by the extension,
   * so an event in another community is a 404 like any missing one.
   */
  async confirmOwnReservation(eventId: number, user: User): Promise<EventRow> {
    const event = await this.prisma.events.findFirst({
      where: { id: eventId },
      select: { reservationAssigneeId: true },
    });
    if (!event) throw new NotFoundException(`Event ${eventId} not found`);
    if (event.reservationAssigneeId === null || event.reservationAssigneeId !== user.id) {
      throw new ForbiddenException('You are not assigned to make this reservation');
    }
    return this.setReservation(eventId, { confirmed: true }, user);
  }

  async setReservation(eventId: number, dto: SetReservationDto, callerUser?: User): Promise<EventRow> {
    const event = await this.prisma.events.findFirst({
      where: { id: eventId },
      include: {
        location: { include: { photos: { orderBy: { id: 'asc' } } } },
        reservationAssignee: true,
      },
    });
    if (!event) throw new NotFoundException(`Event ${eventId} not found`);

    if (dto.confirmed !== undefined) {
      event.reservationConfirmed = dto.confirmed;
      if (dto.confirmed) {
        const assignedName = event.reservationAssignee?.fullName ?? event.reservationContactName;
        const callerIsAssignee = callerUser != null && event.reservationAssigneeId === callerUser.id;
        if (assignedName && callerUser && !callerIsAssignee) {
          // Admin/mod confirming on behalf of the actual assignee — record both
          event.reservationConfirmedBy = `${assignedName} (confirmed by ${callerUser.fullName})`;
        } else {
          // Assignee self-confirmed, or no specific assignee
          event.reservationConfirmedBy = assignedName ?? callerUser?.fullName ?? 'Admin';
        }
        event.reservationConfirmedAt = new Date();
        event.reservationConfirmedNote = dto.confirmedNote ?? null;
      } else {
        event.reservationConfirmedBy = null;
        event.reservationConfirmedAt = null;
        event.reservationConfirmedNote = null;
      }
    }

    if (dto.assigneeId !== undefined) {
      // Clear confirmation state on reassign
      if (event.reservationAssigneeId !== dto.assigneeId || event.reservationContactEmail) {
        event.reservationConfirmed = false;
        event.reservationConfirmedBy = null;
        event.reservationConfirmedAt = null;
        event.reservationSeatsEmailSent = false;
      }
      event.reservationAssigneeId = dto.assigneeId ?? null;
      event.reservationContactName = null;
      event.reservationContactEmail = null;
      event.reservationConfirmToken = null;

      if (dto.assigneeId) {
        const assignee = await this.prisma.users.findFirst({ where: { id: dto.assigneeId } });
        if (!assignee) throw new NotFoundException(`Member ${dto.assigneeId} not found`);
        if (assignee.email) {
          await this.sendReservationRequestEmail(event, assignee.fullName, assignee.email, null);
        }
      }
    } else if (dto.contactName !== undefined || dto.contactEmail !== undefined) {
      // Clear confirmation state on reassign
      if (event.reservationContactEmail !== dto.contactEmail || event.reservationAssigneeId) {
        event.reservationConfirmed = false;
        event.reservationConfirmedBy = null;
        event.reservationConfirmedAt = null;
        event.reservationSeatsEmailSent = false;
      }
      event.reservationAssigneeId = null;
      event.reservationContactName = dto.contactName ?? null;
      event.reservationContactEmail = dto.contactEmail ?? null;

      if (dto.contactEmail) {
        const token = randomUUID().replace(/-/g, '');
        event.reservationConfirmToken = token;
        const appUrl = await this.tenantResolution.baseUrlFor();
        const confirmUrl = `${appUrl}/events/reservation-confirm/${token}`;

        // Create (or reuse) an EVENT_INVITE so the outside contact can sign up
        const normalizedEmail = dto.contactEmail.toLowerCase();
        const existingInvite = await this.prisma.invites.findFirst({
          where: {
            type: InviteType.EVENT_INVITE,
            eventId: event.id,
            boundToEmail: normalizedEmail,
            isRevoked: false,
            redeemedAt: null,
          },
        });
        let inviteToken: string;
        if (existingInvite) {
          inviteToken = existingInvite.token;
        } else {
          const inviteExpiry = new Date();
          inviteExpiry.setDate(inviteExpiry.getDate() + 30);
          const newInvite = await this.prisma.invites.create({ data: ({
            token: randomBytes(50).toString('hex'),
            type: InviteType.EVENT_INVITE,
            eventId: event.id,
            boundToEmail: normalizedEmail,
            boundToName: dto.contactName ?? null,
            inviteFlavor: InviteFlavor.MEMBER,
            maxUses: 1,
            expiresAt: inviteExpiry,
            createdBy: callerUser?.id ?? 1,
            cityId: event.cityId,
          }) });
          inviteToken = newInvite.token;
        }
        const signupUrl = `${appUrl}/login?token=${inviteToken}`;
        await this.sendReservationRequestEmail(event, dto.contactName ?? dto.contactEmail, dto.contactEmail, confirmUrl, signupUrl);
      } else {
        event.reservationConfirmToken = null;
      }
    }

    // Same pattern as update(): the row was mutated above, and only the
    // reservation columns this method touches are written back.
    await this.prisma.events.update({
      where: { id: event.id },
      data: {
        reservationAssigneeId: event.reservationAssigneeId,
        reservationContactName: event.reservationContactName,
        reservationContactEmail: event.reservationContactEmail,
        reservationConfirmToken: event.reservationConfirmToken,
        reservationConfirmed: event.reservationConfirmed,
        reservationConfirmedBy: event.reservationConfirmedBy,
        reservationConfirmedAt: event.reservationConfirmedAt,
        reservationConfirmedNote: event.reservationConfirmedNote,
        reservationSeatsEmailSent: event.reservationSeatsEmailSent,
      },
    });

    // awardCoordinator() otherwise only ever fires inline, once, inside
    // markAttendance() — someone assigned as coordinator *after* their
    // attendance was already marked (e.g. once they've finished registering)
    // would never get credit without this retroactive check.
    if (dto.assigneeId) {
      const assigneeRsvp = await this.prisma.event_rsvps.findFirst({
        where: { eventId, userId: dto.assigneeId, attended: true },
      });
      if (assigneeRsvp) {
        await this.pointsService.awardCoordinator(dto.assigneeId, eventId).catch(() => {});
      }
    }

    return this.findOne(eventId, callerUser?.role);
  }

  private async sendReservationRequestEmail(
    event: EventWithLocation,
    recipientName: string,
    recipientEmail: string,
    confirmUrl: string | null,
    signupUrl?: string,
  ): Promise<void> {
    const appUrl = await this.tenantResolution.baseUrlFor();
    const { brandName, tagline, eventSingularLower, logoUrl, footerImageUrl, colors } = await this.getEmailBrand();
    const { dateDisplay, timeDisplay } = await this.eventDisplay(event);

    const eventUrl = `${appUrl}/events/${event.id}`;
    const ctaUrl = confirmUrl ?? eventUrl;
    const ctaLabel = confirmUrl ? 'Mark Reservation as Made' : 'View Event';

    const mapsUrl = (event.locationLat && event.locationLng)
      ? `https://www.google.com/maps?q=${event.locationLat},${event.locationLng}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.locationAddress)}`;

    const phone = event.location?.phone ?? null;
    const websiteUrl = event.location?.websiteUrl ?? null;
    const phoneRow = phone
      ? `<tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">📞</span>
        <a href="tel:${phone}" style="color:${colors.primary};text-decoration:none">${phone}</a>
      </td></tr>`
      : '';
    const websiteRow = websiteUrl
      ? `<tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">🌐</span>
        <a href="${websiteUrl}" style="color:${colors.primary};text-decoration:none">${websiteUrl}</a>
      </td></tr>`
      : '';

    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:${colors.pageBg};font-family:'Helvetica Neue',Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td align="center" style="padding:24px 16px">
<table role="presentation" width="100%" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(61,28,5,0.12)">
  <tr><td style="background:${colors.band};padding:20px;text-align:center">
    <img src="${logoUrl}" alt="${brandName}" height="100" style="display:inline-block;height:100px" />
  </td></tr>
  <tr><td style="padding:32px 36px 24px">
    <p style="margin:0 0 8px;font-size:0.95rem;color:#666">Hi ${recipientName},</p>
    <h1 style="margin:0 0 20px;font-size:1.4rem;font-weight:700;color:${colors.ink};line-height:1.2">You've been asked to make the ${eventSingularLower} reservation</h1>
    <table role="presentation" width="100%" style="background:${colors.surfaceAlt};border:1px solid ${colors.rule};border-radius:8px;margin-bottom:24px">
      <tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">🍽️</span><strong>${event.title}</strong>
      </td></tr>
      <tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">📅</span><strong>${dateDisplay}</strong> at ${timeDisplay}
      </td></tr>
      <tr><td style="padding:10px 16px;${phone || websiteUrl ? 'border-bottom:1px solid ${colors.rule};' : ''}font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">📍</span>
        <a href="${mapsUrl}" style="color:${colors.primary};text-decoration:none">${event.locationName} — ${event.locationAddress}</a>
      </td></tr>
      ${phoneRow}
      ${websiteRow}
    </table>
    <p style="margin:0 0 12px;font-size:0.9rem;color:#555">
      Please call <strong>${event.locationName}</strong> and make a reservation for about
      <strong>20&ndash;25 people</strong> to start. A few things to mention when you call:
    </p>
    <ul style="margin:0 0 16px;padding-left:20px;font-size:0.9rem;color:#555;line-height:1.7">
      <li>${brandName} members typically start arriving <strong>30 minutes early</strong>, so give them a heads-up.</li>
      <li>You'll receive a follow-up email <strong>2 hours before the event</strong> with an updated headcount &mdash; please plan to call the venue that day to confirm the final count.</li>
    </ul>
    <p style="text-align:center;margin:0 0 24px">
      <a href="${ctaUrl}" style="background:${colors.primary};color:${colors.onPrimary};padding:14px 32px;border-radius:8px;text-decoration:none;font-weight:700;font-size:1rem;display:inline-block">${ctaLabel}</a>
    </p>
    <p style="margin:0;font-size:0.8rem;color:#aaa;text-align:center">
      If you have questions, reply to this email or contact the event organizer.
    </p>
    ${signupUrl ? `
    <div style="margin-top:24px;padding:16px;background:${colors.surfaceAlt};border:1px solid ${colors.rule};border-radius:8px;text-align:center">
      <p style="margin:0 0 10px;font-size:0.88rem;color:#555;font-weight:600">New to ${brandName}?</p>
      <p style="margin:0 0 12px;font-size:0.85rem;color:#777">Create your account and you'll be auto-RSVPed to this ${eventSingularLower}.</p>
      <a href="${signupUrl}" style="background:#1E4D8C;color:#fff;padding:10px 24px;border-radius:8px;text-decoration:none;font-weight:700;font-size:0.9rem;display:inline-block">Create My Account</a>
    </div>` : ''}
  </td></tr>
${emailFooterRows({ brandName, tagline, footerImageUrl, colors })}</table>
</td></tr>
</table>
</body>
</html>`;

    await this.emailService.queue({
      category: EmailCategory.RESERVATION_REQUEST,
      toEmail: recipientEmail,
      toName: recipientName,
      subject: `Action needed: make the reservation for ${event.title}`,
      htmlBody: html,
    });
  }

  async confirmReservation(token: string): Promise<{ eventTitle: string; locationName: string; eventDate: string; eventTime: string; inviteToken?: string }> {
    const event = await this.prisma.events.findFirst({
      where: { reservationConfirmToken: token },
    });
    if (!event) throw new NotFoundException('Confirmation link not found or already used');
    event.reservationConfirmed = true;
    event.reservationConfirmedBy = event.reservationContactName ?? 'Outside Contact';
    event.reservationConfirmedAt = new Date();
    await this.prisma.events.update({
      where: { id: event.id },
      data: {
        reservationConfirmed: true,
        reservationConfirmedBy: event.reservationConfirmedBy,
        reservationConfirmedAt: event.reservationConfirmedAt,
      },
    });
    let inviteToken: string | undefined;
    if (event.reservationContactEmail) {
      const invite = await this.prisma.invites.findFirst({
        where: {
          type: InviteType.EVENT_INVITE,
          eventId: event.id,
          boundToEmail: event.reservationContactEmail.toLowerCase(),
          isRevoked: false,
          redeemedAt: null,
        },
      });
      if (invite) inviteToken = invite.token;
    }
    const wallClock = await this.eventDisplay(event);
    return {
      eventTitle: event.title,
      locationName: event.locationName,
      // Still the 'YYYY-MM-DD' / 'HH:MM:SS' strings the API has always
      // returned -- rendered from the stored instant in the community's zone
      // now that the two wall-clock columns are gone (v2-98).
      eventDate: wallClock.date,
      eventTime: wallClock.time,
      ...(inviteToken ? { inviteToken } : {}),
    };
  }

  /**
   * Seats-reminder mail for reservations coming up in the next two hours, for
   * every tenant. Runs on a schedule, so there is no Host header and no tenant
   * to resolve — the sweep is deliberately deployment-wide.
   */
  @Cron(CronExpression.EVERY_30_MINUTES)
  checkReservationSeatsReminders(): Promise<void> {
    return runUnscoped('reservation seats reminders sweep every tenant', () =>
      this.runReservationSeatsReminders(),
    );
  }

  private async runReservationSeatsReminders(): Promise<void> {
    // Events starting in the next two hours, as one indexable comparison
    // against `starts_at` (v2-98).
    //
    // **This was raw SQL and no longer needs to be.** The window filter was
    // `TIMESTAMP(e.event_date, e.event_time) BETWEEN ... AND ...` -- Prisma has
    // no expression that combines two columns, so the query had to drop to SQL,
    // and the bounds had to be rendered as Eastern wall-clock strings to match
    // what that expression produced. Both halves disappear with a stored
    // instant, which also retires a raw query that carried no `tenant_id`
    // predicate: the kind CLAUDE.md warns about, because it produces no compile
    // error when a model becomes scoped.
    //
    // Still deliberately deployment-wide. It runs inside the `runUnscoped`
    // wrapper above, so the extension injects no tenant filter and the sweep
    // sees every community's events -- the reminder has to go out for all of
    // them from one scheduled pass.
    const now = new Date();
    const events = await this.prisma.events.findMany({
      where: {
        status: EventStatus.PUBLISHED,
        reservationSeatsEmailSent: false,
        OR: [
          { reservationAssigneeId: { not: null } },
          { reservationContactEmail: { not: null } },
        ],
        startsAt: { gte: now, lte: new Date(now.getTime() + 2 * 60 * 60 * 1000) },
      },
      include: { location: { include: { photos: { orderBy: { id: 'asc' } } } } },
    });

    // Re-enter each event's own tenant for the send. The sweep finds events
    // across every tenant on purpose, but composing the message is per-tenant
    // work: getEmailBrand reads `app_config`, which is scoped, and under the
    // unscoped wrapper `findFirst` would return whichever tenant's branding the
    // engine reached first -- one community's members receiving another's name,
    // logo and terminology. The base URL has the same problem.
    //
    // Scoping the loop body rather than threading a tenant id through
    // sendSeatsReminderEmail and everything it calls means anything else those
    // helpers read is correct too, including reads added later.
    for (const event of events) {
      try {
        await runWithTenant(event.tenantId, async () => {
          await this.sendSeatsReminderEmail(event);
          await this.prisma.events.update({
            where: { id: event.id },
            data: { reservationSeatsEmailSent: true },
          });
        });
      } catch (err) {
        this.logger.error(`Seats reminder failed for event ${event.id}`, err);
      }
    }
  }

  private async sendSeatsReminderEmail(event: EventWithLocation): Promise<void> {
    const appUrl = await this.tenantResolution.baseUrlFor();
    const { brandName, tagline, eventSingularLower, logoUrl, footerImageUrl, colors } = await this.getEmailBrand();

    // Resolve recipient
    let recipientEmail: string | null = event.reservationContactEmail;
    let recipientName: string = event.reservationContactName ?? 'there';
    if (event.reservationAssigneeId) {
      const assignee = await this.prisma.users.findFirst({ where: { id: event.reservationAssigneeId } });
      if (!assignee?.email) return;
      recipientEmail = assignee.email;
      recipientName = assignee.fullName;
    }
    if (!recipientEmail) return;

    // Current going count (member RSVPs + additional guests + public RSVPs)
    const goingRsvps = await this.prisma.event_rsvps.findMany({
      where: { eventId: event.id, status: RsvpStatus.GOING },
    });
    let goingCount = goingRsvps.reduce((sum, r) => sum + 1 + r.additionalGuests, 0);
    const publicCount = await this.prisma.event_guest_links.count({
      where: { eventId: event.id, source: 'public', cancelledAt: null },
    });
    goingCount += publicCount;
    const suggestedCount = goingCount + 3;

    const { dateDisplay, timeDisplay } = await this.eventDisplay(event);
    const mapsUrl = (event.locationLat && event.locationLng)
      ? `https://www.google.com/maps?q=${event.locationLat},${event.locationLng}`
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.locationAddress)}`;

    const rPhone = event.location?.phone ?? null;
    const rWebsite = event.location?.websiteUrl ?? null;
    const rPhoneRow = rPhone
      ? `<tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">📞</span>
        <a href="tel:${rPhone}" style="color:${colors.primary};text-decoration:none">${rPhone}</a>
      </td></tr>`
      : '';
    const rWebsiteRow = rWebsite
      ? `<tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">🌐</span>
        <a href="${rWebsite}" style="color:${colors.primary};text-decoration:none">${rWebsite}</a>
      </td></tr>`
      : '';

    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:${colors.pageBg};font-family:'Helvetica Neue',Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
<tr><td align="center" style="padding:24px 16px">
<table role="presentation" width="100%" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 24px rgba(61,28,5,0.12)">
  <tr><td style="background:${colors.band};padding:20px;text-align:center">
    <img src="${logoUrl}" alt="${brandName}" height="100" style="display:inline-block;height:100px" />
  </td></tr>
  <tr><td style="padding:32px 36px 24px">
    <p style="margin:0 0 8px;font-size:0.95rem;color:#666">Hi ${recipientName},</p>
    <h1 style="margin:0 0 20px;font-size:1.4rem;font-weight:700;color:${colors.ink};line-height:1.2">Updated headcount for tonight's ${eventSingularLower}</h1>
    <table role="presentation" width="100%" style="background:${colors.surfaceAlt};border:1px solid ${colors.rule};border-radius:8px;margin-bottom:24px">
      <tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">🍽️</span><strong>${event.title}</strong>
      </td></tr>
      <tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">📅</span><strong>${dateDisplay}</strong> at ${timeDisplay}
      </td></tr>
      <tr><td style="padding:10px 16px;border-bottom:1px solid ${colors.rule};font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">📍</span>
        <a href="${mapsUrl}" style="color:${colors.primary};text-decoration:none">${event.locationName} — ${event.locationAddress}</a>
      </td></tr>
      ${rPhoneRow}
      ${rWebsiteRow}
      <tr><td style="padding:14px 16px;font-size:0.9rem;color:#444">
        <span style="color:${colors.primary};margin-right:8px">👥</span>
        Current confirmed count: <strong>${goingCount}</strong> people
        &nbsp;&bull;&nbsp; <strong>Please update the reservation to ${suggestedCount}</strong> to allow for walk-ins
      </td></tr>
    </table>
    <p style="margin:0 0 16px;font-size:0.9rem;color:#555">
      The event starts in about 2 hours. Please call <strong>${event.locationName}</strong> now and update the reservation
      to <strong>${suggestedCount} people</strong> (${goingCount} confirmed + 3 for walk-ins).
    </p>
    <p style="text-align:center;margin:0 0 20px">
      <a href="${appUrl}/events/${event.id}" style="background:${colors.primary};color:${colors.onPrimary};padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:600;font-size:0.9rem;display:inline-block">View Live Attendee List</a>
    </p>
    <p style="margin:0;font-size:0.8rem;color:#aaa;text-align:center">
      Thank you for coordinating the reservation!
    </p>
  </td></tr>
${emailFooterRows({ brandName, tagline, footerImageUrl, colors })}</table>
</td></tr>
</table>
</body>
</html>`;

    await this.emailService.queue({
      category: EmailCategory.HEADCOUNT_UPDATE,
      toEmail: recipientEmail,
      toName: recipientName,
      subject: `Headcount update for ${event.title} — please call ${event.locationName}`,
      htmlBody: html,
    });
  }

  async addWalkin(eventId: number, userId: number): Promise<{ type: 'member'; userId: number; memberName: string; attended: boolean | null; isWalkin: boolean; fromOtherCity: boolean; linkUsed: boolean }> {
    const event = await this.prisma.events.findFirst({ where: { id: eventId } });
    if (!event) throw new NotFoundException('Event not found');

    const user = await this.prisma.users.findFirst({ where: { id: userId } });
    if (!user) throw new NotFoundException('Member not found');

    const existing = await this.prisma.event_rsvps.findFirst({ where: { eventId, userId } });
    if (existing) {
      await this.prisma.event_rsvps.update({
        where: { id: existing.id },
        data: { attended: true, isWalkin: true },
      });
    } else {
      await this.prisma.event_rsvps.create({
        data: {
          eventId,
          userId,
          status: RsvpStatus.GOING,
          attended: true,
          isWalkin: true,
          additionalGuests: 0,
        },
      });
    }

    await this.pointsService.awardAttendance(userId, eventId).catch(() => {});
    await this.achievementsService.checkEventAchievement(userId, eventId).catch(() => {});

    return { type: 'member' as const, userId, memberName: user.fullName, attended: true, isWalkin: true, fromOtherCity: false, linkUsed: false };
  }
}
