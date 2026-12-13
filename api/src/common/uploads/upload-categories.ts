/**
 * Every directory an uploaded file can land in, and what is true about each
 * one (`v2-61`).
 *
 * ## Why this file exists
 *
 * Uploads used to be partitioned by category and by nothing else.
 * `main.ts` mounted seven directories through `useStaticAssets`, so a file's
 * path recorded what *kind* of thing it was and never which community it
 * belonged to. Two things followed from that, and the second is the one that
 * made it urgent:
 *
 *  1. **A URL was the whole authorization.** `useStaticAssets` applies no
 *     guard, so a member of one community holding a URL from another could
 *     fetch it, as could anyone who had never signed in. Files could not be
 *     enumerated -- names are `<timestamp>-<random>.<ext>` and Express serves
 *     no directory listing -- but that is security by unguessable URL, and
 *     URLs leak the ordinary ways: a forwarded mail carrying a story image, a
 *     cached page, a shared link, browser history.
 *  2. **Deleting a community orphaned its files instead of erasing them.**
 *     `tenant-purge.ts` deletes rows, and the rows it deletes were the only
 *     record of which file belonged to the community being erased. A community
 *     erased at its own request left its members' photographs on the server
 *     with nothing anywhere that could identify them for cleanup. The sweep on
 *     2026-12-05 found 57 such files, 47.1 MB, and establishing that they were
 *     orphaned took three independent passes over a full `mysqldump` -- which
 *     is the cost of not having this file.
 *
 * So a file's owning community is now recorded in the one place that survives
 * the database: its path on disk, `<category>/<tenantId>/<name>`. That is what
 * makes the purge possible at all, and it is why the layout is not merely
 * tidier than the flat one.
 *
 * ## What a category decides
 *
 * `partition` and `access` are separate questions and are answered separately
 * below, because conflating them is how the original bug reads: "served to
 * anybody" and "belongs to nobody" are different faults that happened to have
 * the same cause.
 */

/**
 * Who may read a file in this category.
 *
 * `public` is not a synonym for "nothing checks" any more: a public category
 * is still resolved inside the asking host's tenant directory, so a public
 * file is public *within one community*. Crossing the boundary is a 404
 * whatever the access level.
 */
export type UploadAccess =
  /**
   * Readable without signing in. Two kinds of thing need this and neither is
   * negotiable:
   *
   *  - It is fetched by a third party that has no session. A community's logo
   *    and email-footer band appear in transactional mail, and Brevo mirrors
   *    images from its own servers rather than hot-linking ours -- a guarded
   *    `branding/` means every community's mail renders with broken images.
   *  - It is rendered before anyone has signed in, on the login, invite and
   *    story pages: branding again, and the preset avatars in the picker.
   *
   * `locations`, `achievements` and `custom-icons` are here because they were
   * already public and are community-facing artwork rather than anything a
   * member supplied about themselves. Tenant partitioning is the fix this item
   * owes them; requiring a session as well is a product decision nobody has
   * asked for, and it would be a silent behaviour change on every public page.
   */
  | 'public'
  /**
   * Readable by a signed-in user of the owning community. The session cookie
   * is host-only and `SameSite=strict`, so an `<img src="/api/uploads/...">`
   * on the community's own page carries it -- which is what makes this
   * workable for images at all, and is already proved by `profiles/`.
   */
  | 'member'
  /**
   * Readable by any signed-in user of any community, because the row that
   * points at the file is deliberately global. Only `reports/` is here; see
   * its entry for why that is not the hole it looks like.
   */
  | 'any-tenant-member';

export interface UploadCategory {
  /** The directory name, and the segment that appears in the stored URL. */
  readonly dir: string;
  /**
   * `true` when files live under `<dir>/<tenantId>/`, which is every category
   * but one. A partitioned category is erased by `purgeTenantUploads`; an
   * unpartitioned one is not, and has to say why it must outlive the community
   * that wrote it.
   */
  readonly partition: boolean;
  readonly access: UploadAccess;
}

/**
 * The eight categories, keyed by directory name.
 *
 * `profiles` is one of them now. It was the only category already behind a
 * route (`ProfilePhotosController`, pre-dating this item) and it had the right
 * idea; folding it in here means its guard, its cache header and its tenant
 * resolution are the same code as everything else's rather than the one place
 * that happened to get it right.
 */
