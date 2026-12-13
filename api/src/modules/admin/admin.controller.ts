import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { AdminService, AuditLogFilter } from './admin.service';
import { EmailService } from '../email/email.service';
import { EmailLogQueryDto } from '../email/dto/email-log-query.dto';
import { InboundEmailLogQueryDto } from '../email/dto/inbound-email-log-query.dto';
import { InboundEmailLogService } from '../email/inbound-email-log.service';
import { EmailDispatcherService } from '../email/email-dispatcher.service';
import { BrevoWebhookService } from '../email/brevo-webhook.service';
import { BrevoService } from '../email/brevo.service';
import { MailSelfTestService } from '../email/mail-selftest.service';
import { PrismaService } from '../../database/prisma/prisma.service';
import { TenantResolutionService } from '../../common/tenant/tenant-resolution.service';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { SetRoleDto } from './dto/set-role.dto';
import { UpdateCommunityTimeZoneDto } from './dto/update-community-timezone.dto';
import { SetMembershipDto } from './dto/set-membership.dto';
import { UpdateEmailConfigDto } from './dto/update-email-config.dto';
import { requireTenantId } from '../../common/tenant/tenant-store';
import { newEmailProviderConfig } from '../../common/email/email-config-defaults';
import {
  effectiveEmailConfigView,
  rollForwardWindow,
  toEmailConfigView,
  type EmailConfigView,
  type EmailQuotaWindowView,
} from './email-config.view';
import { quotaDayStart, resolveQuotaTimeZone } from '../../common/email/quota-day';
import { UserRole } from '../../database/enums';
import { CommunityTimeService } from '../../common/tenant/community-time.service';
import {
  TimeZoneChangeService,
  type TimeZoneChangeImpact,
} from '../../common/tenant/timezone-change.service';
import { AuditService } from '../audit/audit.service';
import {
  DEFAULT_COMMUNITY_TIME_ZONE,
  isKnownTimeZone,
  isSelectableTimeZone,
  zoneAbbreviation,
} from '../../common/utils/timezone.util';
import { BadRequestException } from '@nestjs/common';
import type { users as User } from '@prisma/client';

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
export class AdminController {
  constructor(
    private readonly adminService: AdminService,
    private readonly emailService: EmailService,
    private readonly inboundLog: InboundEmailLogService,
    private readonly emailDispatcher: EmailDispatcherService,
    private readonly brevoWebhook: BrevoWebhookService,
    private readonly brevo: BrevoService,
    private readonly selfTest: MailSelfTestService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly tenantResolution: TenantResolutionService,
    private readonly communityTime: CommunityTimeService,
    private readonly timeZoneChange: TimeZoneChangeService,
    private readonly audit: AuditService,
  ) {}

  /**
   * The community's own timezone — the default every city inherits (v2-98).
   *
   * Reads `tenants.timezone` directly rather than through
   * `CommunityTimeService`, which is the one place that may: the resolver
   * answers "what zone do we render in", already folding in a city override
   * and a fallback for an unusable value. This screen edits the stored
   * setting, so it has to show what is stored.
   */
  @Get('community/timezone')
  @Roles(UserRole.ADMIN)
  async getCommunityTimeZone(): Promise<{
    timezone: string;
    label: string;
    isDefault: boolean;
  }> {
    const tenantId = requireTenantId('community timezone read');
    const tenant = await this.prisma.tenants.findUnique({
      where: { id: tenantId },
      select: { timezone: true },
    });
    const timezone = tenant?.timezone ?? DEFAULT_COMMUNITY_TIME_ZONE;
    return {
      timezone,
      label: isKnownTimeZone(timezone) ? zoneAbbreviation(new Date(), timezone) : '',
      isDefault: timezone === DEFAULT_COMMUNITY_TIME_ZONE,
    };
  }

