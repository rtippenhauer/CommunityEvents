import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuthFlowError } from '../../common/errors/auth-flow.error';
import { randomBytes } from 'crypto';
import type { Prisma, invites as Invite, users as User } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { InviteFlavor, InviteType, UserStatus } from '../../database/enums';
import { CreateInviteDto } from './dto/create-invite.dto';
import { EmailService } from '../email/email.service';
import { EmailCategory, EmailTemplate } from '../email/email.constants';
import { AppConfigService } from '../app-config/app-config.service';
import { ConfigService } from '@nestjs/config';
import { computeRsvpCutoffAt, isPastRsvpCutoff } from '../../common/utils/rsvp-cutoff.util';
import { onColorFor } from '../../common/utils/color.util';
import { toDateString, toTimeString } from '../../common/utils/prisma-date.util';
import { toPublicUser } from '../../common/utils/public-user.util';
import { TenantResolutionService } from '../../common/tenant/tenant-resolution.service';
import { isElevatedRole } from '../../common/utils/roles.util';

const EVENT_INVITE_MAX_USES = 10;

// The event shape findByToken attaches, spelled out so callers keep the same
// typed access to location/photos they had through the entity relation.
type EventForInvite = Prisma.eventsGetPayload<{
  include: { location: { include: { photos: true } } };
}>;

/**
 * Whether an invitation is spent, i.e. nothing is left to revoke.
 *
 * `redeemedAt` alone is not the question. A link invitation may allow several
 * uses, and one redeemed twice out of ten is still live -- revoking it is
 * exactly what stops the remaining eight. Only a single-use invitation is
 * finished the moment it is accepted.
 *
 * This mirrors the "Used" chip on the admin screen, which already drew the
 * line here. The two definitions were written separately and disagreed, which
 * is how a used invitation came to offer a Revoke button.
 */
function isSpent(invite: { redeemedAt: Date | null; maxUses: number | null }): boolean {
  return Boolean(invite.redeemedAt) && invite.maxUses === 1;
}

