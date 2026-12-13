import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { purgeTenantUploads } from './tenant-upload-purge';
import { UPLOAD_CATEGORIES } from './upload-categories';

/**
 * `v2-61`. The half of the community delete that used to be missing.
 *
 * `purgeTenantRows` deleted rows and stopped, and the rows it deleted were the
 * only record of which file belonged to the community being erased -- so a
 * deletion orphaned a member's photographs rather than erasing them. Recovering
 * that ownership record once, by hand, took a full `mysqldump` and three
 * independent passes over it.
 */
describe('purgeTenantUploads', () => {
  let root: string;
  const previous = process.env.UPLOAD_PATH;

  const OURS = 11;
  const THEIRS = 12;

  const seed = (category: string, name: string, tenantId?: number): string => {
    const dir =
      tenantId === undefined ? join(root, category) : join(root, category, String(tenantId));
    mkdirSync(dir, { recursive: true });
    const path = join(dir, name);
    writeFileSync(path, 'not-really-an-image');
    return path;
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ce-purge-'));
    process.env.UPLOAD_PATH = root;
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
    if (previous === undefined) delete process.env.UPLOAD_PATH;
    else process.env.UPLOAD_PATH = previous;
  });

  it('erases every partitioned category belonging to the community', async () => {
    const ours = Object.values(UPLOAD_CATEGORIES)
      .filter((c) => c.partition)
      .map((c) => seed(c.dir, 'mine.png', OURS));

    await purgeTenantUploads(OURS);

    for (const path of ours) expect(existsSync(path)).toBe(false);
  });

  // The assertion that matters most on a shared volume: a purge that reached
  // past its own community would be worse than the orphaning it fixes.
  it('leaves every other community untouched', async () => {
    const theirs = seed('profiles', 'face.jpg', THEIRS);
    const brandingTheirs = seed('branding', 'logo.png', THEIRS);
    seed('profiles', 'face.jpg', OURS);

    await purgeTenantUploads(OURS);

    expect(existsSync(theirs)).toBe(true);
    expect(existsSync(brandingTheirs)).toBe(true);
    // The category directory itself survives; only the tenant's subdirectory goes.
    expect(readdirSync(join(root, 'profiles'))).toEqual([String(THEIRS)]);
  });

  // `system_reports` is global because a bug report has to outlive the
  // community that filed it, and is read by every other community's admins.
  // Erasing its screenshot with the community would break the report.
  it('does not touch the unpartitioned reports directory', async () => {
    const report = seed('reports', 'report-1.png');

    await purgeTenantUploads(OURS);

    expect(existsSync(report)).toBe(true);
  });

  it('reports the directories it removed, for the audit entry', async () => {
    seed('profiles', 'face.jpg', OURS);

    const result = await purgeTenantUploads(OURS);

    expect(result.failed).toEqual([]);
    expect(result.removed).toContain(join(root, 'profiles', String(OURS)));
    // Derived from the registry rather than a hand-kept list, so a category
    // added later is erased without anyone remembering to add it.
    expect(result.removed).toHaveLength(
      Object.values(UPLOAD_CATEGORIES).filter((c) => c.partition).length,
    );
  });

  // Most communities have files in two or three of the seven categories, and
  // a community that uploaded nothing at all must still delete cleanly.
  it('succeeds when the community uploaded nothing', async () => {
    const result = await purgeTenantUploads(OURS);

    expect(result.failed).toEqual([]);
  });

  // The caller has already committed the row deletion. Throwing here would
  // report a failure for an operation that succeeded, and the retry would find
  // no rows to delete.
  it('never throws', async () => {
    process.env.UPLOAD_PATH = join(root, 'does', 'not', 'exist');

    await expect(purgeTenantUploads(OURS)).resolves.toBeDefined();
  });
});