  /**
   * What moving the community to `timezone` would do to the events already on
   * the calendar, before anybody commits to it.
   *
   * A separate GET rather than a dry-run flag on the PATCH, for the same reason
   * `cities/:id/retirement-impact` is: the dialog needs the counts while the
   * admin is still deciding, and a write route that sometimes does not write is
   * a route whose tests stop meaning anything.
   */
  @Get('community/timezone/impact')
  @Roles(UserRole.ADMIN)
  async communityTimeZoneImpact(@Query('timezone') timezone: string): Promise<TimeZoneChangeImpact> {
    if (!timezone || !isSelectableTimeZone(timezone)) {
      throw new BadRequestException(
        `"${timezone ?? ''}" is not a timezone this server knows. Use an IANA name such as America/New_York.`,
      );
    }
    const current = await this.getCommunityTimeZone();
    return this.timeZoneChange.impact({
      scope: this.timeZoneChange.communityScope(new Date()),
      from: current.timezone,
      to: timezone,
    });
  }

  /**
   * Change the community's timezone, and settle what that means for the events
   * already scheduled (v2-98).
   *
   * `events.starts_at` is a stored instant, so leaving it alone moves every
   * future dinner's *displayed* time -- a 6:30 PM Eastern dinner reads as 3:30
   * PM after a move to Los Angeles. That is right for a community that has
   * relocated and wrong for one fixing a setting it had typed in incorrectly,
   * and only the admin knows which this is, so `existingEvents` is required
   * whenever the change would touch an event (Rob, 2026-12-13).
   *
   * **Transactional with the shift.** The zone and the events it governs are
   * one change; a failure between them would leave the community reading its
   * dinners in a zone they were never converted into.
   */
  @Patch('community/timezone')
  @Roles(UserRole.ADMIN)
  async setCommunityTimeZone(
    @Body() body: UpdateCommunityTimeZoneDto,
    @CurrentUser() actor: User,
  ): Promise<{ timezone: string; label: string; isDefault: boolean }> {
    if (!isSelectableTimeZone(body.timezone)) {
      throw new BadRequestException(
        `"${body.timezone}" is not a timezone this server knows. Use an IANA name such as America/New_York.`,
      );
    }
    const tenantId = requireTenantId('community timezone write');
    const before = await this.getCommunityTimeZone();
    const scope = this.timeZoneChange.communityScope(new Date());
    const impact = await this.timeZoneChange.impact({
      scope,
      from: before.timezone,
      to: body.timezone,
    });

    // Refused rather than defaulted: either answer rewrites or moves somebody's
    // dinners, so a client that did not ask must not have one chosen for it.
    if (impact.affected > 0 && !body.existingEvents) {
      throw new BadRequestException(
        `${impact.affected} scheduled event(s) are shown in ${before.timezone}. ` +
          `Send existingEvents: "keep_clock" to keep the times as typed, or ` +
          `"keep_instant" to keep the moments and let the shown times change.`,
      );
    }

    const mode = body.existingEvents ?? 'keep_instant';
    const shifted = await this.prisma.$transaction(async (tx) => {
      await tx.tenants.update({
        where: { id: tenantId },
        data: { timezone: body.timezone },
      });
      return this.timeZoneChange.shiftExisting(tx, {
        scope,
        from: before.timezone,
        to: body.timezone,
        mode,
      });
    });

    // The resolver caches for a minute, which would make a saved change look
    // like it had not saved.
    this.communityTime.invalidate();
    await this.audit.log({
      userId: actor.id,
      action: 'community_timezone_changed',
      entityType: 'tenant',
      entityId: tenantId,
      metadata: { from: before.timezone, to: body.timezone, existingEvents: mode, eventsShifted: shifted },
    });
    return this.getCommunityTimeZone();
  }

  @Get('users')
  @Roles(UserRole.ADMIN, UserRole.MODERATOR)
  getUsers() {
    return this.adminService.getUsers();
  }

  @Post('users/:id/ban')
  @Roles(UserRole.ADMIN, UserRole.MODERATOR)
  @HttpCode(200)
  ban(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: User) {
    return this.adminService.banUser(id, actor.id, actor.role);
  }

