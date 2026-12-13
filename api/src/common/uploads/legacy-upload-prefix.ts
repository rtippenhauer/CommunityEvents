/**
 * Keeping `/api/uploads/...` resolving after `v2-61` moved serving behind a
 * route.
 *
 * ## Why a rewrite rather than a second route
 *
 * The seven `useStaticAssets` mounts answered on `/api/uploads/<category>/...`
 * -- outside the `api/v1` global prefix, because static assets are mounted on
 * the Express instance directly and never see it. That is therefore the prefix
 * in almost every upload URL the database already holds, including the ones
 * embedded in rich text (`about_story_html`, announcement bodies) where a
 * column-by-column rewrite could miss one. `v2-61` deliberately left every
 * stored URL alone so the migration moves files and touches no rows, which
 * means the old prefix has to keep working for good -- not as a deprecation
 * window.
 *
 * One line of URL rewriting, ahead of the router, is the whole of it. A second
 * controller on the legacy path would be a second place for the guard, the
 * tenant resolution and the cache header to be got right, which is exactly the
 * duplication this item spent its day removing.
 *
 * ## Why it is a function and not two lines in `main.ts`
 *
 * Because `test/utils/test-app.ts` hand-replicates the bootstrap, and a step
 * written only in `main.ts` is a step the e2e suite never exercises. That is
 * not hypothetical: this rewrite was written in `main.ts` first and the e2e
 * assertion for the legacy prefix failed, which is the good outcome -- the
 * alternative is a bootstrap step that works in the container and is untested,
 * or tested against an app that does not have it.
 */
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { CANONICAL_UPLOAD_PREFIX, LEGACY_UPLOAD_PREFIX } from './upload-paths';

/**
 * Maps the legacy upload prefix onto the real route's path.
 *
 * **Must be applied before `app.init()`.** An Express middleware registered on
 * the adapter runs ahead of Nest's router, so the rewrite happens before route
 * matching rather than after it has already failed.
 *
 * It rewrites the path and nothing else: the request then goes through
 * `UploadsController` like any other, with the same guard, the same tenant
 * resolution and the same cache header. A rewrite that routed around any of
 * those would be a way back to the public mounts.
 */
export function useLegacyUploadPrefix(app: NestExpressApplication): void {
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (req.url.startsWith(LEGACY_UPLOAD_PREFIX)) {
      req.url = CANONICAL_UPLOAD_PREFIX + req.url.slice(LEGACY_UPLOAD_PREFIX.length);
    }
    next();
  });
}