export const UPLOAD_CATEGORIES: Readonly<Record<string, UploadCategory>> = {
  /** Restaurant photographs, uploaded by members or fetched by enrichment. */
  locations: { dir: 'locations', partition: true, access: 'public' },
  /** Achievement artwork, chosen by an admin and shown on public pages. */
  achievements: { dir: 'achievements', partition: true, access: 'public' },
  /** Admin-supplied icon artwork, referenced as `img:<path>`. */
  'custom-icons': { dir: 'custom-icons', partition: true, access: 'public' },
  /**
   * Logos, favicons, hero and error artwork, and the email footer band.
   *
   * **Deliberately public, and the decision belongs in a comment rather than
   * in the shape of a mount** (`v2-61`'s definition of done asks for exactly
   * this). A community's logo and footer band are embedded in every
   * transactional mail it sends, and Brevo fetches and re-hosts those images
   * from its own infrastructure with no cookie and no session. They are also
   * on the login and invite pages, which are by definition reached before
   * there is a session. Both are read by someone who cannot authenticate, so
   * the category cannot require authentication.
   *
   * What it *can* require, and now does, is that the request arrive on the
   * community's own host: a branding file is resolved under that tenant's
   * directory, so one community's artwork is not fetchable through another's
   * domain. That is the whole of the isolation available here, and it is
   * enough -- branding is published material. Nothing a member supplied about
   * themselves is in this directory.
   */
  branding: { dir: 'branding', partition: true, access: 'public' },
  /**
   * The preset avatars a community offers in its picker. Public because the
   * picker is reachable during registration, before the account exists.
   */
  avatars: { dir: 'avatars', partition: true, access: 'public' },
  /**
   * Members' own photographs. `member` since before this item -- see
   * `v2-71` for the fourteen hours in which the guard was working and
   * Cloudflare was serving the images to the open web regardless.
   */
  profiles: { dir: 'profiles', partition: true, access: 'member' },
  /**
   * Screenshots a member attached to community feedback.
   *
   * `member`, not `public`, and this is the category the old mount was
   * worst for: these are pictures members took of their own screens, which
   * is precisely the material most likely to show somebody else's name or
   * address. `v2-71` flagged this mount and `reports/` as the two to audit
   * first; the audit lands here, because neither was authenticated at all.
   */
  feedback: { dir: 'feedback', partition: true, access: 'member' },
  /**
   * Screenshots attached to a platform bug report.
   *
   * **The one unpartitioned category, because the row it belongs to is
   * global on purpose.** `system_reports` is in `GLOBAL_MODELS`: it is read
   * by every non-demo community's admins, and it has to outlive the community
   * it came from, so `reported_by_tenant_id` is nullable and a purge does not
   * touch it. Filing the screenshot under the reporting tenant would therefore
   * be wrong twice -- the directory would be erased while the report that
   * needs it survived, and admins of other communities, who are the intended
   * audience, could not resolve it.
   *
   * So it stays flat, and the isolation it gets is authentication rather than
   * partitioning: `any-tenant-member`. A signed-in user of any community who
   * holds the URL can fetch it. That is a real residual exposure and it is
   * chosen: the alternative that would close it is admin-only, and the member
   * who attached the screenshot has to see it in the compose form, where the
   * frontend renders the upload's own URL back as a preview. The bar that
   * matters is that a stranger with a leaked URL can no longer read it.
   *
   * In the model's own words: what crosses a boundary here is what its author
   * wrote in order to send it across one.
   */
  reports: { dir: 'reports', partition: false, access: 'any-tenant-member' },
};

export type UploadCategoryName = keyof typeof UPLOAD_CATEGORIES;

/** The category, or `null` for anything not in the registry above. */
export function uploadCategory(name: string): UploadCategory | null {
  return Object.prototype.hasOwnProperty.call(UPLOAD_CATEGORIES, name)
    ? UPLOAD_CATEGORIES[name]
    : null;
}

/** The partitioned categories -- the ones a tenant purge has to erase. */
export function partitionedCategories(): readonly UploadCategory[] {
  return Object.values(UPLOAD_CATEGORIES).filter((category) => category.partition);
}