  @Post('users/:id/ban/force')
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  forceBan(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: User) {
    return this.adminService.forceBanUser(id, actor.id);
  }

  @Post('users/:id/unban')
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  unban(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: User) {
    return this.adminService.unbanUser(id, actor.id);
  }

  @Delete('users/:id')
  @Roles(UserRole.ADMIN)
  @HttpCode(204)
  devDelete(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() actor: User,
  ) {
    return this.adminService.devDeleteUser(id, actor.id);
  }

  @Post('users/:id/role')
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  setRole(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: SetRoleDto,
    @CurrentUser() actor: User,
  ) {
    return this.adminService.setRole(id, actor.id, body.role);
  }

  @Post('users/:id/membership')
  @Roles(UserRole.ADMIN, UserRole.MODERATOR)
  @HttpCode(200)
  setMembership(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: SetMembershipDto,
    @CurrentUser() actor: User,
  ) {
    return this.adminService.setMembership(id, actor.id, body.hasMembership, body.membershipExpiresAt);
  }

  @Get('users/:id/email-suppressed')
  @Roles(UserRole.ADMIN)
  async getEmailSuppressed(@Param('id', ParseIntPipe) id: number) {
    const suppressed = await this.adminService.isEmailSuppressed(id);
    return { suppressed };
  }

  @Post('users/:id/suppress')
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  suppressEmail(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: User) {
    return this.adminService.suppressUserEmail(id, actor.id);
  }

  @Delete('users/:id/suppress')
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  liftSuppression(@Param('id', ParseIntPipe) id: number, @CurrentUser() actor: User) {
    return this.adminService.liftEmailSuppression(id, actor.id);
  }

  @Get('audit')
  @Roles(UserRole.ADMIN)
  getAuditLog(
    @Query('action') action?: string,
    @Query('userId') userId?: string,
    @Query('userSearch') userSearch?: string,
    @Query('entityType') entityType?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const filter: AuditLogFilter = {
      action: action || undefined,
      userId: userId ? parseInt(userId, 10) : undefined,
      userSearch: userSearch || undefined,
      entityType: entityType || undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 50,
    };
    return this.adminService.getAuditLog(filter);
  }

  @Get('invites/lineage')
  @Roles(UserRole.ADMIN)
  getInviteLineage() {
    return this.adminService.getInviteLineage();
  }

  /**
   * The email log (v2-31).
   *
   * Was `email/queue` returning a bare array capped at 100 rows. Renamed
   * because the name was the bug: it is the record of what this community has
   * *sent*, not only of what is waiting, and the cap meant "did this member get
   * their invite" stopped being answerable after a day or two of real volume.
   *
   * One route rather than a log route beside a queue route — pending and failed
   * mail is this same table filtered by status, and two endpoints over one table
   * is how the two drift.
   */
  @Get('email/log')
  @Roles(UserRole.ADMIN)
  getEmailLog(@Query() query: EmailLogQueryDto) {
    return this.emailService.getLog(query);
  }

  /**
   * This community's **inbound** mail (v2-34) — the other half of the log.
   *
   * `requireTenantId` rather than a filter the service might forget, because
   * `inbound_emails` is a global model: the scoping extension injects nothing,
   * so a read with no predicate returns every community's mail. The id is
   * passed as a required argument to `listForTenant`, which cannot be called
   * without one — see that service's class comment for why there is no single
   * `list()` that could be called either way by accident.
   *
   * A community never sees a row that resolved to no community either. That is
   * not an oversight: such a message may name a *different* community's
   * address, which is the customer list v2-32 is careful never to disclose, and
   * those rows are the operator's view (`/system/email/inbound`).
   */
  @Get('email/inbound')
  @Roles(UserRole.ADMIN)
  getInboundLog(@Query() query: InboundEmailLogQueryDto) {
    return this.inboundLog.listForTenant(requireTenantId('inbound email log'), query);
  }

