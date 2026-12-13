import {
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { existsSync } from 'fs';
import type { Request, Response } from 'express';
import type { users as User } from '@prisma/client';
import { OptionalJwtAuthGuard } from '../guards/optional-jwt-auth.guard';
import { CurrentUser } from '../decorators/current-user.decorator';
import { uploadCategory, type UploadCategory } from './upload-categories';
import { uploadFilePath } from './upload-paths';

/**
 * The one route that serves an uploaded file (`v2-61`).
 *
 * It replaces the seven `useStaticAssets` mounts in `main.ts` and absorbs
 * `ProfilePhotosController`, which was the only category already behind a
 * route. `useStaticAssets` cannot do what the definition of done asks for --
 * it applies no guard and resolves nothing -- so these paths stop being static
 * mounts.
 *
 * ## Three things happen here, and the order matters
 *
 * 1. **The category is looked up in the registry.** An unknown segment is a
 *    404 before anything touches the filesystem. The old mounts gave this for
 *    free by only existing for seven names; a `:category` parameter does not,
 *    and a path segment is attacker-supplied.
 * 2. **The tenant comes from the host, never from the URL.** `TenantMiddleware`
 *    has already resolved it or the request would have 404'd, so `req.tenant`
 *    is set. The file is then looked for under *that* community's directory,
 *    which is why a cross-tenant request is a **404 by construction** rather
 *    than by comparison: another community's file is not in the directory we
 *    look in. Nothing has to remember to compare two ids, and nothing answers
 *    403 -- which would confirm the file exists somewhere.
 * 3. **The access level is checked**, and then the cache header is set as part
 *    of the authorization rather than as an optimisation.
 *
 * ## The cache header is part of the authorization
 *
 * `v2-71` is the whole argument and it cost fourteen hours of a members-only
 * profile photo being served to the open web: the guard was working, and
 * `res.sendFile`'s default `Cache-Control` let Cloudflare cache the image on
 * the first signed-in view and hand it to anybody afterwards. An authenticated
 * response that is publicly cacheable is a public response. So every non-public
 * category gets `private, no-store`, and `cacheControl: false` stops `sendFile`
 * putting its own header back.
 *
 * A public category *is* cacheable, and safely, even though the URL does not
 * name the tenant: an HTTP cache keys on the full target URI, host included,
 * and Cloudflare's default cache key does the same. Two communities' files
 * therefore never share a cache entry. It is set to revalidate, which is what
 * `express.static`'s defaults effectively did before this route existed --
 * keeping the behaviour of the public mounts unchanged was deliberate.
 */
@Controller('uploads')
export class UploadsController {
  @Get(':category/:filename')
  @UseGuards(OptionalJwtAuthGuard)
  serve(
    @Param('category') categoryName: string,
    @Param('filename') filename: string,
    @CurrentUser() user: User | null,
    @Req() req: Request,
    @Res() res: Response,
  ): void {
    const category = uploadCategory(categoryName);
    if (!category) throw new NotFoundException();

    this.authorize(category, user, req);

    // Always set, since TenantMiddleware 404s an unresolved host before any
    // handler runs. The fallback exists so that a mistake in that ordering
    // cannot silently resolve files out of a directory named `undefined`.
    const tenantId = req.tenant?.id;
    if (tenantId === undefined) throw new NotFoundException();

    const filePath = uploadFilePath(category, tenantId, filename);
    if (!filePath || !existsSync(filePath)) throw new NotFoundException();

    res.setHeader(
      'Cache-Control',
      category.access === 'public' ? 'public, max-age=0, must-revalidate' : 'private, no-store',
    );
    res.sendFile(filePath, { cacheControl: false });
  }

  /**
   * Refuses a request the category's access level does not allow.
   *
   * `UnauthorizedException` rather than `NotFoundException` for a missing
   * session, matching what `ProfilePhotosController` has always answered: 401
   * tells the frontend to sign in, and the existence of a *path* under
   * `profiles/` was never a secret worth protecting -- the filename is.
   */
  private authorize(category: UploadCategory, user: User | null, req: Request): void {
    switch (category.access) {
      case 'public':
        return;

      case 'member':
        if (!user) throw new UnauthorizedException();
        // Defence in depth, and deliberately kept even though two other
        // things already stop it. The case is a session minted for community A
        // presented to community B's host: the cookie is host-only, so it is
        // not sent across domains at all, and `login_sessions` is scoped, so
        // the lookup that validates the token would not find the session under
        // B. But `JwtStrategy` then reads the user with `findUnique({ id })`,
        // which gives the scoping extension nothing to narrow -- the one line
        // in the chain that would resolve a foreign member happily. One
        // compare here is cheaper than relying on the two layers above it
        // staying as they are.
        if (req.tenant && user.tenantId !== req.tenant.id) throw new ForbiddenException();
        return;

      case 'any-tenant-member':
        if (!user) throw new UnauthorizedException();
        return;
    }
  }
}
