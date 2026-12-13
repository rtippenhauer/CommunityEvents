import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, truncateAllTables, resetThrottler } from './utils/test-app';
import { seedCity, seedLocation, seedUser, loginAs, enableCities } from './utils/seed';
import { TEST_TENANT_ID } from './setup-env';
import { PrismaService } from '../src/database/prisma/prisma.service';
import type { cities as City, locations as Location } from '@prisma/client';
import { EventStatus, UserRole } from '../src/database/enums';
import { CommunityTimeService } from '../src/common/tenant/community-time.service';
import { wallClockToInstant } from '../src/common/utils/timezone.util';
import {
  RSVP_CUTOFF_MINUTES_BEFORE,
  UPCOMING_GRACE_MINUTES_AFTER,
} from '../src/common/utils/rsvp-cutoff.util';

describe('Events CRUD (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let server: Parameters<typeof request>[0];

  let city: City;
  let location: Location;
  let adminCookie: string;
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
    // Per-test, because this file creates at least one event in nearly every
    // test and the write throttler is per-app, not per-test: without this a
    // 429 surfaces as whichever assertion happened to come next.
    resetThrottler(app);
    // `feature_cities` defaults OFF (v2-24), and with it off the service layer
    // writes `city_id` as null whatever the request carried -- the requirement
    // moved out of the database, so a spec that seeds a city and never turns
    // the feature on is testing a community that does not use cities.
    await enableCities(prisma, TEST_TENANT_ID);
    city = await seedCity(prisma);
    location = await seedLocation(prisma, city.id);

    const admin = await seedUser(prisma, city.id, { role: UserRole.ADMIN, email: 'admin@example.test' });
    const member = await seedUser(prisma, city.id, { role: UserRole.MEMBER, email: 'member@example.test' });
    adminCookie = await loginAs(app, admin);
    memberCookie = await loginAs(app, member);
  });

  function validEventPayload(overrides: Record<string, unknown> = {}) {
    return {
      cityId: city.id,
      locationId: location.id,
      title: 'Tuesday Dinner',
      eventDate: '2027-01-05',
      eventTime: '18:30',
      ...overrides,
    };
  }

  // Regression (v2-1 -> caught on stage during v2-2): event_date is a DATE
  // column and event_time a TIME column, and the API has always published them
  // as 'YYYY-MM-DD' and 'HH:MM:SS'. Prisma returns both as Date objects, and
  // the list/detail endpoints were handing those straight back, so the wire
  // format silently became "2026-08-11T00:00:00.000Z" / "1970-01-01T18:30:00.000Z".
  //
  // The client's eventTime.substring(0, 5) then produced "1970-", and a DATE
  // read as UTC midnight rendered as the *previous day* anywhere west of
  // Greenwich -- a Tuesday event displayed as Monday in Eastern.
  //
  // Nothing failed: the whole suite passed while the format was wrong, because
  // no test asserted the shape of these two fields. These do.
  describe('eventDate/eventTime wire format', () => {
    const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
    const TIME_ONLY = /^\d{2}:\d{2}:\d{2}$/;

    it('publishes date-only and time-only strings from the list endpoint', async () => {
      await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload())
        .expect(201);

      const res = await request(server).get('/api/v1/events').set('Cookie', adminCookie).expect(200);
      expect(res.body.length).toBeGreaterThan(0);
      for (const event of res.body) {
        expect(event.eventDate).toMatch(DATE_ONLY);
        expect(event.eventTime).toMatch(TIME_ONLY);
      }
    });

    it('publishes date-only and time-only strings from the detail endpoint', async () => {
      const created = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload())
        .expect(201);

      const res = await request(server)
        .get(`/api/v1/events/${created.body.id}`)
        .set('Cookie', adminCookie)
        .expect(200);

      expect(res.body.eventDate).toMatch(DATE_ONLY);
      expect(res.body.eventTime).toMatch(TIME_ONLY);
    });

    it('round-trips the exact date it was given, with no timezone drift', async () => {
      const created = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload({ eventDate: '2027-01-05', eventTime: '18:30' }))
        .expect(201);

      const res = await request(server)
        .get(`/api/v1/events/${created.body.id}`)
        .set('Cookie', adminCookie)
        .expect(200);

      expect(res.body.eventDate).toBe('2027-01-05');
      expect(res.body.eventTime).toBe('18:30:00');
    });

    // The GET assertions above passed while POST and PATCH shipped ISO
    // timestamps, because every one of them created a row and then *fetched*
    // it. The write responses are what the client actually stores after a save
    // or a publish, and they were never looked at.
    //
    // The symptom: publishing sends only { status }, so the stored time never
    // moved -- but the response carried "1970-01-01T18:30:00.000Z", the detail
    // screen set that into its signal, and a 6:30pm event redrew as 12:30.
    // Splitting that string on ':' also yields Number('1970-01-01T18') = NaN,
    // which is where "RSVP deadline: 12:NaN AM" came from.
    it('returns date strings from the CREATE response, not just from a later GET', async () => {
      const res = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload({ eventDate: '2027-02-09', eventTime: '18:30' }))
        .expect(201);

      expect(res.body.eventDate).toBe('2027-02-09');
      expect(res.body.eventTime).toBe('18:30:00');
    });

    it('returns date strings from the UPDATE response, and publishing does not move the time', async () => {
      const created = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload({ eventDate: '2027-02-16', eventTime: '18:30' }))
        .expect(201);

      const published = await request(server)
        .patch(`/api/v1/events/${created.body.id}`)
        .set('Cookie', adminCookie)
        .send({ status: 'published' })
        .expect(200);

      expect(published.body.eventTime).toBe('18:30:00');
      expect(published.body.eventDate).toBe('2027-02-16');
      // And the stored value is untouched, which it always was -- the defect
      // was entirely in what the write response handed back.
      const after = await request(server)
        .get(`/api/v1/events/${created.body.id}`)
        .set('Cookie', adminCookie)
        .expect(200);
      expect(after.body.eventTime).toBe('18:30:00');
    });
  });

  describe('POST /events (create)', () => {
    it('creates an event when authenticated as admin', async () => {
      const res = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload())
        .expect(201);

      expect(res.body).toMatchObject({
        title: 'Tuesday Dinner',
        cityId: city.id,
        locationId: location.id,
        status: 'draft',
      });
      expect(res.body.id).toEqual(expect.any(Number));
    });

    it('rejects a payload missing required fields', async () => {
      const res = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send({ cityId: city.id, locationId: location.id })
        .expect(400);

      expect(res.body.message).toEqual(expect.any(Array));
    });

    it('rejects an invalid status value', async () => {
      await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload({ status: 'not-a-real-status' }))
        .expect(400);
    });

    it('rejects a locationId that does not exist', async () => {
      await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload({ locationId: 999999 }))
        .expect(404);
    });

    it('rejects unauthenticated requests', async () => {
      await request(server).post('/api/v1/events').send(validEventPayload()).expect(401);
    });

    it('rejects requests from a member (insufficient role)', async () => {
      await request(server)
        .post('/api/v1/events')
        .set('Cookie', memberCookie)
        .send(validEventPayload())
        .expect(403);
    });
  });

  describe('GET /events (read list) and GET /events/:id (read one)', () => {
    it('lists created events', async () => {
      const created = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload())
        .expect(201);

      const res = await request(server)
        .get('/api/v1/events')
        .set('Cookie', adminCookie)
        .expect(200);
      expect(res.body.some((e: { id: number }) => e.id === created.body.id)).toBe(true);
    });

    it('reads a single event by id', async () => {
      const created = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload())
        .expect(201);

      const res = await request(server).get(`/api/v1/events/${created.body.id}`).expect(200);
      expect(res.body.id).toBe(created.body.id);
      expect(res.body.title).toBe('Tuesday Dinner');
    });

    it('returns 404 for a nonexistent event', async () => {
      await request(server).get('/api/v1/events/999999').expect(404);
    });
  });

  describe('PATCH /events/:id (update status)', () => {
    it("updates an event's status when authenticated as admin", async () => {
      const created = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload())
        .expect(201);

      await request(server)
        .patch(`/api/v1/events/${created.body.id}`)
        .set('Cookie', adminCookie)
        .send({ status: 'published' })
        .expect(200);

      const fetched = await request(server).get(`/api/v1/events/${created.body.id}`).expect(200);
      expect(fetched.body.status).toBe('published');
    });

    it('rejects an invalid status value', async () => {
      const created = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload())
        .expect(201);

      await request(server)
        .patch(`/api/v1/events/${created.body.id}`)
        .set('Cookie', adminCookie)
        .send({ status: 'not-a-real-status' })
        .expect(400);
    });

    it('rejects unauthenticated requests', async () => {
      const created = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload())
        .expect(201);

      await request(server)
        .patch(`/api/v1/events/${created.body.id}`)
        .send({ status: 'published' })
        .expect(401);
    });

    it('rejects requests from a member (insufficient role)', async () => {
      const created = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload())
        .expect(201);

      await request(server)
        .patch(`/api/v1/events/${created.body.id}`)
        .set('Cookie', memberCookie)
        .send({ status: 'published' })
        .expect(403);
    });
  });

  describe('DELETE /events/:id', () => {
    it('deletes a draft event when authenticated as admin', async () => {
      const created = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload())
        .expect(201);

      await request(server)
        .delete(`/api/v1/events/${created.body.id}`)
        .set('Cookie', adminCookie)
        .expect(200);

      await request(server).get(`/api/v1/events/${created.body.id}`).expect(404);
    });

    it('refuses to delete a published event', async () => {
      const created = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload())
        .expect(201);

      await request(server)
        .patch(`/api/v1/events/${created.body.id}`)
        .set('Cookie', adminCookie)
        .send({ status: 'published' })
        .expect(200);

      await request(server)
        .delete(`/api/v1/events/${created.body.id}`)
        .set('Cookie', adminCookie)
        .expect(400);
    });

    it('rejects unauthenticated requests', async () => {
      const created = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload())
        .expect(201);

      await request(server).delete(`/api/v1/events/${created.body.id}`).expect(401);
    });

    it('rejects requests from a member (insufficient role)', async () => {
      const created = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload())
        .expect(201);

      await request(server)
        .delete(`/api/v1/events/${created.body.id}`)
        .set('Cookie', memberCookie)
        .expect(403);
    });
  });

  describe('GET /events/:id/ics (Add to Calendar)', () => {
    // Nothing covered this route, which is how it kept the wrapping SEQUENCE
    // through the fix that replaced the other two call sites (v1 PR #49, then
    // a57da3b). Both this and the guest-link download share buildIcs.
    it('serves a calendar entry whose SEQUENCE cannot wrap', async () => {
      const created = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload())
        .expect(201);

      const res = await request(server).get(`/api/v1/events/${created.body.id}/ics`).expect(200);

      expect(res.headers['content-type']).toContain('text/calendar');
      expect(res.text).toContain('BEGIN:VCALENDAR');

      // The old formula was updatedAt minutes % 999999, so it could not exceed
      // 999998. Asserting the bound rather than an exact number keeps this
      // about the wrap, which is the property that matters: a client ignores a
      // calendar object whose SEQUENCE has gone backwards for a UID it holds.
      const sequence = Number(res.text.match(/SEQUENCE:(\d+)/)?.[1]);
      expect(sequence).toBeGreaterThan(999999);
    });
  });
  // v2-98's definition of done, stated as a test: "an admin in a non-Eastern
  // browser creating a 6:30 event gets 6:30 in the community's zone."
  //
  // The browser's zone never reaches the server -- the DTO carries the two
  // wall-clock strings the admin typed -- so what this proves is the other
  // half: that the server resolves them against the COMMUNITY's zone and
  // against nothing else. Neither the container's zone nor a hardcoded
  // Eastern may enter into it, and the only way to show that is to move the
  // community and watch the stored instant move with it while the wire format
  // stays exactly what was typed.
  describe("a community's zone, not the server's and not Eastern", () => {
    const TYPED_DATE = '2027-01-05';
    const TYPED_TIME = '18:30';

    async function setCommunityZone(zone: string): Promise<void> {
      await prisma.tenants.update({ where: { id: TEST_TENANT_ID }, data: { timezone: zone } });
      // The resolver caches a community's zone for a minute, which is right in
      // production and wrong inside one test.
      app.get(CommunityTimeService).invalidate();
    }

    async function createAndReadBack(): Promise<{ startsAt: Date; eventDate: string; eventTime: string }> {
      const created = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload({ eventDate: TYPED_DATE, eventTime: TYPED_TIME }))
        .expect(201);

      const row = await prisma.events.findUniqueOrThrow({ where: { id: created.body.id } });
      return { startsAt: row.startsAt, eventDate: created.body.eventDate, eventTime: created.body.eventTime };
    }

    it('stores the instant that 18:30 names where the community is', async () => {
      await setCommunityZone('America/Denver');
      const denver = await createAndReadBack();

      // 18:30 in Denver on 5 January is MST, UTC-7 -> 01:30 the next day UTC.
      expect(denver.startsAt.toISOString()).toBe('2027-01-06T01:30:00.000Z');
      expect(wallClockToInstant(TYPED_DATE, TYPED_TIME, 'America/Denver').toISOString())
        .toBe(denver.startsAt.toISOString());

      // And the admin sees back what they typed, not a converted time.
      expect(denver.eventDate).toBe(TYPED_DATE);
      expect(denver.eventTime).toBe('18:30:00');
    });

    it('moves the stored instant when the community moves, leaving the wall-clock alone', async () => {
      await setCommunityZone('America/New_York');
      const eastern = await createAndReadBack();

      await truncateAllTables(prisma);
      await enableCities(prisma, TEST_TENANT_ID);
      city = await seedCity(prisma);
      location = await seedLocation(prisma, city.id);
      const admin = await seedUser(prisma, city.id, { role: UserRole.ADMIN, email: 'admin@example.test' });
      adminCookie = await loginAs(app, admin);

      await setCommunityZone('Europe/Berlin');
      const berlin = await createAndReadBack();

      // Both admins typed 18:30. Berlin is CET (UTC+1) that day and New York
      // is EST (UTC-5), so the two dinners are six hours apart as instants --
      // and identical as wall-clocks, which is the whole point.
      expect(berlin.eventDate).toBe(eastern.eventDate);
      expect(berlin.eventTime).toBe(eastern.eventTime);
      expect(eastern.startsAt.getTime() - berlin.startsAt.getTime()).toBe(6 * 60 * 60 * 1000);
    });

    it('resolves against the city when the city names a zone of its own', async () => {
      await setCommunityZone('America/New_York');
      await prisma.cities.update({ where: { id: city.id }, data: { timezone: 'America/Los_Angeles' } });
      app.get(CommunityTimeService).invalidate();

      const created = await createAndReadBack();

      // Pacific, not the community's Eastern: 18:30 PST is 02:30 UTC next day.
      expect(created.startsAt.toISOString()).toBe('2027-01-06T02:30:00.000Z');
    });
  });

  // v2-98's last clause: "Every rendered time says which zone it is in."
  //
  // The label is what makes a community's zone defensible to a member reading
  // from somewhere else -- an unlabelled 6:30 PM is a different claim to every
  // viewer. Asserted on the wire rather than in the template because the
  // frontend cannot compute it: the browser knows its OWN zone, not the
  // community's.
  describe('every event says which zone its time is in', () => {
    it('labels the list and the detail endpoint with the community zone', async () => {
      await prisma.tenants.update({
        where: { id: TEST_TENANT_ID },
        data: { timezone: 'America/New_York' },
      });
      app.get(CommunityTimeService).invalidate();

      const created = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload({ eventDate: '2027-01-05', eventTime: '18:30' }))
        .expect(201);

      const detail = await request(server)
        .get(`/api/v1/events/${created.body.id}`)
        .set('Cookie', adminCookie)
        .expect(200);
      expect(detail.body.timeZone).toBe('America/New_York');
      expect(detail.body.timeZoneLabel).toBe('EST');

      const list = await request(server)
        .get('/api/v1/events')
        .set('Cookie', adminCookie)
        .expect(200);
      for (const event of list.body) {
        expect(event.timeZone).toBe('America/New_York');
        expect(event.timeZoneLabel).toBeTruthy();
      }
    });

    // The abbreviation is measured at the EVENT's instant, not at "now".
    // Reading it from the current date would label a July dinner EST all
    // winter and an identical January one EDT all summer -- a correct time
    // wearing a wrong zone, which is worse than no label at all.
    it('labels a summer event EDT and a winter one EST, whatever today is', async () => {
      await prisma.tenants.update({
        where: { id: TEST_TENANT_ID },
        data: { timezone: 'America/New_York' },
      });
      app.get(CommunityTimeService).invalidate();

      const winter = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload({ eventDate: '2027-01-05', eventTime: '18:30' }))
        .expect(201);
      const summer = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload({ eventDate: '2027-07-06', eventTime: '18:30' }))
        .expect(201);

      expect(winter.body.timeZoneLabel).toBe('EST');
      expect(summer.body.timeZoneLabel).toBe('EDT');
    });
  });

  /**
   * A community spanning two zones, which is the case `cities.timezone`
   * exists for (Rob, 2026-12-10: "I could see a community spanning multiple
   * states").
   *
   * The list endpoint used to resolve ONE zone for the whole page and render
   * every row in it, on the reasoning that every event belonged to the same
   * community. That reasoning died when a city gained a zone: an Eastern
   * community's Kansas dinner listed as Eastern, an hour wrong, with a label
   * that agreed with the wrong time (Rob, 2026-12-13: "I don't think if the
   * community was eastern, I would want my events that are in Central to be
   * listed in eastern").
   */
  describe('a community spanning two zones', () => {
    it('renders each event in its own city zone, in one list', async () => {
      await prisma.tenants.update({
        where: { id: TEST_TENANT_ID },
        data: { timezone: 'America/New_York' },
      });
      const central = await seedCity(prisma, { name: 'Kansas City' });
      await prisma.cities.update({
        where: { id: central.id },
        data: { timezone: 'America/Chicago' },
      });
      const centralLocation = await seedLocation(prisma, central.id);
      app.get(CommunityTimeService).invalidate();

      // The SAME instant, filed under two cities. Rendered correctly, the
      // Eastern one reads 19:00 and the Central one 18:00 -- so a bug that
      // renders both in one zone makes them equal, which is the assertion
      // below that fails loudest.
      const instant = new Date('2027-01-06T00:00:00.000Z');
      const author = await prisma.users.findFirstOrThrow({ where: { email: 'admin@example.test' } });
      const eastern = await prisma.events.create({
        data: {
          title: 'Eastern dinner',
          startsAt: instant,
          cityId: city.id,
          locationId: location.id,
          locationName: location.name,
          locationAddress: location.address,
          createdById: author.id,
          status: EventStatus.PUBLISHED,
        },
      });
      const kansas = await prisma.events.create({
        data: {
          title: 'Central dinner',
          startsAt: instant,
          cityId: central.id,
          locationId: centralLocation.id,
          locationName: centralLocation.name,
          locationAddress: centralLocation.address,
          createdById: author.id,
          status: EventStatus.PUBLISHED,
        },
      });

      const res = await request(server)
        .get('/api/v1/events')
        .set('Cookie', adminCookie)
        .expect(200);

      const byId = new Map(res.body.map((e: { id: number }) => [e.id, e]));
      const e = byId.get(eastern.id) as { eventTime: string; timeZone: string; timeZoneLabel: string };
      const k = byId.get(kansas.id) as { eventTime: string; timeZone: string; timeZoneLabel: string };

      expect(e.eventTime).toBe('19:00:00');
      expect(e.timeZone).toBe('America/New_York');
      expect(e.timeZoneLabel).toBe('EST');

      expect(k.eventTime).toBe('18:00:00');
      expect(k.timeZone).toBe('America/Chicago');
      expect(k.timeZoneLabel).toBe('CST');

      // The label and the clock must move together. A list rendered in one
      // zone would make these equal; a label bolted on without the per-city
      // render would make the times equal and the labels differ, which is
      // worse than no label because it is confidently wrong.
      expect(e.eventTime).not.toBe(k.eventTime);
    });

    it('renders the detail page in the city zone too, not the community one', async () => {
      await prisma.tenants.update({
        where: { id: TEST_TENANT_ID },
        data: { timezone: 'America/New_York' },
      });
      const central = await seedCity(prisma, { name: 'Wichita' });
      await prisma.cities.update({
        where: { id: central.id },
        data: { timezone: 'America/Chicago' },
      });
      const centralLocation = await seedLocation(prisma, central.id);
      app.get(CommunityTimeService).invalidate();

      const author = await prisma.users.findFirstOrThrow({ where: { email: 'admin@example.test' } });
      const created = await prisma.events.create({
        data: {
          title: 'Central dinner',
          startsAt: new Date('2027-01-06T00:00:00.000Z'),
          cityId: central.id,
          locationId: centralLocation.id,
          locationName: centralLocation.name,
          locationAddress: centralLocation.address,
          createdById: author.id,
          status: EventStatus.PUBLISHED,
        },
      });

      const res = await request(server)
        .get(`/api/v1/events/${created.id}`)
        .set('Cookie', adminCookie)
        .expect(200);

      expect(res.body.eventTime).toBe('18:00:00');
      expect(res.body.timeZoneLabel).toBe('CST');
    });
  });

  // v2-99's definition of done, and deliberately asserted against the LISTS
  // rather than against `isPastUpcomingWindow`: the predicate had a passing
  // unit test while the query bound was `gte` on both branches, which put an
  // event exactly at the boundary in Upcoming and Past at once.
  //
  // "Move the event, not the clock." Nothing here touches system time or fakes
  // a timer -- the fixture's `starts_at` is written relative to the real now,
  // which is what the query compares against anyway.
  describe('the two-hour grace window, as the member sees it', () => {
    async function publishEventStartingMinutesAgo(minutesAgo: number): Promise<number> {
      const created = await request(server)
        .post('/api/v1/events')
        .set('Cookie', adminCookie)
        .send(validEventPayload())
        .expect(201);

      await request(server)
        .patch(`/api/v1/events/${created.body.id}`)
        .set('Cookie', adminCookie)
        .send({ status: 'published' })
        .expect(200);

      // Written straight to the column: the create DTO only speaks wall-clock,
      // and a wall-clock offset from now would have to re-derive the
      // community's zone here to be exact -- which would make the test agree
      // with the code under test by construction.
      const startsAt = new Date(Date.now() - minutesAgo * 60 * 1000);
      await prisma.events.update({ where: { id: created.body.id }, data: { startsAt } });
      return created.body.id;
    }

    async function listIds(upcoming: boolean): Promise<number[]> {
      const res = await request(server)
        .get(`/api/v1/events?upcoming=${upcoming}`)
        .set('Cookie', memberCookie)
        .expect(200);
      return res.body.map((e: { id: number }) => e.id);
    }

    it('still shows a dinner that started 1h59m ago as upcoming', async () => {
      const id = await publishEventStartingMinutesAgo(UPCOMING_GRACE_MINUTES_AFTER - 1);

      expect(await listIds(true)).toContain(id);
      expect(await listIds(false)).not.toContain(id);
    });

    it('moves a dinner that started 2h01m ago into the past', async () => {
      const id = await publishEventStartingMinutesAgo(UPCOMING_GRACE_MINUTES_AFTER + 1);

      expect(await listIds(false)).toContain(id);
      expect(await listIds(true)).not.toContain(id);
    });

    // The bug the exclusive bound exists to prevent. An event cannot be in
    // both lists, and -- just as bad for a member looking for it -- it cannot
    // be in neither.
    it('puts an event in exactly one list, never both and never neither', async () => {
      // Serially, and with the throttler reset between: four creates and four
      // publishes in one test is over the write limit, and a 429 here would
      // read as a timezone failure rather than as rate limiting.
      const ids: number[] = [];
      for (const minutesAgo of [
        UPCOMING_GRACE_MINUTES_AFTER - 1,
        UPCOMING_GRACE_MINUTES_AFTER + 1,
        -RSVP_CUTOFF_MINUTES_BEFORE * 2,
        60 * 24 * 30,
      ]) {
        resetThrottler(app);
        ids.push(await publishEventStartingMinutesAgo(minutesAgo));
      }
      resetThrottler(app);

      const upcoming = await listIds(true);
      const past = await listIds(false);

      for (const id of ids) {
        const appearances = (upcoming.includes(id) ? 1 : 0) + (past.includes(id) ? 1 : 0);
        expect(appearances, `event ${id} appeared in ${appearances} lists`).toBe(1);
      }
    });
  });
});
