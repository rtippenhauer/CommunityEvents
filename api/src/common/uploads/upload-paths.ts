/**
 * Where an uploaded file lives on disk, and the URL it is stored under
 * (`v2-61`). Pure: no DOM, no database, no request -- every caller passes the
 * tenant in, including the ones that have no request to read it from.
 *
 * ## The stored URL does not change, and that is the point
 *
 * The obvious way to put a community in an upload's path is to put it in the
 * URL too. This does not, for one reason: **every upload URL already in the
 * database would have to be rewritten, and some of them are not in columns.**
 * `about_story_html` and announcement bodies embed upload URLs inside rich
 * text, which is the same trap the 2026-12-05 orphan sweep had to work around
 * -- it searched a full `mysqldump` for filename-shaped tokens rather than a
 * hand-listed set of columns, precisely because a column list would have
 * missed them. A migration that rewrites text is a migration that can miss a
 * reference, and a missed reference is a broken photograph.
 *
 * So the URL stays `.../uploads/<category>/<filename>` and the tenant is
 * resolved from the asking host instead. That makes the migration a pure
 * filesystem move, with the database read but never written, and it makes a
 * cross-tenant request **404 by construction**: the file is looked for under
 * the asking tenant's directory, where another community's file simply is not.
 * Nothing has to remember to compare two tenant ids, and nothing answers 403,
 * which would confirm the file exists somewhere.
 *
 * ## Two prefixes, both of which have to keep working
 *
 * The database holds both, because the two serving mechanisms predating this
 * item disagreed:
 *
 *  - `/api/uploads/<category>/...` -- the seven `useStaticAssets` mounts.
 *    Static assets are mounted on the Express instance directly and never see
 *    the `api/v1` global prefix.
 *  - `/api/v1/uploads/profiles/...` -- `ProfilePhotosController`, a real Nest
 *    route, which therefore does.
 *
 * `CANONICAL_UPLOAD_PREFIX` is what new uploads are stored under and is the
 * route's real path. `LEGACY_UPLOAD_PREFIX` is rewritten onto it by one line
 * in `main.ts`, so the hundreds of rows holding the older shape resolve
 * without being touched.
 */
import { basename, join } from 'path';
import { extname } from 'path';
import { uploadCategory, UPLOAD_CATEGORIES, type UploadCategory } from './upload-categories';

/** Where new uploads are stored, and the path the serving route answers on. */
export const CANONICAL_UPLOAD_PREFIX = '/api/v1/uploads/';

/** The `useStaticAssets` shape, rewritten onto the canonical one in `main.ts`. */
export const LEGACY_UPLOAD_PREFIX = '/api/uploads/';

/**
 * The uploads root.
 *
 * Read from the environment at each call rather than captured once: the
 * container sets `UPLOAD_PATH`, the e2e harness points it at a temporary
 * directory per run, and a module-level constant would freeze whichever was
 * set when the file was first imported.
 */
export function uploadRoot(): string {
  return process.env.UPLOAD_PATH ?? '/app/uploads';
}

/**
 * The directory a category's files live in for one community.
 *
 * `reports` is unpartitioned, so its tenant argument is ignored -- see the
 * category's entry for why a global row cannot have its attachments filed
 * under a community that may be erased.
 */
export function uploadDir(category: UploadCategory, tenantId: number, root = uploadRoot()): string {
  return category.partition ? join(root, category.dir, String(tenantId)) : join(root, category.dir);
}

/**
 * The full path of one file, or `null` if the filename could escape the
 * directory.
 *
 * **Reads stay permissive.** The check is `basename` plus a rejection of the
 * two names that traverse, not a character allow-list: filenames written by
 * this application are `<timestamp>-<random>.<ext>`, but v1's import carried
 * in names nobody chose, and tightening a read is how existing data becomes
 * unviewable.
 */
export function uploadFilePath(
  category: UploadCategory,
  tenantId: number,
  filename: string,
  root = uploadRoot(),
): string | null {
  const name = basename(filename);
  if (!name || name === '.' || name === '..' || name.includes('\0')) return null;
  return join(uploadDir(category, tenantId, root), name);
}

/** The URL a freshly written file is recorded under. */
export function storedUrlFor(category: UploadCategory, filename: string): string {
  return `${CANONICAL_UPLOAD_PREFIX}${category.dir}/${filename}`;
}

