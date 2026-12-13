/**
 * One-shot: move every uploaded file into its owning community's directory
 * (`v2-61`).
 *
 * Before this, uploads were partitioned by category and by nothing else --
 * `locations/`, `branding/`, `profiles/` and five more, flat, with nothing in
 * the path or the filename recording which community a file belonged to. The
 * serving route now resolves a file inside `<category>/<tenantId>/`, so until
 * this script has run, **every photograph taken before the deploy is a 404**.
 * It is the other half of the change, not an optional tidy-up.
 *
 * ## What it does and does not touch
 *
 * **The database is read and never written.** That is deliberate and it is the
 * reason the stored URL shape was left alone: upload URLs live in columns
 * *and* inside rich text -- `about_story_html` and announcement bodies embed
 * them -- so a migration that rewrote references could miss one, and a missed
 * reference is a broken photograph with no way to tell which. The 2026-12-05
 * orphan sweep had to search a full `mysqldump` for filename-shaped tokens for
 * exactly this reason. Here the rows are consulted only to answer "whose is
 * this file", and the answer is written to the filesystem.
 *
 * ## How ownership is established
 *
 * One query per reference site, each pairing a filename with a `tenant_id`:
 * the five columns that hold an upload path, the two that hold a JSON array of
 * them, and a scan of `app_config.config_value`, which covers both the
 * `brand_*_url` slots and the rich text in one pass. Raw SQL throughout, with
 * its own `tenant_id` in the SELECT rather than a predicate -- this walks every
 * community on purpose, which is what `runUnscoped` would be for if these were
 * client-side reads, and several of them need a join the scoped client cannot
 * express.
 *
 * **A file no row claims is left exactly where it is.** It is not moved, not
 * deleted, and not guessed at: a wrong answer here deletes a member's
 * photograph. Those are listed at the end so they can be quarantined by hand,
 * which is how the 57 orphans found on 2026-12-05 were handled -- moved to a
 * sibling of `uploads/`, outside every served path, and reviewed before
 * removal.
 *
 * **A file two communities claim is COPIED into both.** Not moved into one:
 * both references have to keep resolving, and a copy is the only answer that
 * satisfies both. It is reported, because it should not happen and means two
 * communities share a row somewhere.
 *
 * ## Re-runnable
 *
 * A file already in the right place is counted and skipped, so a second run
 * after a partial failure finishes the job. It never moves a file *out* of a
 * tenant directory, so running it again after new uploads have arrived is
 * harmless.
 *
 * ## Usage
 *
 * **On a deployment, run it inside the container**, from
 * `ssh root@192.168.2.241` -- both containers live on Unraid and a dev
 * machine's Docker does not have them:
 *
 *   docker exec CommunityEvents-v2-Stage node /app/dist/migrate-uploads-to-tenants.js
 *   docker exec CommunityEvents-v2-Stage node /app/dist/migrate-uploads-to-tenants.js --confirm
 *
 *   docker exec CommunityEvents-v2-Prod  node /app/dist/migrate-uploads-to-tenants.js
 *   docker exec CommunityEvents-v2-Prod  node /app/dist/migrate-uploads-to-tenants.js --confirm
 *
 * Nothing to pass in: **neither container sets `UPLOAD_PATH`** (checked
 * 2026-12-13), so the `/app/uploads` default below is the real mount in both,
 * and `DB_*` are already in the container's environment. The host paths differ
 * (`communityevents_stage/upload` against `communityevents/uploads`) and the
 * container paths do not, which is the reason to run it in there rather than
 * reach the database from outside.
 *
 * Locally, `ts-node` is broken on Node 24, so build first:
 *
 *   npm run build
 *   npm run uploads:migrate              # dry run, prints the plan
 *   npm run uploads:migrate -- --confirm # moves the files
 *
 * `UPLOAD_PATH` and the `DB_*` variables must then point at the instance being
 * migrated. **Not `DATABASE_URL`** -- the Prisma CLI reads that one, this
 * script does not, which is the trap in the other direction.
 *
 * **Not run by the container entrypoint, deliberately.** The entrypoint starts
 * the app even when a migration fails, so a failure here would serve a
 * deployment whose every photograph 404s while reporting itself healthy. This
 * is an operator step inside the deploy window, run once per environment,
 * between `migrate deploy` and letting traffic in -- dry run first, read the
 * orphan list, then `--confirm`.
 *
 * This is a data-moving migration and the e2e harness only ever sees an empty
 * database, so it is hand-tested against a populated copy
 * (`docs/DATABASE_SCHEMA.md`).
 */
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '@prisma/client';
import { existsSync, readdirSync, statSync } from 'fs';
import { copyFile, mkdir, rename } from 'fs/promises';
import { basename, dirname, join } from 'path';
import { UPLOAD_CATEGORIES, type UploadCategory } from './common/uploads/upload-categories';
import { parseUploadUrl, uploadDir } from './common/uploads/upload-paths';

/** One `(stored url, owning tenant)` pair, from any of the reference sites. */
interface Reference {
  url: string | null;
  tenantId: number | bigint | null;
}

