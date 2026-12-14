import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, truncateAllTables, resetThrottler } from './utils/test-app';
import { seedCity, seedUser, loginAs } from './utils/seed';
import { PrismaService } from '../src/database/prisma/prisma.service';
import type { cities as City, users as User } from '@prisma/client';
import { UserRole } from '../src/database/enums';

// Fires `count` requests sequentially and returns each response's status —
// sequential (not Promise.all) so hits land in the guard's window in a
// predictable order for asserting exactly where the 429 boundary falls.
async function fireSequential(
  count: number,
  makeRequest: () => Promise<{ status: number }>,
): Promise<number[]> {
  const statuses: number[] = [];
  for (let i = 0; i < count; i += 1) {
    // eslint-disable-next-line no-await-in-loop
    const res = await makeRequest();
    statuses.push(res.status);
  }
  return statuses;
}

describe('Rate Limiting (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let server: Parameters<typeof request>[0];

  let city: City;
  let admin: User;
  let adminCookie: string;
  let member: User;
  let memberCookie: string;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    server = app.getHttpServer();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await truncateAllTables(prisma);
    resetThrottler(app);
    city = await seedCity(prisma);
    admin = await seedUser(prisma, city.id, { role: UserRole.ADMIN, email: 'admin@example.test' });
    member = await seedUser(prisma, city.id, { role: UserRole.MEMBER, email: 'member@example.test' });
    adminCookie = await loginAs(app, admin);
    memberCookie = await loginAs(app, member);
  });

  describe('Generic write-route default (30/min)', () => {
    it('throttles a write route that never declared its own @Throttle at 30/min', async () => {
      const statuses = await fireSequential(31, () =>
        request(server)
          .post('/api/v1/events/999999/comments')
          .set('Cookie', memberCookie)
          .send({ body: 'hello' }),
      );
      expect(statuses.slice(0, 30).some((s) => s === 429)).toBe(false);
      expect(statuses[30]).toBe(429);
    });
  });

  describe('Generic read-route default (60/min, unchanged)', () => {
    it('still allows 60/min on a route with no explicit @Throttle', async () => {
      const statuses = await fireSequential(61, () => request(server).get('/api/v1/locations'));
      expect(statuses.slice(0, 60).some((s) => s === 429)).toBe(false);
      expect(statuses[60]).toBe(429);
    });
  });

  describe('Existing explicit @Throttle regression check', () => {
    it('still enforces /auth/register at 5/min (not clobbered by the new write default)', async () => {
      const statuses = await fireSequential(6, () =>
        request(server).post('/api/v1/auth/register').send({}),
      );
      expect(statuses.slice(0, 5).some((s) => s === 429)).toBe(false);
      expect(statuses[5]).toBe(429);
    });
  });

  describe('Bespoke tightened routes', () => {
    it('throttles POST /events/:id/public-rsvp at 10/min', async () => {
      const statuses = await fireSequential(11, () =>
        request(server)
          .post('/api/v1/events/999999/public-rsvp')
          .send({ name: 'Guest', email: 'guest@example.test' }),
      );
      expect(statuses.slice(0, 10).some((s) => s === 429)).toBe(false);
      expect(statuses[10]).toBe(429);
    });

    it('throttles POST /events/guest-link/:token at 10/min', async () => {
      const statuses = await fireSequential(11, () =>
        request(server).post('/api/v1/events/guest-link/bogus-token').send({}),
      );
      expect(statuses.slice(0, 10).some((s) => s === 429)).toBe(false);
      expect(statuses[10]).toBe(429);
    });

    it('throttles DELETE /events/guest-link/:token at 10/min', async () => {
      const statuses = await fireSequential(11, () =>
        request(server).delete('/api/v1/events/guest-link/bogus-token'),
      );
      expect(statuses.slice(0, 10).some((s) => s === 429)).toBe(false);
      expect(statuses[10]).toBe(429);
    });

    it('throttles POST /events/reservation-confirm/:token at 10/min', async () => {
      const statuses = await fireSequential(11, () =>
        request(server).post('/api/v1/events/reservation-confirm/bogus-token'),
      );
      expect(statuses.slice(0, 10).some((s) => s === 429)).toBe(false);
      expect(statuses[10]).toBe(429);
    });

    it('throttles POST /locations/enrich/bulk at 5/min', async () => {
      // No locations seeded, so the fire-and-forget bulk enrich has nothing
      // to iterate — safe to call repeatedly without hitting a real API
      // (GOOGLE_PLACES_API_KEY is unset in the test env regardless).
      const statuses = await fireSequential(6, () =>
        request(server).post('/api/v1/locations/enrich/bulk').set('Cookie', adminCookie),
      );
      expect(statuses.slice(0, 5).some((s) => s === 429)).toBe(false);
      expect(statuses[5]).toBe(429);
    });

    it('throttles GET /locations/place-search at 20/min', async () => {
      // GOOGLE_PLACES_API_KEY is unset in the test env, so this short-circuits
      // to an empty array without a real network call.
      const statuses = await fireSequential(21, () =>
        request(server)
          .get('/api/v1/locations/place-search')
          .query({ q: 'test' })
          .set('Cookie', adminCookie),
      );
      expect(statuses.slice(0, 20).some((s) => s === 429)).toBe(false);
      expect(statuses[20]).toBe(429);
    });

    it('throttles POST /admin/users/:id/role at 10/min', async () => {
      const statuses = await fireSequential(11, () =>
        request(server)
          .post(`/api/v1/admin/users/${member.id}/role`)
          .set('Cookie', adminCookie)
          .send({ role: UserRole.MEMBER }),
      );
      expect(statuses.slice(0, 10).some((s) => s === 429)).toBe(false);
      expect(statuses[10]).toBe(429);
    });

    it('throttles POST /admin/achievements/backfill-founders at 5/min', async () => {
      const statuses = await fireSequential(6, () =>
        request(server)
          .post('/api/v1/admin/achievements/backfill-founders')
          .set('Cookie', adminCookie),
      );
      expect(statuses.slice(0, 5).some((s) => s === 429)).toBe(false);
      expect(statuses[5]).toBe(429);
    });

    it('throttles POST /admin/achievements/backfill-invites at 5/min', async () => {
      const statuses = await fireSequential(6, () =>
        request(server)
          .post('/api/v1/admin/achievements/backfill-invites')
          .set('Cookie', adminCookie),
      );
      expect(statuses.slice(0, 5).some((s) => s === 429)).toBe(false);
      expect(statuses[5]).toBe(429);
    });

    it('throttles POST /admin/achievements/recalculate-points at 5/min', async () => {
      const statuses = await fireSequential(6, () =>
        request(server)
          .post('/api/v1/admin/achievements/recalculate-points')
          .set('Cookie', adminCookie),
      );
      expect(statuses.slice(0, 5).some((s) => s === 429)).toBe(false);
      expect(statuses[5]).toBe(429);
    });
  });

  describe('Brevo webhook token gating', () => {
    const event = { event: 'delivered', email: 'test@example.test' };
    const TOKEN = 'rate-limit-spec-webhook-token-aaaaaaaaaaaa';

    beforeEach(async () => {
      await prisma.email_provider_config.create({
        data: {
          brevoEnabled: true,
          resendOverflowEnabled: false,
          brevoDailyLimit: 300,
          resendDailyLimit: 1000,
          brevoSentToday: 0,
          resendSentToday: 0,
          lastResetDate: new Date(),
          webhookSecret: TOKEN,
          webhookRotatedAt: new Date(),
        },
      });
    });

    it('rejects with 401 when no token is presented', async () => {
      await request(server).post('/api/v1/email/webhook/brevo').send(event).expect(401);
    });

    it('rejects with 401 when the token is wrong', async () => {
      await request(server)
        .post('/api/v1/email/webhook/brevo')
        .set('Authorization', 'Bearer wrong-token-aaaaaaaaaaaaaaaaaaaaaaaa')
        .send(event)
        .expect(401);
    });

    it('rejects with 401 when the token is in the query string', async () => {
      // The pre-v2-9 form. It is refused even when it carries the community's
      // real token: a credential in a URL is a credential in an access log.
      await request(server)
        .post('/api/v1/email/webhook/brevo')
        .query({ secret: TOKEN })
        .send(event)
        .expect(401);
    });

    it('accepts and processes the event with the community token', async () => {
      await request(server)
        .post('/api/v1/email/webhook/brevo')
        .set('Authorization', `Bearer ${TOKEN}`)
        .send(event)
        .expect(201)
        .then((res) => {
          expect(res.body).toEqual({ ok: true });
        });
    });
  });
});
