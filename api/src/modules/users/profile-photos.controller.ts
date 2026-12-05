import { Controller, Get, NotFoundException, Param, Res, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { existsSync } from 'fs';
import { basename, join } from 'path';
import type { Response } from 'express';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { users as User } from '@prisma/client';

// Unlike location photos, achievement icons, and custom icons (all served as
// static assets — see main.ts), uploaded profile photos are streamed through
// this route so they're only viewable by signed-in members, not the open web.
//
// **The guard alone is not enough, and was not** (v2-71). Until 2026-12-05 the
// response carried `res.sendFile`'s default `Cache-Control: public`, so
// Cloudflare cached the image the first time a signed-in member viewed it and
// then served it to anyone who asked, unauthenticated, for hours. The guard
// was working the whole time: a request for a file that does not exist
// returned 401, and so did the same URL with a cache-busting query string. The
// bare URL — the only one the app or a person ever requests — returned 200 from
// the edge. An authenticated response that is publicly cacheable is a public
// response, so the header below is part of the authorization, not an
// optimisation, and `cacheControl: false` stops sendFile putting its own back.
@Controller('uploads/profiles')
export class ProfilePhotosController {
  constructor(private readonly config: ConfigService) {}

  @Get(':filename')
  @UseGuards(OptionalJwtAuthGuard)
  getPhoto(
    @Param('filename') filename: string,
    @CurrentUser() user: User | null,
    @Res() res: Response,
  ): void {
    if (!user) throw new UnauthorizedException();

    const uploadPath = this.config.get<string>('UPLOAD_PATH', '/app/uploads');
    const filePath = join(uploadPath, 'profiles', basename(filename));
    if (!existsSync(filePath)) throw new NotFoundException();

    res.setHeader('Cache-Control', 'private, no-store');
    res.sendFile(filePath, { cacheControl: false });
  }
}