/** What the plan says about one file on disk. */
interface Planned {
  category: UploadCategory;
  filename: string;
  from: string;
  /** One entry per claiming tenant. More than one means a copy. */
  tenantIds: number[];
}

function coerceTenantId(value: number | bigint | null): number | null {
  // `$queryRaw` gives integer columns back as BigInt -- see `coerceRawRows`
  // and the standing note in api/CLAUDE.md. A BigInt reaching `String()` in a
  // path would work; one reaching JSON.stringify in the summary would not.
  if (value === null) return null;
  return typeof value === 'bigint' ? Number(value) : value;
}

/**
 * Every `(upload url, tenant)` pair in the database.
 *
 * The JSON columns (`feedback.screenshots`, `system_reports.screenshots`) hold
 * an array of paths, so each row yields several. `app_config.config_value` is
 * scanned with a pattern rather than read by key: that one query covers the
 * seven `brand_*_url` slots and any upload URL embedded in the story HTML,
 * which is the half a key list would have missed.
 */
async function collectReferences(prisma: PrismaClient): Promise<Reference[]> {
  const refs: Reference[] = [];
  const push = (rows: Reference[]): void => {
    refs.push(...rows);
  };

  // --- the five plain columns ---
  push(
    await prisma.$queryRaw<Reference[]>`
      SELECT image_path AS url, tenant_id AS tenantId FROM achievements WHERE image_path IS NOT NULL`,
  );
  push(
    await prisma.$queryRaw<Reference[]>`
      SELECT image_path AS url, tenant_id AS tenantId FROM custom_icons`,
  );
  push(
    await prisma.$queryRaw<Reference[]>`
      SELECT path AS url, tenant_id AS tenantId FROM avatar`,
  );
  push(
    await prisma.$queryRaw<Reference[]>`
      SELECT profile_photo_path AS url, tenant_id AS tenantId
        FROM users WHERE profile_photo_path IS NOT NULL`,
  );
  // `location_photos` carries its own `tenant_id` (it is a scoped model), but
  // the join to `locations` is kept as the authority: the photo belongs to
  // whichever community owns the restaurant, and if the two ever disagreed the
  // parent is right.
  push(
    await prisma.$queryRaw<Reference[]>`
      SELECT lp.file_path AS url, l.tenant_id AS tenantId
        FROM location_photos lp
        JOIN locations l ON lp.location_id = l.id`,
  );

  // --- `achievements.icon`, which holds `img:<path>` for a custom icon ---
  //
  // Already covered by `custom_icons.image_path` in the normal case. Scanned
  // anyway because the two can come apart: `CustomIconsService.reprocessImage`
  // repoints achievements at a new path, and a row that got out of step would
  // leave a file this script called an orphan while an achievement still
  // rendered it.
  push(
    await prisma.$queryRaw<Reference[]>`
      SELECT icon AS url, tenant_id AS tenantId FROM achievements WHERE icon LIKE '%/uploads/%'`,
  );

  // --- rich text, where a column list would have missed them ---
  //
  // **This is the lesson of the 2026-12-05 sweep, applied forwards.** It
  // searched a full `mysqldump` rather than a hand-listed set of columns
  // precisely because upload URLs are embedded in prose, and a column list
  // would have declared a file orphaned while an announcement still displayed
  // it. `app_config.config_value` is scanned rather than read by key for the
  // same reason: one pattern covers the seven `brand_*_url` slots and anything
  // inside `about_story_html`.
  push(
    await prisma.$queryRaw<Reference[]>`
      SELECT config_value AS url, tenant_id AS tenantId
        FROM app_config WHERE config_value LIKE '%/uploads/%'`,
  );
  push(
    await prisma.$queryRaw<Reference[]>`
      SELECT body AS url, tenant_id AS tenantId
        FROM announcements WHERE body LIKE '%/uploads/%'`,
  );
  push(
    await prisma.$queryRaw<Reference[]>`
      SELECT body AS url, tenant_id AS tenantId
        FROM announcement_comments WHERE body LIKE '%/uploads/%'`,
  );

  // --- the two JSON arrays ---
  const jsonRows = [
    ...(await prisma.$queryRaw<Reference[]>`
      SELECT screenshots AS url, tenant_id AS tenantId
        FROM feedback WHERE screenshots IS NOT NULL`),
    // `system_reports` is global and `reported_by_tenant_id` is nullable, which
    // is correct and is why `reports/` is the one unpartitioned category. The
    // rows are collected anyway so that a `reports/` file is never reported as
    // an orphan: it is claimed, just not by a community.
    ...(await prisma.$queryRaw<Reference[]>`
      SELECT screenshots AS url, reported_by_tenant_id AS tenantId
        FROM system_reports WHERE screenshots IS NOT NULL`),
  ];
  push(jsonRows);

  return refs;
}

/**
 * Pulls every upload URL out of one stored value.
 *
 * The value may be a bare path, a JSON array of them, or a block of HTML with
 * several embedded. One regex over the raw text handles all three, which is
 * also what makes it robust: it does not care whether the surrounding value is
 * valid JSON, and a malformed `screenshots` column still gives up its
 * filenames rather than throwing.
 */
