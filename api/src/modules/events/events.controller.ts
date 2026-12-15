import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Param,
  ParseIntPipe,
  HttpCode,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { CityPreferencesService } from '../cities/city-preferences.service';
import { EventsService } from './events.service';
import { InvitesService } from '../invites/invites.service';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import { UpsertRsvpDto } from './dto/upsert-rsvp.dto';
import { CreateGuestLinkDto } from './dto/create-guest-link.dto';
import { CreatePublicRsvpDto } from './dto/create-public-rsvp.dto';
import { UseGuestLinkDto } from './dto/use-guest-link.dto';
import { CreateEventInviteDto } from './dto/create-event-invite.dto';
import { MarkAttendanceDto } from './dto/mark-attendance.dto';
import { AddToGoingDto } from './dto/add-to-going.dto';
import { AddWalkinDto } from './dto/add-walkin.dto';
import { SetReservationDto } from './dto/set-reservation.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { EventStatus, UserRole } from '../../database/enums';
import type { users as User } from '@prisma/client';
import { toEventDateStrings } from '../../common/utils/prisma-date.util';
import { CommunityTimeService } from '../../common/tenant/community-time.service';
import { isElevatedRole } from '../../common/utils/roles.util';

@Controller('events')
export class EventsController {
  constructor(
    private readonly eventsService: EventsService,
    private readonly invitesService: InvitesService,
    private readonly cityPreferences: CityPreferencesService,
    private readonly communityTime: CommunityTimeService,
  ) {}

  /**
   * An event on the wire, rendered in **its own city's** zone.
   *
   * Every endpoint that returns an event goes through here rather than
   * calling `zoneFor()` bare, because a bare call answers "the community's
   * zone" and that is the wrong question for a community spanning two of
   * them. The city's override wins where it has one; otherwise this is
   * exactly the community's zone, so nothing changes for the single-zone
   * case.
   */
  private async withDates<T extends { startsAt: Date; cityId: number | null }>(event: T) {
    return toEventDateStrings(event, await this.communityTime.zoneFor({ cityId: event.cityId }));
  }

  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  async findAll(
    @Query('cityId') cityId?: string,
    @Query('upcoming') upcoming?: string,
    @Query('fromDate') fromDate?: string,
    @Query('status') status?: EventStatus,
    @CurrentUser() user?: User,
  ) {
    const isAdminOrMod =
      isElevatedRole(user?.role);

    // The list opens on the member's own cities and nothing else has to know
    // that (v2-24). Three cases, kept apart on purpose:
    //
    //  - a numeric `cityId` is a filter the member just picked on the screen,
    //    and it wins over their standing preference;
    //  - `cityId=all` is them asking to see past it, which no empty-set
    //    convention could express -- "no cities named" already means "all" in
    //    storage, so without this there would be no way to say it in a query;
    //  - anything else falls back to their preference set, which is empty for
    //    most people and therefore no filter at all.
    const explicitCityId = cityId && cityId !== 'all' ? parseInt(cityId, 10) : undefined;
    const cityIds =
      explicitCityId !== undefined || cityId === 'all' || !user
        ? undefined
        : await this.cityPreferences.getCityIds(user.id);

    const events = await this.eventsService.findAll({
      cityId: explicitCityId,
      cityIds,
      fromDate: fromDate || undefined,
      upcoming: fromDate ? undefined : (upcoming === 'true' ? true : upcoming === 'false' ? false : undefined),
      status: isAdminOrMod ? status : undefined,
      isAdminOrMod,
      userId: user?.id,
      callerRole: user?.role,
    });
    // event_date (DATE) and event_time (TIME) go on the wire as 'YYYY-MM-DD'
    // and 'HH:MM:SS', which is what they have always been and what the client
    // parses. Prisma hands them back as Date objects; returning those raw
    // serialises full ISO timestamps and shifts every event to the previous
    // day in any negative-offset timezone. See toEventDateStrings.
    // Per EVENT, not per list. A community may span zones -- a Cincinnati
    // dinner and a Kansas one in the same community are Eastern and Central --
    // so one zone for the page would have listed every Central event in
    // Eastern (Rob, 2026-12-13). The earlier comment here reasoned that one
    // lookup was enough "because every event belongs to this community",
    // which stopped being true the moment a city could carry its own zone.
    //
    // Not two queries an event: `CommunityTimeService` caches by
    // `tenantId:cityId`, so a list costs one lookup per DISTINCT city.
    return Promise.all(events.map((e) => this.withDates(e)));
  }

