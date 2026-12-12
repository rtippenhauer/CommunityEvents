import { PrismaService } from '../src/database/prisma/prisma.service';
import { createTestApp, truncateAllTables } from './utils/test-app';
import { TEST_TENANT_ID } from './setup-env';
import { seedCity, seedLocation } from './utils/seed';
import { runWithTenant, runUnscoped } from '../src/common/tenant/tenant-store';
import { Prisma } from '@prisma/client';
import type { INestApplication } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * `updated_at` moves when a row is updated (`v2-100`).
 *
 * v1 stamped the column through TypeORM's `@UpdateDateColumn`. The Prisma
 * rewrite carried the column over and dropped the behaviour, so for sixteen of
 * the seventeen models holding it, `updated_at` froze at `created_at` for every
 * row v2 has ever written. Production event 91 is the proof: created 01:36:03,
 * cancelled 01:44:56, published 01:45:03, and still reporting 01:36:03.
 *
 * **This is asserted from the schema rather than from a list typed out here.**
 * The DMMF knows which models carry the column, so a model added later is
 * covered the day it is added and a model that loses `@updatedAt` in a careless
 * edit fails here rather than in a member's calendar. A hand-written list would
 * have to be remembered, and the whole defect is that nobody remembered.
 *
 * The failure this guards is silent: nothing throws, no query errors, the
 * column simply stops telling the truth. The calendar feed derives its
 * `SEQUENCE` from it, so a frozen column means a moved dinner republishes at a
 * sequence no client will accept as newer.
 */

/** Models whose Prisma model carries an `updatedAt` field, from the DMMF. */
const modelsWithUpdatedAt = Prisma.dmmf.datamodel.models
  .filter((m) => m.fields.some((f) => f.name === 'updatedAt'))
  .map((m) => m.name);