@Injectable()
export class InvitesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly emailService: EmailService,
    private readonly config: ConfigService,
    private readonly appConfig: AppConfigService,
    private readonly tenantResolution: TenantResolutionService,
  ) {}

  async create(dto: CreateInviteDto, creator: User): Promise<Invite> {
    if (dto.type === InviteType.MEMBER && !dto.boundToEmail) {
      throw new BadRequestException('Member invites require boundToEmail');
    }
    // `campaign_facebook` survives v2-24 and its group picker does not.
    //
    // The *type* is attribution -- it is what `users.invite_source` records
    // about where a member came from -- and the group id was a reference into
    // `facebook_group_config`, a table built for automated group posting that
    // Meta's API already blocks. The picker became a city picker; the
    // requirement that used to be "name a group" is simply gone, because there
    // is nothing left for the answer to point at.

    if (dto.type === InviteType.MEMBER && dto.boundToEmail) {
      const existingMember = await this.prisma.users.findFirst({
        where: { email: dto.boundToEmail.toLowerCase(), status: { not: UserStatus.DELETED } },
      });
      if (existingMember) {
        throw new BadRequestException('already_a_member');
      }

      // redeemedAt: undefined is carried over verbatim -- in TypeORM that
      // meant "do not filter on this column", not "is null", and Prisma reads
      // undefined the same way. Changing it to null here would narrow the
      // duplicate check and is a behaviour change, not a translation.
      const existing = await this.prisma.invites.findFirst({
        where: {
          boundToEmail: dto.boundToEmail.toLowerCase(),
          type: InviteType.MEMBER,
          isRevoked: false,
          redeemedAt: undefined,
        },
      });
      if (existing && existing.expiresAt > new Date()) {
        throw new BadRequestException('invite_already_exists');
      }
    }

    const expiresAt = new Date();
    if (dto.type === InviteType.MEMBER) {
      // Elapsed hours, not wall-clock hours. `setHours(getHours() + 48)` walks
      // the local hour field, so across a DST boundary "48 hours" becomes 47 or
      // 49 real ones -- the member's link outlives or undercuts the window the
      // email promises them. `setDate` below is left alone deliberately: an
      // expiry in *days* is a calendar duration, and the same time of day N
      // days later is what "expires in 30 days" means to a reader.
      expiresAt.setTime(expiresAt.getTime() + 48 * 60 * 60 * 1000);
    } else if (dto.noExpiry) {
      expiresAt.setFullYear(2099);
    } else {
      expiresAt.setDate(expiresAt.getDate() + (dto.expiryDays ?? 30));
    }

    const saved = await this.prisma.invites.create({
      data: {
        token: randomBytes(32).toString('hex'),
        type: dto.type,
        createdBy: creator.id,
        cityId: dto.cityId ?? null,
        boundToEmail: dto.boundToEmail ? dto.boundToEmail.toLowerCase() : null,
        boundToName: dto.boundToName ?? null,
        expiresAt,
        maxUses: dto.type === InviteType.MEMBER ? 1 : (dto.maxUses ?? null),
      },
    });

    if (dto.type === InviteType.MEMBER && dto.boundToEmail) {
      await this.sendMemberInviteEmail(saved, creator);
    }

    return saved;
  }

  /**
   * Composes and queues the invitation email for a bound member invite.
   *
   * **Extracted from `create` so it can be sent a second time** (v2-64). It
   * takes the saved row rather than the DTO, which is what makes a re-send
   * possible at all: every value in the message that identifies the invitation
   * comes from the row, so the link it builds is the link the first attempt
   * built. Nothing here mints a token or moves an expiry.
   */
  private async sendMemberInviteEmail(invite: Invite, creator: User): Promise<void> {
    if (!invite.boundToEmail) return;

    // The invite's own tenant. `invites` is scoped, so a link to another
    // community's host cannot find the token and the invite reads as invalid.
    const appUrl = await this.tenantResolution.baseUrlFor(invite.tenantId);
    const brandName = await this.appConfig.getSiteSetting('brand_name');
    // The line under the invitation is the community's own tagline, the one
    // it edits in Site Settings. It used to be a hardcoded "people who love
    // good food and great company" — true of DinnerBears, an assertion about
    // a stranger's community anywhere else.
    const tagline = (await this.appConfig.getSiteSetting('brand_tagline')).trim();
    // The button used to be a hardcoded #1e4d8c, a blue belonging to no
    // community at all (v2-10).
    const primary = await this.appConfig.getSiteSetting('theme_color_primary');
    const onPrimary = onColorFor(primary);
    const inviteUrl = `${appUrl}/login?token=${invite.token}`;
    const inviterName = creator.fullName || `A ${brandName} member`;

    // **The copy says when the link expires, and it is computed from the row**
    // (v2-64). It was a hardcoded "expires in 48 hours", which is true of a
    // first send and a lie on a re-send made a day later -- the expiry does not
    // move, so the sentence has to.
    //
    // **Nearest hour, not up and not down.** Rounding up turns a freshly
    // created invite's 5h 59m 59s into "6 hours", but also turns an even 6
    // hours into 7 -- promising time that does not exist. Rounding down reads
    // "47 hours" on a first send, where the window is 48 and the old copy said
    // so. Nearest is right on both, and a floor of 1 keeps the sentence sane in
    // the last minutes rather than saying "expires in 0 hours", which reads as
    // already dead when the link still works.
    const hoursLeft = Math.max(
      1,
      Math.round((invite.expiresAt.getTime() - Date.now()) / (60 * 60 * 1000)),
    );
    const expiryLine =
      hoursLeft === 1 ? 'This link expires within the hour' : `This link expires in ${hoursLeft} hours`;

    await this.emailService.queue({
      toEmail: invite.boundToEmail,
      toName: invite.boundToName ?? undefined,
      subject: `${inviterName} invited you to ${brandName}!`,
      category: EmailCategory.INVITE,
      templateId: EmailTemplate.INVITE,
      templateParams: {
        inviter_name: inviterName,
        invite_url: inviteUrl,
        invitee_name: invite.boundToName ?? invite.boundToEmail,
        brand_name: brandName,
        brand_tagline: tagline,
      },
      htmlBody: `
          <h2>You're invited to ${brandName}!</h2>
          <p><strong>${inviterName}</strong> has invited you to join ${brandName}.</p>
          ${tagline ? `<p style="color:#666">${tagline}</p>` : ''}
          <p><a href="${inviteUrl}" style="background:${primary};color:${onPrimary};padding:12px 24px;border-radius:6px;text-decoration:none;display:inline-block;margin:16px 0">Accept Invite</a></p>
          <p style="color:#888;font-size:0.85em">${expiryLine} and can only be used by this email address.</p>
        `,
    });
  }

  /**
   * Sends the invitation again, on the same token (v2-64).
   *
   * **The duplicate guard in `create` has no release valve, and that was the
   * defect.** A second invitation to an address that already has a live one is
   * refused, correctly -- an admin pressing a button twice should not send two.
   * But when the first send failed for a reason outside the invitation, which
   * is exactly what happened on the day of the cutover (the provider was off,
   * so the mail sat at `blocked`), there was no way to try again either. The
   * only route forward was to revoke the row so the guard stopped matching and
   * ask somebody to create the whole thing from scratch.
   *
   * **It re-queues; it does not re-issue.** The token is untouched, so a link
   * already in somebody's inbox keeps working and the two copies are the same
   * invitation rather than a race between two. That is also why this cannot
   * extend the expiry: a member holding the first mail would find their link
   * dead while a later copy of the same invitation still worked, and nothing
   * would explain the difference. The 48 hours are counted from when the
   * invitation was created, which is what the invitation says.
   *
   * Returns the row so the caller can show the unchanged expiry rather than
   * implying it moved.
   */
  async resend(id: number, actor: User): Promise<Invite> {
    const invite = await this.prisma.invites.findUnique({ where: { id } });
    if (!invite) throw new NotFoundException('Invite not found');

    // An admin may re-send anybody's; a member only their own, matching
    // `revoke` and `revokeOwn`.
    if (!isElevatedRole(actor.role) && invite.createdBy !== actor.id) {
      throw new ForbiddenException('Not your invite');
    }

    if (invite.type !== InviteType.MEMBER || !invite.boundToEmail) {
      // A link invite has no address to send to. It is shared by whoever holds
      // it, which is why it has no email in the first place.
      throw new BadRequestException('Only an emailed member invitation can be re-sent');
    }
    if (invite.isRevoked) throw new BadRequestException('This invite has been revoked');
    if (invite.redeemedAt) throw new BadRequestException('Invite has already been accepted');
    if (invite.expiresAt <= new Date()) {
      // Deliberately not re-sending an expired invitation rather than quietly
      // extending it. The recipient would get a link that fails, and the fix is
      // a new invitation -- which the duplicate guard now permits, because an
      // expired row does not match it (`create` requires `expiresAt > now`).
      throw new BadRequestException('This invite has expired — create a new one instead');
    }

    // The inviter named in the message stays the original one. The person
    // pressing the button is re-sending somebody else's invitation, not issuing
    // their own, and the recipient knows the first name rather than this one.
    const creator = await this.prisma.users.findUnique({ where: { id: invite.createdBy } });
    if (!creator) throw new BadRequestException('The member who created this invitation no longer exists');

    await this.sendMemberInviteEmail(invite, creator);
    return invite;
  }

  async validate(token: string, email?: string): Promise<Invite> {
    const invite = await this.prisma.invites.findUnique({ where: { token } });

    if (!invite) throw new NotFoundException('Invalid invite link');
    if (invite.isRevoked) throw new BadRequestException('This invite has been revoked');
    if (invite.expiresAt < new Date()) throw new BadRequestException('This invite has expired');
    if (invite.maxUses !== null && invite.useCount >= invite.maxUses) {
      throw new BadRequestException('This invite has already been used');
    }
    if (invite.boundToEmail && email && invite.boundToEmail.toLowerCase() !== email.toLowerCase()) {
      throw new AuthFlowError('invite_email_mismatch', invite.boundToEmail);
    }

    return invite;
  }

  /**
   * Spends one use of an invite, atomically.
   *
   * This was a read-modify-write and said so: the count was computed from the
   * row the caller had already loaded, so two redemptions that both read
   * `useCount: 9` against `maxUses: 10` both wrote 10 and both succeeded —
   * eleven people through a ten-use invite, with the stored count showing ten
   * and nothing to indicate otherwise. The old comment called it "a behaviour
   * change that belongs with tests", which is correct and is what this is.
   * Flagged again by review, 2026-10-02.
   *
   * **The gate is the `where`, not the arithmetic.** A single
   * `UPDATE ... SET use_count = use_count + 1 WHERE id = ? AND (max_uses IS NULL
   * OR use_count < max_uses)` is decided by the database under a row lock, so
   * concurrent redemptions serialise and the one that would have exceeded the
   * cap matches nothing. `count === 0` is therefore "somebody else took the last
   * use", which is a refusal rather than a failure.
   *
   * The caller has already validated the invite (`validate`), so this is the
   * second, narrower check that the earlier one cannot make — the window between
   * validating and spending is exactly where the race lived.
   */
  async redeem(invite: Invite, user: User): Promise<void> {
    const { count } = await this.prisma.invites.updateMany({
      where: {
        id: invite.id,
        isRevoked: false,
        // An unlimited invite has `maxUses: null` and is never exhausted.
        OR: [{ maxUses: null }, { useCount: { lt: invite.maxUses ?? undefined } }],
      },
      data: { useCount: { increment: 1 } },
    });

    if (count === 0) {
      throw new BadRequestException('invite_exhausted');
    }

    // Read back rather than computed, because the value this depends on is the
    // one the database arrived at, not the one this request last saw. Under
    // contention those differ, which is the whole reason the increment above is
    // atomic -- deriving `exhausted` from the stale read would reintroduce the
    // bug one line further down.
    const fresh = await this.prisma.invites.findUnique({
      where: { id: invite.id },
      select: { useCount: true, maxUses: true, redeemedAt: true },
    });
    const exhausted =
      fresh !== null && fresh.maxUses !== null && fresh.useCount >= fresh.maxUses;

    // `redeemedAt` records who spent the final use. Guarded on it still being
    // null so two redemptions landing together cannot overwrite each other's
    // attribution.
    if (exhausted && fresh.redeemedAt === null) {
      await this.prisma.invites.updateMany({
        where: { id: invite.id, redeemedAt: null },
        data: { redeemedBy: user.id, redeemedAt: new Date() },
      });
    }
  }

  /**
   * Revoke somebody else's invitation (admin).
   *
   * Guarded the same way as `revokeOwn`, which it was not: this took an id and
   * wrote `is_revoked` with no checks at all. Revoking a redeemed invitation is
   * the one that matters -- the member has already joined, so it cancels
   * nothing and only relabels a row in the log as "Revoked", which reads as
   * though their access had been withdrawn. Removing a member is a different
   * action on a different screen.
   *
   * The missing existence check mattered too: `update()` by id throws P2025
   * when the row is gone, and a 500 is the wrong answer for an invitation
   * somebody else just deleted.
   */
  async revoke(id: number): Promise<void> {
    const invite = await this.prisma.invites.findUnique({ where: { id } });
    if (!invite) throw new NotFoundException('Invite not found');
    if (isSpent(invite)) throw new BadRequestException('Invite has already been accepted');
    await this.prisma.invites.update({ where: { id }, data: { isRevoked: true } });
  }

  async revokeOwn(id: number, userId: number): Promise<void> {
    const invite = await this.prisma.invites.findUnique({ where: { id } });
    if (!invite) throw new NotFoundException('Invite not found');
    if (invite.createdBy !== userId) throw new ForbiddenException('Not your invite');
    if (invite.redeemedAt) throw new BadRequestException('Invite has already been accepted');
    await this.prisma.invites.update({ where: { id }, data: { isRevoked: true } });
  }

  findAll(): Promise<Invite[]> {
    return this.prisma.invites.findMany({ orderBy: { createdAt: 'desc' } });
  }

  findByCreator(userId: number): Promise<Invite[]> {
    return this.prisma.invites.findMany({
      where: { createdBy: userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createEventInvite(
    eventId: number,
    flavor: InviteFlavor,
    creator: User,
  ): Promise<Invite> {
    const event = await this.prisma.events.findUnique({ where: { id: eventId } });
    if (!event) throw new NotFoundException(`Event ${eventId} not found`);

    // Refused past the cutoff rather than created and handed back (Rob,
    // 2026-12-06, confirming it through Muse). `expiresAt` below IS the RSVP
    // cutoff, so after that moment this does not make a weak invitation, it
    // makes one that is already expired -- and the caller got a 201, a token
    // and a URL for it. Muse posts that URL to a Facebook event, a member
    // clicks it, and the failure surfaces to the one person who cannot act
    // on it. The useful end state was always "nobody joins past the cutoff";
    // the only thing wrong was saying success for work that produced nothing.
    const eventDate = toDateString(event.eventDate);
    const eventTime = toTimeString(event.eventTime);
    if (isPastRsvpCutoff(eventDate, eventTime)) {
      throw new BadRequestException(
        'RSVPs for this event have closed, so an invitation to it would already be expired.',
      );
    }

    return this.prisma.invites.create({
      data: {
        token: randomBytes(32).toString('hex'),
        type: InviteType.EVENT_INVITE,
        createdBy: creator.id,
        eventId,
        inviteFlavor: flavor,
        // event_date/event_time are DATE/TIME columns the entity typed as
        // strings; Prisma returns Dates, so they are formatted back before
        // reaching the cutoff helper, which parses them as wall-clock strings.
        expiresAt: computeRsvpCutoffAt(eventDate, eventTime),
        maxUses: EVENT_INVITE_MAX_USES,
      },
    });
  }

  async findByEvent(eventId: number): Promise<Invite[]> {
    const invites = await this.prisma.invites.findMany({
      where: { eventId, type: InviteType.EVENT_INVITE },
      include: { creator: true },
      orderBy: { createdAt: 'desc' },
    });
    return invites.map((i) => Object.assign(i, { creator: toPublicUser(i.creator) }));
  }

  async findByToken(token: string): Promise<(Invite & { event: EventForInvite | null }) | null> {
    const invite = await this.prisma.invites.findUnique({ where: { token } });
    if (!invite) return null;

    // invites.event_id has no foreign key in the database, so introspection
    // produced no relation to include -- the TypeORM entity declared a
    // @ManyToOne that the schema never actually enforced. The event is
    // therefore fetched separately and attached under the same key, so the
    // response shape is unchanged.
    if (invite.eventId === null) return Object.assign(invite, { event: null });

    const event = await this.prisma.events.findUnique({
      where: { id: invite.eventId },
      include: {
        // Keep photos[0] ("the cover photo") consistent with
        // events.service.ts's ordering.
        location: { include: { photos: { orderBy: { id: 'asc' } } } },
      },
    });
    return Object.assign(invite, { event });
  }
}