  @Get(':id/ics')
  async downloadIcs(
    @Param('id', ParseIntPipe) id: number,
    @Res() res: Response,
  ): Promise<void> {
    const ics = await this.eventsService.generateIcs(id);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="event-${id}.ics"`);
    res.end(ics);
  }

  @Get('guest-ics/:token')
  async downloadGuestIcs(
    @Param('token') token: string,
    @Res() res: Response,
  ): Promise<void> {
    const { ics, eventId } = await this.eventsService.generateGuestIcs(token);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="event-${eventId}.ics"`);
    res.end(ics);
  }

  @Get('guest-link/:token')
  getGuestLink(@Param('token') token: string) {
    return this.eventsService.getGuestLink(token);
  }

  @Post('guest-link/:token')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  useGuestLink(@Param('token') token: string, @Body() dto: UseGuestLinkDto) {
    return this.eventsService.useGuestLink(token, dto.guestName);
  }

  @Delete('guest-link/:token')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  cancelGuestRsvp(@Param('token') token: string) {
    return this.eventsService.cancelGuestRsvp(token);
  }

  @Delete(':id/rsvp/link/:linkId')
  @UseGuards(JwtAuthGuard)
  removeGuestLink(
    @Param('id', ParseIntPipe) _id: number,
    @Param('linkId', ParseIntPipe) linkId: number,
    @CurrentUser() user: User,
  ) {
    return this.eventsService.removeGuestLink(linkId, user.id);
  }

  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard)
  @Header('Cache-Control', 'no-store')
  async findOne(@Param('id', ParseIntPipe) id: number, @CurrentUser() user?: User) {
    return this.withDates(await this.eventsService.findOne(id, user?.role, user?.id));
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MODERATOR)
  async create(@Body() dto: CreateEventDto, @CurrentUser() user: User) {
    // Same conversion the GETs apply. Without it this ships event_date and
    // event_time as full ISO timestamps -- "1970-01-01T18:30:00.000Z" for a
    // 6:30pm event -- and the client stores whatever it is handed.
    return this.withDates(await this.eventsService.create(dto, user.id));
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MODERATOR)
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateEventDto,
    @CurrentUser() user: User,
  ) {
    // The bug this fixes: publishing sends only { status }, so the stored time
    // never moved -- but the response came back with an ISO eventTime, the
    // detail screen set that into its signal, and a 6:30pm event redrew as
    // 12:30. `secretDinnerResync` is not part of the row, so it is spread back
    // on after the conversion rather than being dropped.
    const { secretDinnerResync, ...event } = await this.eventsService.update(id, dto, user.role);
    return {
      ...(await this.withDates(event)),
      secretDinnerResync,
    };
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.eventsService.remove(id);
  }

  @Post(':id/public-rsvp')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async publicRsvp(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreatePublicRsvpDto,
  ) {
    await this.eventsService.createPublicRsvp(id, dto.name, dto.email);
    return { success: true };
  }

  @Post(':id/rsvp')
  @UseGuards(JwtAuthGuard)
  rsvp(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpsertRsvpDto,
    @CurrentUser() user: User,
  ) {
    return this.eventsService.upsertRsvp(id, user.id, dto.status, dto.additionalGuests, dto.guestNames, dto.bringingItem, user.role);
  }

  @Delete(':id/rsvp')
  @UseGuards(JwtAuthGuard)
  unrsvp(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: User) {
    // The role goes through because this is the frontend's "Not Going" (v2-80).
    return this.eventsService.removeRsvp(id, user.id, user.role);
  }

  @Post(':id/rsvp/link')
  @UseGuards(JwtAuthGuard)
  generateGuestLink(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateGuestLinkDto,
    @CurrentUser() user: User,
  ) {
    if (user.role === UserRole.NON_VALIDATED) {
      throw new ForbiddenException('Non-validated members cannot invite guests');
    }
    return this.eventsService.generateGuestLink(id, user.id, dto.recipientName, dto.recipientEmail);
  }

  // Event invite links (admin only — for /join/:code flow)
  @Get(':id/invite-links')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MODERATOR)
  getEventInviteLinks(@Param('id', ParseIntPipe) id: number) {
    return this.invitesService.findByEvent(id);
  }

  @Post(':id/invite-links')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  createEventInviteLink(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateEventInviteDto,
    @CurrentUser() user: User,
  ) {
    return this.invitesService.createEventInvite(id, dto.flavor, user);
  }

  @Patch(':id/invite-links/:inviteId/revoke')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  revokeEventInviteLink(
    @Param('inviteId', ParseIntPipe) inviteId: number,
  ) {
    return this.invitesService.revoke(inviteId);
  }

  @Get(':id/attendance')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MODERATOR, UserRole.ADMIN)
  getAttendance(@Param('id', ParseIntPipe) id: number) {
    return this.eventsService.getAttendance(id);
  }

  @Patch(':id/attendance')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MODERATOR, UserRole.ADMIN)
  markAttendance(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: MarkAttendanceDto,
  ) {
    return this.eventsService.markAttendance(id, dto.attendances);
  }

  @Patch('guest-links/:guestLinkId/attendance')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MODERATOR, UserRole.ADMIN)
  markGuestAttendance(
    @Param('guestLinkId', ParseIntPipe) guestLinkId: number,
    @Body() body: { attended: boolean },
  ) {
    return this.eventsService.markGuestAttendance(guestLinkId, body.attended);
  }

  @Post('guest-links/:guestLinkId/resend')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MODERATOR, UserRole.ADMIN)
  resendGuestInvite(@Param('guestLinkId', ParseIntPipe) guestLinkId: number) {
    return this.eventsService.resendGuestInvite(guestLinkId);
  }

  /**
   * An organiser putting an existing member on the Going list (v2-29).
   *
   * Admin and moderator, from the attendance dialog. Skips the RSVP cutoff and
   * the membership gate -- see `addToGoing` for why those do not apply to an
   * organiser -- and writes `source: admin`, which is what stops the Facebook
   * sync from ever removing it.
   */
  @Post(':id/attendance/add-to-going')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MODERATOR)
  @HttpCode(200)
  addToGoing(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AddToGoingDto,
    @CurrentUser() actor: User,
  ) {
    return this.eventsService.addToGoing(id, dto.userId, actor.id);
  }

  /**
   * An organiser taking a member off the list (v2-103).
   *
   * `DELETE :id/rsvp` is the member's own withdrawal and reads the caller from
   * the session. This one names its target in the path, so the two can never
   * be confused at a call site, and it is admin/moderator only.
   */
  @Delete(':id/rsvp/member/:userId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MODERATOR)
  removeMemberRsvp(
    @Param('id', ParseIntPipe) id: number,
    @Param('userId', ParseIntPipe) userId: number,
    @CurrentUser() actor: User,
  ) {
    return this.eventsService.removeMemberRsvp(id, userId, actor.id);
  }

  @Post(':id/attendance/walkin')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MODERATOR, UserRole.ADMIN)
  addWalkin(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AddWalkinDto,
  ) {
    return this.eventsService.addWalkin(id, dto.userId);
  }

  @Get('reservation-confirm/:token')
  getReservationInfo(@Param('token') token: string) {
    return this.eventsService.getReservationInfo(token);
  }

  @Patch(':id/reservation')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MODERATOR)
  async setReservation(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SetReservationDto,
    @CurrentUser() user: User,
  ) {
    // Converted like create/update: the event page sets this response into its
    // signal, and an ISO eventTime redraws a 6:30pm dinner as 12:30 (v2-11).
    return this.withDates(await this.eventsService.setReservation(id, dto, user));
  }

  // The member assigned to make the reservation marks it made (v1 PR #47). Any
  // signed-in user may call it; the service refuses everyone but the assignee,
  // and it only ever confirms -- reassigning, contacts and un-confirming stay
  // on the admin/moderator PATCH above.
  @Post(':id/reservation/confirm')
  @UseGuards(JwtAuthGuard)
  async confirmOwnReservation(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: User) {
    return this.withDates(await this.eventsService.confirmOwnReservation(id, user));
  }

  @Post('reservation-confirm/:token')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  confirmReservation(@Param('token') token: string) {
    return this.eventsService.confirmReservation(token);
  }

  @Get(':id/members/search')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.MODERATOR, UserRole.ADMIN)
  searchMembers(
    @Param('id', ParseIntPipe) id: number,
    @Query('q') q: string,
    @Query('excludeGoing') excludeGoing?: string,
  ) {
    // Shared by the walk-in search (should exclude members already RSVP'd
    // Going — they're already on the list) and the reservation-coordinator
    // search (should NOT exclude them — the coordinator is very often
    // already Going to their own event). Default true preserves the
    // original walk-in-only behavior for any other caller.
    return this.eventsService.searchMembersForWalkin(id, q ?? '', excludeGoing !== 'false');
  }
}