  /**
   * One inbound message's stored body, for this community only.
   *
   * Takes the tenant id exactly as the list does, so the detail view cannot
   * become the hole in the isolation the list closed — fetching row 9 by id is
   * otherwise the obvious way to read another community's mail.
   */
  @Get('email/inbound/:id')
  @Roles(UserRole.ADMIN)
  async getInboundBody(@Param('id', ParseIntPipe) id: number) {
    const body = await this.inboundLog.getBody(id, requireTenantId('inbound email log'));
    if (!body) throw new NotFoundException('No such inbound message');
    return body;
  }

  /**
   * One message's stored content, fetched when a row is expanded.
   *
   * Separate from the list because `html_body` is LongText: sending it with
   * every row made the response grow with the community's mail rather than with
   * the page.
   */
  /**
   * Forgets this community's email-log review history.
   *
   * There has to be a way to reset it: the figures are evidence for a retention
   * decision, and counts accumulated while somebody was poking at a new screen
   * are not evidence about how it gets used.
   */
  /**
   * Runs the body-retention sweep now, rather than at 04:00 UTC.
   *
   * The migration that added the column cleared nothing -- it could not, since
   * clearing is a policy and not a schema change -- so a deployment upgrading
   * into this carries every old body until the first nightly run. This is the
   * button for not waiting, and it is also the only way to see the sweep work
   * without ageing rows by hand.
   *
   * Scoped like every other read here, so it clears this community's mail and
   * nobody else's -- unlike the cron, which deliberately sweeps all of them.
   */
  @Post('email/log/prune')
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  async pruneEmailBodies(): Promise<{ cleared: number }> {
    return { cleared: await this.emailService.clearOldBodies() };
  }

  @Delete('email/log/usage')
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  async clearEmailLogUsage(): Promise<{ cleared: number }> {
    return { cleared: await this.emailService.clearLogUsage() };
  }

  // Declared AFTER the usage route above: `:id` would otherwise match the
  // literal "usage" and ParseIntPipe would 400 on it.
  @Get('email/log/:id')
  @Roles(UserRole.ADMIN)
  async getEmailLogEntry(@Param('id', ParseIntPipe) id: number) {
    const entry = await this.emailService.getLogEntry(id);
    if (!entry) throw new NotFoundException('No such message');
    return entry;
  }

  // Both endpoints answer through toEmailConfigView, which drops the two API
  // keys in favour of booleans. v2-7 encrypts them at rest, and the extension
  // decrypts on read -- so without this the screen would fetch an operator's
  // Brevo key in plaintext on every load, which is the exact exposure the
  // column encryption exists to close.
  // Per-community as of v2-9: `findFirst` with no `where`, so the extension
  // supplies the tenant. It was `findUnique({ id: 1 })` against a single global
  // row, which meant this screen edited every community's sending credentials
  // from whichever community's host the admin happened to be on.
  // Answers for a community with no row too, rather than null. The screen
  // renders nothing without a config, so returning null left a community that
  // had never configured email staring at a spinner on the very screen that
  // creates the row. The row is still written on first save -- a GET does not
  // write.
  @Get('email/config')
  @Roles(UserRole.ADMIN)
  async getEmailConfig(): Promise<EmailConfigView> {
    const config = await this.prisma.email_provider_config.findFirst();
    // requireTenantId rather than the request object, for the same reason raw
    // SQL and the app_config upserts use it: it throws where there is no tenant
    // instead of inventing one.
    const tenantId = requireTenantId('email config read');
    return effectiveEmailConfigView(
      config,
      tenantId,
      this.quotaTimeZone(),
      await this.tenantResolution.isOnDeploymentDomain(tenantId),
    );
  }

