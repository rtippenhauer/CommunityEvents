import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, truncateAllTables, resetThrottler } from './utils/test-app';
import { seedCity, seedUser, loginAs } from './utils/seed';
import { PrismaService } from '../src/database/prisma/prisma.service';
import { EmailService } from '../src/modules/email/email.service';
import { BrevoService } from '../src/modules/email/brevo.service';
import { ResendService } from '../src/modules/email/resend.service';
import { EmailCategory } from '../src/modules/email/email.constants';
import { EmailProvider, EmailQueueStatus, UserRole } from '../src/database/enums';
import { runWithTenant } from '../src/common/tenant/tenant-store';
import { TEST_TENANT_ID } from './setup-env';
import type { cities as City, users as User } from '@prisma/client';

const inTenant = <T>(fn: () => Promise<T>): Promise<T> =>
  runWithTenant(TEST_TENANT_ID, async () => await fn());

/**
 * The email provider toggles actually control sending (v2-56, v2-63, v2-64,
 * v2-65).
 *
 * All four items are one defect seen from four sides, which is why they are
 * tested together. On the night of the DinnerBears cutover the provider was
 * switched off, and: the immediate path kept sending through it anyway; the
 * setup check reported "mail works both ways" while an invitation sat at
 * `blocked`; the retry button ignored every blocked message; and the only way
 * to get that invitation out was to revoke it and ask somebody to create a new
 * one. Fixing any one of them in isolation leaves the operator in the same
 * place.
 */
