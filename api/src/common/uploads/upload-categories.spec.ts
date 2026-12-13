import { describe, expect, it } from 'vitest';
import { UPLOAD_CATEGORIES, partitionedCategories, uploadCategory } from './upload-categories';

/**
 * `v2-61`. Invariants over the registry, which is the single place that decides
 * where an uploaded file goes and who may read it.
 *
 * These are deliberately the assertions that fail loudly when somebody adds a
 * category without making the two decisions the registry exists to force --
 * the same job `tenant-scoped-models.spec.ts` does for a new Prisma model.
 */
describe('upload categories', () => {
  it('keys the registry by the directory name', () => {
    for (const [key, category] of Object.entries(UPLOAD_CATEGORIES)) {
      // The key, the directory on disk and the URL segment are the same
      // string. `storedUrlFor` writes `category.dir` and the route looks up
      // the path segment, so a disagreement would store a URL nothing serves.
      expect(category.dir).toBe(key);
    }
  });

  it('answers only for a category in the registry', () => {
    expect(uploadCategory('locations')).toBe(UPLOAD_CATEGORIES.locations);
    expect(uploadCategory('secrets')).toBeNull();
    expect(uploadCategory('..')).toBeNull();
    // Not an inherited property of the object: `constructor` and `toString`
    // must not resolve to a category.
    expect(uploadCategory('constructor')).toBeNull();
    expect(uploadCategory('toString')).toBeNull();
  });

  /**
   * A new unpartitioned category would not be erased when a community is
   * deleted -- which is the orphaning this whole item exists to end. `reports`
   * earns the exemption because `system_reports` is in `GLOBAL_MODELS`: the row
   * outlives the community and is read by every other community's admins.
   *
   * If this fails, the new category needs that argument made for it in a
   * comment, not a line added here.
   */
  it('exempts only reports from tenant partitioning', () => {
    const unpartitioned = Object.values(UPLOAD_CATEGORIES)
      .filter((c) => !c.partition)
      .map((c) => c.dir);
    expect(unpartitioned).toEqual(['reports']);
    expect(partitionedCategories()).toHaveLength(Object.keys(UPLOAD_CATEGORIES).length - 1);
  });

  /**
   * The categories that hold something a member supplied about themselves, and
   * which must never be readable without a session.
   *
   * `profiles` is here because of `v2-71`. `feedback` is here because its
   * mount was public until this item: those are pictures members took of their
   * own screens, which is the material most likely to show somebody else's
   * name or address.
   */
  it('keeps member-supplied categories off the public list', () => {
    expect(UPLOAD_CATEGORIES.profiles.access).toBe('member');
    expect(UPLOAD_CATEGORIES.feedback.access).toBe('member');
    expect(UPLOAD_CATEGORIES.reports.access).toBe('any-tenant-member');
  });

  /**
   * And the ones that are public, each because somebody who cannot
   * authenticate has to fetch them: Brevo re-hosts a logo out of a sent mail,
   * and the login, invite and story pages render before there is a session.
   */
  it('keeps the publicly readable list to community-facing artwork', () => {
    const publicDirs = Object.values(UPLOAD_CATEGORIES)
      .filter((c) => c.access === 'public')
      .map((c) => c.dir)
      .sort();
    expect(publicDirs).toEqual(
      ['achievements', 'avatars', 'branding', 'custom-icons', 'locations'].sort(),
    );
  });
});