function extractUrls(value: string): string[] {
  const matches = value.match(/\/api(?:\/v1)?\/uploads\/[A-Za-z0-9._\-/]+/g);
  return matches ?? [];
}

async function main(): Promise<void> {
  const confirm = process.argv.includes('--confirm');
  const root = process.env.UPLOAD_PATH ?? '/app/uploads';

  if (!existsSync(root)) {
    console.error(`UPLOAD_PATH does not exist: ${root}`);
    process.exitCode = 1;
    return;
  }

  // A bare client: this walks every community deliberately, and the scoping
  // extension would refuse a read with no tenant in context.
  const prisma = new PrismaClient({
    adapter: new PrismaMariaDb({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT ?? 3306),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
      allowPublicKeyRetrieval: true,
      timezone: 'Z',
    }),
  });

  console.log(`Uploads root: ${root}`);
  console.log(confirm ? 'Mode: CONFIRM -- files will be moved.\n' : 'Mode: dry run.\n');

  // ── 1. who owns what, by `<category>/<filename>` ─────────────────────────
  const owners = new Map<string, Set<number>>();
  for (const ref of await collectReferences(prisma)) {
    if (!ref.url) continue;
    const tenantId = coerceTenantId(ref.tenantId);
    for (const url of extractUrls(ref.url)) {
      const parsed = parseUploadUrl(url);
      if (!parsed) continue;
      const key = `${parsed.category.dir}/${parsed.filename}`;
      const set = owners.get(key) ?? new Set<number>();
      // A null tenant claims the file without naming a community. Only
      // `system_reports` produces one, and `reports/` is unpartitioned, so
      // there is nothing to record beyond "not an orphan" -- which the
      // existence of the key already says.
      if (tenantId !== null) set.add(tenantId);
      owners.set(key, set);
    }
  }
  console.log(`Referenced files in the database: ${owners.size}`);

  // ── 2. what is actually on disk, directly under each category ────────────
  const planned: Planned[] = [];
  const orphans: string[] = [];
  let alreadyDone = 0;
  let unpartitioned = 0;

  for (const category of Object.values(UPLOAD_CATEGORIES)) {
    const dir = join(root, category.dir);
    if (!existsSync(dir)) continue;

    for (const entry of readdirSync(dir)) {
      const from = join(dir, entry);
      // A directory here is a tenant directory from an earlier run -- the
      // files inside it are already where they belong. Nothing else creates a
      // subdirectory under a category.
      if (statSync(from).isDirectory()) {
        alreadyDone += readdirSync(from).length;
        continue;
      }
      if (!category.partition) {
        // `reports/` stays flat. Counted so the totals account for every file.
        unpartitioned += 1;
        continue;
      }

      const filename = basename(entry);
      const tenantIds = [...(owners.get(`${category.dir}/${filename}`) ?? [])];
      if (tenantIds.length === 0) {
        orphans.push(from);
        continue;
      }
      planned.push({ category, filename, from, tenantIds });
    }
  }

  const copies = planned.filter((p) => p.tenantIds.length > 1);

  console.log(`To move:            ${planned.length - copies.length}`);
  console.log(`To copy (shared):   ${copies.length}`);
  console.log(`Already in place:   ${alreadyDone}`);
  console.log(`Unpartitioned:      ${unpartitioned}  (reports/, by design)`);
  console.log(`Orphans, untouched: ${orphans.length}`);

  if (copies.length > 0) {
    console.log('\nClaimed by more than one community -- copied into each:');
    for (const c of copies) {
      console.log(`  ${c.category.dir}/${c.filename} -> tenants ${c.tenantIds.join(', ')}`);
    }
  }

  if (orphans.length > 0) {
    console.log('\nNo row points at these. LEFT IN PLACE -- quarantine by hand:');
    for (const o of orphans) console.log(`  ${o}`);
  }

  if (!confirm) {
    console.log('\nDry run. Re-run with --confirm to move the files.');
    await prisma.$disconnect();
    return;
  }

  // ── 3. move, copying where two communities claim one file ────────────────
  let moved = 0;
  let copied = 0;
  const failures: { file: string; error: string }[] = [];

  for (const item of planned) {
    try {
      // Every destination first, then the move. A copy that failed half way
      // through would otherwise leave the source renamed away from under the
      // reference that still needed it.
      const destinations = item.tenantIds.map((tenantId) =>
        join(uploadDir(item.category, tenantId, root), item.filename),
      );
      for (const dest of destinations) {
        await mkdir(dirname(dest), { recursive: true });
      }
      for (const dest of destinations.slice(1)) {
        await copyFile(item.from, dest);
        copied += 1;
      }
      await rename(item.from, destinations[0]);
      moved += 1;
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      failures.push({ file: item.from, error });
      console.error(`FAILED ${item.from}: ${error}`);
    }
  }

  console.log(`\nMoved ${moved}, extra copies written ${copied}, failed ${failures.length}.`);
  if (failures.length > 0) {
    console.log('Re-run the script to retry the failures -- it skips what is already done.');
    process.exitCode = 1;
  }

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