  /**
   * When this community's sending day starts and ends, and what Brevo says is
   * left of it.
   *
   * Separate from the config endpoint because it calls out to Brevo. The screen
   * renders without it and fills it in when it arrives, so an unreachable
   * provider costs a line of the page rather than the page.
   */
  @Get('email/quota-window')
  @Roles(UserRole.ADMIN)
  async getEmailQuotaWindow(): Promise<EmailQuotaWindowView> {
    const { timeZone } = resolveQuotaTimeZone(this.config.get<string>('EMAIL_QUOTA_TIMEZONE'));
    const windowStartedAt = quotaDayStart(new Date(), timeZone);
    // Twenty-six hours past the start always lands inside the next day, which
    // a flat +24h does not: a spring-forward day is 23 hours long and an
    // autumn one 25.
    const windowEndsAt = quotaDayStart(
      new Date(windowStartedAt.getTime() + 26 * 60 * 60 * 1000),
      timeZone,
    );

    const quota = await this.brevo.getAccountQuota();
    return {
      timeZone,
      windowStartedAt: windowStartedAt.toISOString(),
      windowEndsAt: windowEndsAt.toISOString(),
      // Only a daily allowance is something to hold sending against. A prepaid
      // balance is reported as a plan name and no number rather than as a
      // number that means something else.
      providerRemaining: quota?.isDailyAllowance ? quota.remaining : null,
      providerPlan: quota?.planType ?? null,
      providerAccountId: quota?.organizationId ?? null,
      providerCheckedAt: quota ? new Date(quota.fetchedAt).toISOString() : null,
    };
  }

  @Patch('email/config')
  @Roles(UserRole.ADMIN)
  async updateEmailConfig(@Body() body: UpdateEmailConfigDto): Promise<EmailConfigView | undefined> {
    const config = await this.prisma.email_provider_config.findFirst();

    // Created on first save rather than returning silently (v2-9). The row used
    // to exist for everyone because seed.ts wrote the one global copy; now it
    // belongs to a community, and a community that has never sent mail has
    // none. Making the admin screen depend on the dispatcher having run first
    // -- which is how the row appeared before -- would mean the settings page
    // silently discarded the first save.
    if (!config) {
      const created = await this.prisma.email_provider_config.create({
        data: { ...newEmailProviderConfig(), ...body },
      });
      return toEmailConfigView(
        rollForwardWindow(created, this.quotaTimeZone()),
        await this.mayUseDeploymentCredentials(),
      );
    }
    // Patch from the DTO rather than mutating the loaded row and saving it
    // back, so only the fields the request actually sent are written. That is
    // also what lets the client leave a key alone: an omitted key is undefined
    // and untouched, an explicit null clears it.
    const keyChanged = body.brevoApiKey !== undefined && body.brevoApiKey !== config.brevoApiKey;
    // The same test for the overflow provider. Only the stamp is shared logic:
    // replacing a Resend key triggers no webhook re-registration and no
    // self-test reset, because neither exists for it yet (v2-77).
    const resendKeyChanged =
      body.resendApiKey !== undefined && body.resendApiKey !== config.resendApiKey;
    const updated = await this.prisma.email_provider_config.update({
      where: { id: config.id },
      data: {
        ...body,
        ...(keyChanged ? { brevoApiKeySetAt: new Date() } : {}),
        ...(resendKeyChanged ? { resendApiKeySetAt: new Date() } : {}),
      },
    });

    // A changed key may belong to a different Brevo account, where the webhook
    // this community registered does not exist -- so the webhook is re-created
    // with a fresh token rather than left pointing into an account we no longer
    // have a key for. Deliberately not awaited for its success: registration
    // failing must not fail the save that triggered it, or a Brevo outage would
    // stop an operator fixing their own credentials. The outcome is recorded on
    // the row and shown on the screen.
    if (keyChanged) {
      // **A passing self-test against a replaced key is a lie** (v2-48). The
      // new key may belong to a different Brevo account, with its own sender
      // verification and its own template library — three of the five legs the
      // test covers, re-pointed at something nothing has ever exercised. Reset
      // here, in the branch that already exists for exactly this reason.
      await this.selfTest.resetForKeyChange();
      await this.brevoWebhook.register({ newToken: true });
      const refreshed = await this.prisma.email_provider_config.findFirst();
      if (refreshed) {
        return toEmailConfigView(
          rollForwardWindow(refreshed, this.quotaTimeZone()),
          await this.mayUseDeploymentCredentials(),
        );
      }
    }

    return toEmailConfigView(
      rollForwardWindow(updated, this.quotaTimeZone()),
      await this.mayUseDeploymentCredentials(),
    );
  }

