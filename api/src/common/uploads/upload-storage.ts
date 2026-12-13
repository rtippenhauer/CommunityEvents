/**
 * The multer storage engine every upload route uses (`v2-61`).
 *
 * ## Why one factory and not eight `diskStorage` blocks
 *
 * There were eight, in eight files, and each was the same twelve lines: a
 * `destination` that joined `UPLOAD_PATH` with a category name and `mkdirSync`'d
 * it, and a `filename` that was character-for-character identical everywhere.
 * That duplication is what made the original bug uniform -- not one of the
 * eight recorded the community, because none of them was the place where the
 * question got asked. Adding the tenant to one of them and missing another
 * would have produced a half-migrated layout, which is worse than the flat one
 * because the purge would then be *almost* complete.
 *
 * So the directory is computed in one function, from the registry, and it
 * refuses rather than guesses when there is no tenant to compute it from.
 */
import { diskStorage, type StorageEngine } from 'multer';
import { mkdirSync } from 'fs';
import type { Request } from 'express';
import { InternalServerErrorException } from '@nestjs/common';
import type { UploadCategory } from './upload-categories';
import { randomUploadFilename, uploadDir } from './upload-paths';

/**
 * A `diskStorage` engine that writes into the asking community's directory.
 *
 * The tenant is read from `req.tenant`, which `TenantMiddleware` sets ahead of
 * every route -- the same source the serving route reads, which is what keeps
 * the write and the read agreeing. An upload with no resolved tenant **fails**
 * rather than landing somewhere: a file written outside a tenant directory is
 * exactly the orphan this item exists to stop creating, and it would be
 * unreachable anyway, since the serving route only ever looks inside one.
 *
 * That failure mode is not hypothetical. The ten root-level files the
 * 2026-12-05 sweep found were written by two upload routes whose destination
 * was the uploads root, returned under a URL nothing served, and were never
 * reachable for the four months they sat there. Nothing noticed because
 * writing a file somewhere useless looks exactly like writing it correctly.
 */
export function tenantScopedStorage(
  category: UploadCategory,
  /**
   * Prepended to the generated name. Two categories use one: `feedback-` and
   * `report-`, from when both boards' screenshots were expected to share a
   * directory. They no longer do, so the prefix buys nothing but legibility in
   * a directory listing -- kept because every existing filename has it, and a
   * category whose files are half prefixed is harder to reason about than one
   * that is consistently either.
   */
  prefix = '',
): StorageEngine {
  return diskStorage({
    destination: (req: Request, _file, cb) => {
      const tenantId = req.tenant?.id;
      if (tenantId === undefined) {
        cb(
          new InternalServerErrorException(
            'Upload reached storage with no community resolved for the request.',
          ),
          '',
        );
        return;
      }
      const dest = uploadDir(category, tenantId);
      try {
        mkdirSync(dest, { recursive: true });
      } catch (err) {
        cb(err as Error, '');
        return;
      }
      cb(null, dest);
    },
    filename: (_req, file, cb) => {
      cb(null, `${prefix}${randomUploadFilename(file.originalname)}`);
    },
  });
}