describe('Email provider controls (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let server: Parameters<typeof request>[0];
  let email: EmailService;

  let city: City;
  let admin: User;
  let adminCookie: string;

  /** What each provider was asked to send, so a wrong provider is visible. */
  let viaBrevo: string[];
  let viaResend: string[];
  /** Attachment names the overflow provider was handed, for the `.ics` case. */
  let resendAttachments: string[][];

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    server = app.getHttpServer();
    email = app.get(EmailService);

    // Both providers are stubbed. These tests are about which one is chosen and
    // what is written down, never about reaching anybody -- and an unstubbed
    // provider would make a wrong choice look like a network failure.
    const brevo = app.get(BrevoService);
    (brevo as unknown as { send: (d: { toEmail: string }) => Promise<{ messageId: string }> }).send =
      async (d) => {
        viaBrevo.push(d.toEmail);
        return { messageId: 'brevo-test-id' };
      };
    (brevo as unknown as { invalidateAccountQuota: () => Promise<void> }).invalidateAccountQuota =
      async () => {};

    const resend = app.get(ResendService);
    (resend as unknown as {
      send: (d: { toEmail: string; attachments?: { name: string }[] }) => Promise<void>;
    }).send = async (d) => {
      viaResend.push(d.toEmail);
      resendAttachments.push((d.attachments ?? []).map((a) => a.name));
    };
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await truncateAllTables(prisma);
    resetThrottler(app);
    viaBrevo = [];
    viaResend = [];
    resendAttachments = [];
    city = await seedCity(prisma);
    admin = await seedUser(prisma, city.id, { role: UserRole.ADMIN, email: 'admin@example.test' });
    adminCookie = await loginAs(app, admin);
  });

  /** A provider config row for this community, in whatever state is wanted. */
  async function setProviders(state: {
    brevoEnabled?: boolean;
    resendOverflowEnabled?: boolean;
    resendApiKey?: string | null;
    resendFromEmail?: string | null;
  }): Promise<void> {
    await inTenant(async () => {
      await prisma.email_provider_config.create({
        data: {
          brevoEnabled: state.brevoEnabled ?? true,
          resendOverflowEnabled: state.resendOverflowEnabled ?? false,
          resendApiKey: state.resendApiKey ?? null,
          resendFromEmail: state.resendFromEmail ?? null,
          brevoDailyLimit: 300,
          resendDailyLimit: 1000,
          brevoSentToday: 0,
          resendSentToday: 0,
          lastResetDate: new Date(),
        },
      });
    });
  }

  const sendOne = (toEmail: string, attachments?: { content: string; name: string }[]) =>
    inTenant(() =>
      email.sendNow({
        category: EmailCategory.OTHER,
        toEmail,
        subject: 'Immediate send',
        htmlBody: '<p>hello</p>',
        ...(attachments ? { attachments } : {}),
      }),
    );

  describe('v2-56 — the immediate path honours the toggle', () => {
    it('sends through Brevo when Brevo is on, as it always did', async () => {
      await setProviders({ brevoEnabled: true });

      await sendOne('on@example.test');

      expect(viaBrevo).toEqual(['on@example.test']);
      expect(viaResend).toEqual([]);

      const row = await inTenant(() => prisma.email_queue.findFirst());
      expect(row?.status).toBe(EmailQueueStatus.SENT);
      expect(row?.provider).toBe(EmailProvider.BREVO);
    });

    it('does NOT send through Brevo when Brevo is switched off', async () => {
      await setProviders({ brevoEnabled: false });

      await sendOne('off@example.test');

      // The whole item in one assertion. This passed a disabled provider's key
      // straight to Brevo before, and the email log said `brevo` beside it
      // while the screen above showed the provider as off.
      expect(viaBrevo).toEqual([]);
    });

    it('queues the message instead, so a password reset is not simply lost', async () => {
      await setProviders({ brevoEnabled: false });

      await sendOne('queued@example.test');

      const row = await inTenant(() => prisma.email_queue.findFirst());
      // PENDING, not SENT: the dispatcher will mark it `blocked` with its own
      // reason on the next sweep, and it goes out when the toggle comes back on.
      expect(row?.status).toBe(EmailQueueStatus.PENDING);
      expect(row?.toEmail).toBe('queued@example.test');
    });

    it('falls through to Resend when Brevo is off and overflow is configured', async () => {
      await setProviders({
        brevoEnabled: false,
        resendOverflowEnabled: true,
        resendApiKey: 'resend-key',
        resendFromEmail: 'noreply@example.test',
      });

      await sendOne('overflow@example.test');

      expect(viaBrevo).toEqual([]);
      expect(viaResend).toEqual(['overflow@example.test']);

      const row = await inTenant(() => prisma.email_queue.findFirst());
      expect(row?.status).toBe(EmailQueueStatus.SENT);
      // `GMAIL` is the enum's name for Resend and is wrong; v2-57 renames it.
      // Asserted as it is so that item's migration has to come past this test.
      expect(row?.provider).toBe(EmailProvider.GMAIL);
    });

    it('counts an overflow send against Resend rather than against Brevo', async () => {
      await setProviders({
        brevoEnabled: false,
        resendOverflowEnabled: true,
        resendApiKey: 'resend-key',
        resendFromEmail: 'noreply@example.test',
      });

      await sendOne('counted@example.test');

      const config = await inTenant(() => prisma.email_provider_config.findFirst());
      expect(config?.resendSentToday).toBe(1);
      // Spending Brevo's budget on a message Brevo never saw is how the
      // per-community limit stops meaning anything.
      expect(config?.brevoSentToday).toBe(0);
      expect(config?.lastSuccessfulSendAt).not.toBeNull();
    });

    it('carries the calendar attachment to the overflow provider', async () => {
      await setProviders({
        brevoEnabled: false,
        resendOverflowEnabled: true,
        resendApiKey: 'resend-key',
        resendFromEmail: 'noreply@example.test',
      });

      await sendOne('ics@example.test', [
        { content: 'BEGIN:VCALENDAR\r\nEND:VCALENDAR', name: 'dinner-invite.ics' },
      ]);

      // Without this the fallback turns "we used the overflow provider" into
      // "the calendar entry never arrived" -- a worse failure than the one the
      // fallback prevents, and invisible, because the mail itself still goes.
      expect(resendAttachments).toEqual([['dinner-invite.ics']]);
    });

    it('treats a community with no config row as Brevo-enabled', async () => {
      // No setProviders call: EMAIL_PROVIDER_DEFAULTS says Brevo is on, and
      // almost every community is in this state. Reading a missing row as
      // "off" would have made this change an outage rather than a fix.
      await sendOne('norow@example.test');

      expect(viaBrevo).toEqual(['norow@example.test']);
    });
  });

  describe('v2-56 — the setup check tells the truth about the toggle', () => {
    it('fails, and names the toggle rather than the credentials', async () => {
      await setProviders({ brevoEnabled: false });

      const res = await request(server)
        .post('/api/v1/admin/email/selftest')
        .set('Cookie', adminCookie)
        .expect(400);

      // The exact failure that reported "Passed — mail works both ways" on
      // stage while an invitation sat at `blocked`.
      expect(res.body.message).toMatch(/switched off/i);
      expect(res.body.message).toMatch(/Admin → Email/);
      // And it must not send whoever reads it to check the key, which is fine.
      expect(res.body.message).not.toMatch(/Set a Brevo API key/);

      expect(viaBrevo).toEqual([]);
      const config = await inTenant(() => prisma.email_provider_config.findFirst());
      expect(config?.selftestState).toBe('failed');
    });

    it('still passes the check through when a provider is permitted', async () => {
      await setProviders({ brevoEnabled: true });

      await request(server)
        .post('/api/v1/admin/email/selftest')
        .set('Cookie', adminCookie)
        .expect(200);

      expect(viaBrevo).toEqual([admin.email]);
      const config = await inTenant(() => prisma.email_provider_config.findFirst());
      expect(config?.selftestProvider).toBe('brevo');
    });

    it('records the provider that actually sent, not always Brevo', async () => {
      await setProviders({
        brevoEnabled: false,
        resendOverflowEnabled: true,
        resendApiKey: 'resend-key',
        resendFromEmail: 'noreply@example.test',
      });

      await request(server)
        .post('/api/v1/admin/email/selftest')
        .set('Cookie', adminCookie)
        .expect(200);

      const config = await inTenant(() => prisma.email_provider_config.findFirst());
      expect(config?.selftestProvider).toBe('resend');
    });
  });

  describe('v2-63 — a blocked message can be retried', () => {
    async function seedQueue(status: EmailQueueStatus, toEmail: string): Promise<void> {
      await inTenant(async () => {
        await prisma.email_queue.create({
          data: {
            toEmail,
            subject: 'held',
            category: EmailCategory.OTHER,
            status,
            attempts: 3,
            errorMessage: 'No provider available or daily limit reached',
            priority: 5,
          },
        });
      });
    }

    it('releases blocked messages and reports them separately from failures', async () => {
      await seedQueue(EmailQueueStatus.BLOCKED, 'blocked@example.test');
      await seedQueue(EmailQueueStatus.FAILED, 'failed@example.test');

      const res = await request(server)
        .post('/api/v1/admin/email/retry-failed')
        .set('Cookie', adminCookie)
        .expect(200);

      // Two numbers, because they are two different claims: "try that again"
      // and "the provider is fixed now, send what you held".
      expect(res.body).toEqual({ retried: 1, released: 1 });

      const rows = await inTenant(() =>
        prisma.email_queue.findMany({ orderBy: { toEmail: 'asc' } }),
      );
      expect(rows.map((r) => r.status)).toEqual([
        EmailQueueStatus.PENDING,
        EmailQueueStatus.PENDING,
      ]);
      expect(rows.every((r) => r.attempts === 0 && r.errorMessage === null)).toBe(true);
    });

    it('leaves sent and cancelled messages alone', async () => {
      await seedQueue(EmailQueueStatus.SENT, 'sent@example.test');
      await seedQueue(EmailQueueStatus.CANCELLED, 'cancelled@example.test');

      const res = await request(server)
        .post('/api/v1/admin/email/retry-failed')
        .set('Cookie', adminCookie)
        .expect(200);

      expect(res.body).toEqual({ retried: 0, released: 0 });
      const rows = await inTenant(() => prisma.email_queue.findMany());
      expect(rows.every((r) => r.status !== EmailQueueStatus.PENDING)).toBe(true);
    });
  });

  describe('v2-64 — an invitation can be re-sent', () => {
    async function createInvite(boundToEmail = 'invitee@example.test') {
      const res = await request(server)
        .post('/api/v1/invites')
        .set('Cookie', adminCookie)
        .send({ type: 'member', boundToEmail, boundToName: 'Invitee' })
        .expect(201);
      return res.body as { id: number; token: string; expiresAt: string };
    }

    it('re-queues the mail on the same token, without moving the expiry', async () => {
      const invite = await createInvite();
      await inTenant(() => prisma.email_queue.deleteMany({}));

      const res = await request(server)
        .post(`/api/v1/invites/${invite.id}/resend`)
        .set('Cookie', adminCookie)
        .expect(200);

      // The same invitation, not a new one: a link already sitting in somebody's
      // inbox has to keep working, or the two copies race.
      expect(res.body.token).toBe(invite.token);
      expect(new Date(res.body.expiresAt).getTime()).toBe(new Date(invite.expiresAt).getTime());

      const queued = await inTenant(() => prisma.email_queue.findMany());
      expect(queued).toHaveLength(1);
      expect(queued[0].toEmail).toBe('invitee@example.test');
      expect(queued[0].htmlBody).toContain(invite.token);
    });

    it('is what the duplicate guard leaves no other way to do', async () => {
      const invite = await createInvite();

      // Creating it again is refused -- correctly -- which is why the resend
      // route has to exist. Without it the only route forward was to revoke the
      // row so this guard stopped matching.
      await request(server)
        .post('/api/v1/invites')
        .set('Cookie', adminCookie)
        .send({ type: 'member', boundToEmail: 'invitee@example.test' })
        .expect(400);

      await request(server)
        .post(`/api/v1/invites/${invite.id}/resend`)
        .set('Cookie', adminCookie)
        .expect(200);
    });

    it('refuses a revoked invitation', async () => {
      const invite = await createInvite();
      await request(server)
        .patch(`/api/v1/invites/${invite.id}/revoke`)
        .set('Cookie', adminCookie)
        .expect(200);

      await request(server)
        .post(`/api/v1/invites/${invite.id}/resend`)
        .set('Cookie', adminCookie)
        .expect(400);
    });

    it('refuses an expired invitation rather than quietly extending it', async () => {
      const invite = await createInvite();
      await inTenant(() =>
        prisma.invites.update({
          where: { id: invite.id },
          data: { expiresAt: new Date(Date.now() - 1000) },
        }),
      );

      const res = await request(server)
        .post(`/api/v1/invites/${invite.id}/resend`)
        .set('Cookie', adminCookie)
        .expect(400);
      expect(res.body.message).toMatch(/expired/i);
    });

    it("refuses a member re-sending somebody else's invitation", async () => {
      const invite = await createInvite();
      const member = await seedUser(prisma, city.id, {
        role: UserRole.MEMBER,
        email: 'member@example.test',
      });
      const memberCookie = await loginAs(app, member);

      await request(server)
        .post(`/api/v1/invites/${invite.id}/resend`)
        .set('Cookie', memberCookie)
        .expect(403);
    });

    it('still says 48 hours on a first send', async () => {
      // The guard on the rounding. Computing the sentence from the row is only
      // an improvement if the ordinary case still reads the way it always did:
      // a fresh invite has 47h 59m 59s left, which must not render as 47.
      await createInvite();

      const queued = await inTenant(() => prisma.email_queue.findFirst());
      expect(queued?.htmlBody).toContain('expires in 48 hours');
    });

    it('states the expiry it actually has, not a hardcoded 48 hours', async () => {
      const invite = await createInvite();
      await inTenant(() =>
        prisma.invites.update({
          where: { id: invite.id },
          // Six hours left: the first mail's "expires in 48 hours" would now be
          // a lie, and the recipient plans around the sentence, not the row.
          data: { expiresAt: new Date(Date.now() + 6 * 60 * 60 * 1000) },
        }),
      );
      await inTenant(() => prisma.email_queue.deleteMany({}));

      await request(server)
        .post(`/api/v1/invites/${invite.id}/resend`)
        .set('Cookie', adminCookie)
        .expect(200);

      const queued = await inTenant(() => prisma.email_queue.findFirst());
      expect(queued?.htmlBody).toContain('expires in 6 hours');
      expect(queued?.htmlBody).not.toContain('48 hours');
    });
  });

  describe('v2-65 — saving credentials says whether the provider is on', () => {
    it('reports credentials that will never be used', async () => {
      await setProviders({ brevoEnabled: false });

      const res = await request(server)
        .patch('/api/v1/admin/email/config')
        .set('Cookie', adminCookie)
        .send({ brevoApiKey: 'a-real-looking-key', brevoFromEmail: 'noreply@example.test' })
        .expect(200);

      // Saving a key does not flip the toggle -- that stays a decision (Rob,
      // 2026-12-05) -- so the response has to say the key is inert.
      expect(res.body.brevoEnabled).toBe(false);
      expect(res.body.brevoApiKeySet).toBe(true);
      expect(res.body.brevoConfiguredButOff).toBe(true);
    });

    it('says nothing is amiss once the provider is on', async () => {
      await setProviders({ brevoEnabled: false });

      const res = await request(server)
        .patch('/api/v1/admin/email/config')
        .set('Cookie', adminCookie)
        .send({ brevoApiKey: 'a-real-looking-key', brevoEnabled: true })
        .expect(200);

      expect(res.body.brevoConfiguredButOff).toBe(false);
    });

    it('reports the same for the overflow provider, which has no env fallback', async () => {
      await setProviders({ brevoEnabled: true, resendOverflowEnabled: false });

      const res = await request(server)
        .patch('/api/v1/admin/email/config')
        .set('Cookie', adminCookie)
        .send({ resendApiKey: 'resend-key' })
        .expect(200);

      expect(res.body.resendConfiguredButOff).toBe(true);
    });

    it('reports Brevo as sending when it is on and holding a key', async () => {
      await setProviders({ brevoEnabled: false });

      const res = await request(server)
        .patch('/api/v1/admin/email/config')
        .set('Cookie', adminCookie)
        .send({ brevoApiKey: 'a-real-looking-key', brevoEnabled: true })
        .expect(200);

      expect(res.body.brevoWillSend).toBe(true);
    });

    it('reports Brevo as not sending when it is switched off, which is what the screen uses to word the overflow warning', async () => {
      await setProviders({ brevoEnabled: false, resendOverflowEnabled: false });

      const res = await request(server)
        .patch('/api/v1/admin/email/config')
        .set('Cookie', adminCookie)
        .send({ brevoApiKey: 'a-real-looking-key', resendApiKey: 'resend-key' })
        .expect(200);

      // Both providers hold a key and both are off: the state Rob reproduced on
      // stage, where the overflow warning used to read as though nothing were
      // wrong while the queue filled with blocked mail.
      expect(res.body.brevoWillSend).toBe(false);
      expect(res.body.resendConfiguredButOff).toBe(true);
      expect(res.body.brevoConfiguredButOff).toBe(true);
    });

    it('does not warn about an overflow provider holding no key', async () => {
      await setProviders({ brevoEnabled: true, resendOverflowEnabled: false });

      const res = await request(server)
        .get('/api/v1/admin/email/config')
        .set('Cookie', adminCookie)
        .expect(200);

      expect(res.body.resendConfiguredButOff).toBe(false);
    });
  });
});