  /**
   * Prove this community's whole mail and calendar chain, without mailing a
   * member (v2-48).
   *
   * **The address is the acting admin's, taken from the session**, and there is
   * no body on this route at all — no DTO, no field, nothing to validate. That
   * is the feature's shape rather than an omission: a route that accepted an
   * address and sent a real calendar invite to it would be a send tool, and
   * this is a diagnostic. Whoever can press the button gets the mail.
   *
   * Rate-limited hard, because each press is a real provider send and a real
   * entry on somebody's calendar. Three an hour is enough to retry after
   * fixing a credential and far short of anything that would spend an
   * allowance — Brevo's busiest day ever recorded on this deployment was 27
   * messages against 300 (Rob, 2026-11-14).
   */
  @Post('email/selftest')
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  @Throttle({ default: { limit: 3, ttl: 3_600_000 } })
  async sendEmailSelfTest(@CurrentUser() actor: User): Promise<EmailConfigView> {
    const config = await this.selfTest.run({
      id: actor.id,
      email: actor.email,
      fullName: actor.fullName,
    });
    return toEmailConfigView(
      rollForwardWindow(config, this.quotaTimeZone()),
      await this.mayUseDeploymentCredentials(),
    );
  }

  /**
   * Whether this community may fall back to the deployment's provider account
   * (v2-12). Asked on every write path too, not just the read, so the screen
   * that comes back from a save says the same thing as the one loaded fresh.
   */
  private mayUseDeploymentCredentials(): Promise<boolean> {
    return this.tenantResolution.isOnDeploymentDomain(
      requireTenantId('email config fallback check'),
    );
  }

  /**
   * The configured quota zone. Resolved per call rather than cached in a field
   * because this controller is request-scoped in neither direction and the
   * lookup is a string compare against a validated name -- see quota-day.ts.
   */
  private quotaTimeZone(): string {
    return resolveQuotaTimeZone(this.config.get<string>('EMAIL_QUOTA_TIMEZONE')).timeZone;
  }

  /**
   * Registers (or re-registers) this community's Brevo webhook.
   *
   * The manual path for the automatic one above: a retry after a failure, or a
   * first registration for a community whose key was set before this existed.
   */
  @Post('email/webhook/register')
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  registerBrevoWebhook(): Promise<{ ok: boolean; error?: string }> {
    return this.brevoWebhook.register({ newToken: true });
  }

  /**
   * Drains this community's queue -- and, when there is nothing to drain,
   * still refreshes what Brevo says is left.
   *
   * The dispatcher only enters its per-tenant block for a community with mail
   * waiting, so a flush with an empty queue used to do nothing whatsoever, not
   * even update the numbers on the screen that just called it. Since the button
   * is the obvious thing to press when you want the page to tell you something
   * current, it now always at least does that.
   */
  @Post('email/flush')
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  async flushQueue() {
    await this.brevo.invalidateAccountQuota();
    await this.emailDispatcher.dispatchPending();
    return { ok: true };
  }

  @Post('email/retry-failed')
  @Roles(UserRole.ADMIN)
  @HttpCode(200)
  async retryFailed() {
    // Both numbers go to the screen (v2-63). `retried` is failures given
    // another run; `released` is messages that were blocked because no provider
    // was permitted and are now queued again. The second is the one an operator
    // who has just enabled a provider is looking for.
    return this.emailService.retryFailed();
  }

  @Delete('email/:id')
  @Roles(UserRole.ADMIN)
  cancelEmail(@Param('id', ParseIntPipe) id: number) {
    return this.emailService.cancelEmail(id);
  }
}