describe('updated_at moves on update (v2-100)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await truncateAllTables(prisma);
  });

  it('finds the models to check, so an empty run cannot pass as a green one', () => {
    // Without this the suite would report success if the DMMF filter ever
    // returned nothing -- zero passing assertions reads identically to zero
    // failures.
    expect(modelsWithUpdatedAt.length).toBeGreaterThan(15);
  });

  it('declares @updatedAt on every model that has the column', () => {
    // Read from schema.prisma rather than the DMMF. Prisma 7's RUNTIME
    // datamodel is trimmed -- a field there is `{name, kind, type, dbName}`
    // and carries no `isUpdatedAt`, so an assertion built on that property
    // silently compares undefined against false and reports every model as
    // broken. The schema file is where the attribute lives and is the thing
    // a careless edit would remove.
    const schema = readFileSync(join(__dirname, '..', 'prisma', 'schema.prisma'), 'utf-8');
    const missing: string[] = [];
    let model = '';
    for (const line of schema.split('\n')) {
      const m = /^model (\w+) \{/.exec(line);
      if (m) model = m[1];
      if (line.includes('@map("updated_at")') && !line.includes('@updatedAt')) {
        missing.push(model);
      }
    }
    expect(missing).toEqual([]);
  });

  /**
   * Tables a person never touches. A row here is written by the system and
   * never edited, so `updated_at` would always equal `created_at` -- a column
   * that only ever repeats another one is not a record, it is a second thing
   * to keep consistent.
   *
   * Split in two because the reasons differ, and a future reader deciding
   * where a new table belongs needs the reason rather than the list.
   */
  const AUTOMATIC = [
    'notifications', 'login_sessions', 'oauth_accounts', 'oauth_handoffs',
    'push_subscriptions', 'email_queue', 'email_suppressions', 'email_log_views',
    'inbound_emails', 'member_achievements', 'member_points', 'audit_log',
    'facebook_accounts', 'facebook_event_attendees', 'facebook_deletion_requests',
  ];

  /** A person causes these, but the row is inserted and deleted, never edited. */
  const JOIN_OR_APPEND_ONLY = [
    'user_city_preferences', 'release_feedback', 'feedback_upvotes',
    'event_facebook_links', 'demo_feedback',
  ];

  /**
   * Tables that hold the pair but name the create column for its domain
   * meaning. These satisfy the rule -- a reader can still ask when the row
   * appeared and when it last changed -- so renaming the column to
   * `created_at` would cost a migration and a worse name to please a regex.
   * The column is named here so the exemption is a decision, not an omission.
   */
  const CREATED_UNDER_ANOTHER_NAME: Record<string, string> = {
    // "When the first REQUEST went out", which is what this row is a record of.
    event_calendar_invites: 'sent_at',
  };

  it('pairs created_at with updated_at on every table a person edits', () => {
    // Rob's rule, 2026-12-10: "anything created or edited by a user should be
    // recorded, anything automatically created, we don't need." Encoded here
    // rather than written down, so a table added later has to make the choice
    // deliberately -- it either gains the pair or gets named in a list above,
    // and either way somebody decided.
    const schema = readFileSync(join(__dirname, '..', 'prisma', 'schema.prisma'), 'utf-8');
    const exempt = new Set([
      ...AUTOMATIC,
      ...JOIN_OR_APPEND_ONLY,
      ...Object.keys(CREATED_UNDER_ANOTHER_NAME),
    ]);
    const unpaired: string[] = [];
    let model = '';
    let hasCreated = false;
    let hasUpdated = false;
    const finish = () => {
      if (model && !exempt.has(model) && hasCreated !== hasUpdated) unpaired.push(model);
    };
    for (const line of schema.split('\n')) {
      const m = /^model (\w+) \{/.exec(line);
      if (m) {
        finish();
        model = m[1];
        hasCreated = false;
        hasUpdated = false;
      }
      if (line.includes('@map("created_at")')) hasCreated = true;
      if (line.includes('@map("updated_at")')) hasUpdated = true;
    }
    finish();
    expect(unpaired).toEqual([]);
  });

  it('proves the renamed create column is really there', () => {
    // Without this, naming a table in CREATED_UNDER_ANOTHER_NAME would be a
    // way to silence the rule rather than satisfy it -- a table with neither
    // column would pass by being listed.
    const schema = readFileSync(join(__dirname, '..', 'prisma', 'schema.prisma'), 'utf-8');
    for (const [table, column] of Object.entries(CREATED_UNDER_ANOTHER_NAME)) {
      const body = new RegExp(`^model ${table} \\{([\\s\\S]*?)^\\}`, 'm').exec(schema)?.[1];
      expect(body, `no model ${table} in schema.prisma`).toBeDefined();
      expect(body, `${table} is exempt for ${column}, which it does not have`)
        .toContain(`@map("${column}")`);
      expect(body, `${table} is exempt but has no updated_at`)
        .toContain('@map("updated_at")');
    }
  });

  it('moves updated_at when a row actually changes', async () => {
    // One model exercised end to end against the database, because the
    // attribute being declared and the value being written are different
    // claims -- the first is schema, the second is the client doing it.
    const city = await seedCity(prisma);
    const before = await seedLocation(prisma, city.id);

    // DATETIME(0) on most of these columns, so a sub-second update would be
    // indistinguishable from no update at all. Waiting a second is what makes
    // the assertion mean something rather than pass by rounding.
    await new Promise((r) => setTimeout(r, 1100));

    // Awaited INSIDE the callback on purpose: a Prisma promise is lazy, so
    // returning it unawaited builds the query in tenant context and runs it
    // outside, which throws "No tenant context for locations.update".
    const after = await runWithTenant(TEST_TENANT_ID, async () => {
      return await prisma.locations.update({
        where: { id: before.id },
        data: { name: 'Timestamp Test (renamed)' },
      });
    });

    expect(after.updatedAt.getTime()).toBeGreaterThan(before.updatedAt.getTime());
    expect(after.createdAt.getTime()).toBe(before.createdAt.getTime());
  });

  it('leaves no ON UPDATE CURRENT_TIMESTAMP behind in the database', async () => {
    // The two Muse sync tables had one. It kept their updated_at moving, which
    // made them look like the tables that were right -- but CURRENT_TIMESTAMP
    // is evaluated against MySQL's session zone, which is Eastern on this
    // deployment, while the app reads the column as UTC. A database-level
    // default would quietly reintroduce the five-hour error underneath the
    // Prisma fix, so there must not be one.
    const rows = await runUnscoped('schema assertion, not tenant data', async () =>
      await prisma.$queryRaw<{ TABLE_NAME: string }[]>`
        SELECT TABLE_NAME FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND COLUMN_NAME = 'updated_at'
          AND EXTRA LIKE '%on update%'
      `,
    );
    expect(rows.map((r) => r.TABLE_NAME)).toEqual([]);
  });
});
