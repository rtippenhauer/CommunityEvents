/**
 * Erasing a community's uploaded files, alongside the rows that pointed at
 * them (`v2-61`).
 *
 * ## Why this has to exist, in the words of the bug it closes
 *
 * `purgeTenantRows` performed no filesystem operations whatsoever. It deleted
 * rows, in a carefully worked out order, and stopped -- and **the rows it
 * deleted were the only record of which file belonged to the community being
 * erased.** So a deletion did not erase a community's files, it orphaned
 * them: they stayed on disk, stayed publicly fetchable through the static
 * mounts, and nothing left anywhere could identify them for cleanup
 * afterwards. A community erased at its own request still had its members'
 * photographs on the server.
 *
 * Establishing which files those were, once, by hand, took a full `mysqldump`
 * and three independent passes over it -- raw, with quoted-printable soft
 * breaks unwrapped, and by filename stem -- because upload URLs are embedded
 * in rich text as well as held in columns. That is the cost of recovering the
 * ownership record after the fact, and it is why the fix is a path on disk
 * rather than a better delete query.
 *
 * ## Ordering, and why this runs after the rows and not inside the transaction
 *
 * The rows go first, in a transaction, and the directories go afterwards. The
 * filesystem is not transactional, so one of the two orders has to be chosen
 * deliberately:
 *
 *  - **Files first** means a failed or rolled-back transaction leaves a live
 *    community whose photographs are gone. The rows still point at them, so
 *    every image on every page is broken, and nothing can put them back.
 *  - **Rows first** means a failure between the two leaves files with no rows
 *    -- orphans, the condition this item is about, for the one tenant that was
 *    just deleted. Recovering from that is one `rm -rf` of a directory whose
 *    name is the tenant id, which is exactly the capability the new layout
 *    adds and which the flat layout did not have.
 *
 * Rows first, then. The second failure is recoverable by hand and the first is
 * not.
 */
import { rm } from 'fs/promises';
import { Logger } from '@nestjs/common';
import { tenantUploadDirs } from './upload-paths';

const logger = new Logger('TenantUploadPurge');

export interface UploadPurgeResult {
  /** Directories removed, by their path on disk -- what the audit entry records. */
  readonly removed: readonly string[];
  /** Directories that could not be removed, with the reason. */
  readonly failed: readonly { readonly dir: string; readonly error: string }[];
}

/**
 * Removes every upload directory belonging to `tenantId`.
 *
 * Only the partitioned categories, which is all of them but `reports/` -- a
 * bug report is in `GLOBAL_MODELS` and deliberately outlives the community
 * that filed it, so its screenshots are not filed under a community and are
 * not erased with one. See `upload-categories.ts`.
 *
 * **Never throws.** The caller has already committed the row deletion, and a
 * community whose rows are gone is deleted whether or not a directory could be
 * unlinked; raising here would report a failure for an operation that
 * succeeded, and the retry would find no rows to delete. A directory left
 * behind is logged and returned so the operator has the path, which is the one
 * thing the old code could not give them.
 */
export async function purgeTenantUploads(tenantId: number): Promise<UploadPurgeResult> {
  const removed: string[] = [];
  const failed: { dir: string; error: string }[] = [];

  for (const dir of tenantUploadDirs(tenantId)) {
    try {
      // `force` so a category the community never uploaded to is not an error:
      // most communities have files in two or three of the seven.
      await rm(dir, { recursive: true, force: true });
      removed.push(dir);
    } catch (err) {
      const error = (err as Error).message;
      failed.push({ dir, error });
      logger.error(`Could not remove uploads for tenant ${tenantId} at ${dir}: ${error}`);
    }
  }

  return { removed, failed };
}