/**
 * The category and filename a stored URL names, or `null` when the URL is not
 * one of ours.
 *
 * Accepts both prefixes, because both are in the database. Returns `null` for
 * the frontend's bundled `/avatars/bear-*.png` assets and for anything
 * off-site, which is what the callers that delete files key on -- an avatar
 * that ships in the image must never be unlinked.
 */
export function parseUploadUrl(
  url: string | null | undefined,
): { category: UploadCategory; filename: string } | null {
  if (!url) return null;
  const rest = url.startsWith(CANONICAL_UPLOAD_PREFIX)
    ? url.slice(CANONICAL_UPLOAD_PREFIX.length)
    : url.startsWith(LEGACY_UPLOAD_PREFIX)
      ? url.slice(LEGACY_UPLOAD_PREFIX.length)
      : null;
  if (rest === null) return null;

  const slash = rest.indexOf('/');
  if (slash <= 0) return null;
  const category = uploadCategory(rest.slice(0, slash));
  if (!category) return null;

  // Whatever follows the category is the filename. A migrated path never has
  // another slash in it, but a URL written by hand might, and `basename` is
  // the same answer the serving route reaches.
  const filename = basename(
    rest
      .slice(slash + 1)
      .split('?')[0]
      .split('#')[0],
  );
  if (!filename || filename === '.' || filename === '..') return null;
  return { category, filename };
}

/**
 * The disk path a stored URL resolves to for a given community, or `null` if
 * the URL is not ours.
 *
 * The tenant is an argument and not read from the ambient context on purpose:
 * `HardDeleteTask` and the purge walk users across communities under
 * `runUnscoped`, so the only correct answer is the one the row carries.
 */
export function diskPathForStoredUrl(
  url: string | null | undefined,
  tenantId: number,
  root = uploadRoot(),
): string | null {
  const parsed = parseUploadUrl(url);
  if (!parsed) return null;
  return uploadFilePath(parsed.category, tenantId, parsed.filename, root);
}

/**
 * Every directory a community's uploads occupy -- what `purgeTenantUploads`
 * removes. Derived from the registry, so a category added later is erased
 * without anyone remembering to add it here.
 */
export function tenantUploadDirs(tenantId: number, root = uploadRoot()): string[] {
  return Object.values(UPLOAD_CATEGORIES)
    .filter((category) => category.partition)
    .map((category) => uploadDir(category, tenantId, root));
}

/**
 * The name a new upload is given: a timestamp, a random run of digits, and
 * the original extension.
 *
 * Lifted unchanged from the eight `diskStorage` blocks that each had their own
 * copy of it. Collision-resistant rather than collision-proof, which is what
 * it always was; what matters more is that it discards the client's filename,
 * since that is attacker-supplied and ends up in a path.
 */
export function randomUploadFilename(originalName: string): string {
  const unique = `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
  return `${unique}${extname(originalName)}`;
}

/**
 * The pattern a stored attachment reference must match, for a DTO to validate.
 *
 * **Both prefixes, deliberately.** Rows written before `v2-61` carry
 * `/api/uploads/`, rows written after it carry `/api/v1/uploads/`, and a
 * ticket may cite either -- an older screenshot re-attached to a new report is
 * the ordinary case. A pattern accepting only the new shape rejects the
 * history; one accepting only the old shape rejects every new upload, which is
 * what shipped and what broke both boards: the upload succeeded, the URL came
 * back correct, and submitting the ticket answered "images must be uploaded
 * here first" for any screenshot at all.
 *
 * Built here rather than written at each DTO because that is the third time a
 * hand-written prefix has had to be found and corrected (`SetAvatarDto`,
 * `toAnonSafeUser`, and these two). A regex literal also hides from a search
 * for the prefix: `\/api\/uploads\/` does not match a grep for
 * `/api/uploads/`, which is precisely how these two survived the sweep.
 *
 * **Not a URL, and no slash past the prefix.** These render as `<img src>` in
 * front of a community's admins, so an arbitrary URL would be a tracking pixel
 * or a way to put a chosen image on their screen. Only a filename one of this
 * app's own upload routes produced is accepted, and the character class
 * excludes `/`, so it cannot be walked out of the category directory. The
 * tenant never appears here: it is in the path on disk, not in the URL.
 */
export function attachmentPathPattern(category: UploadCategory): RegExp {
  return new RegExp(`^/api(?:/v1)?/uploads/${category.dir}/[A-Za-z0-9._-]+$`);
}
