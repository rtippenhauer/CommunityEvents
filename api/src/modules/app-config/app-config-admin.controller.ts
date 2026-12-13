import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { UPLOAD_CATEGORIES } from '../../common/uploads/upload-categories';
import { tenantScopedStorage } from '../../common/uploads/upload-storage';
import { storedUrlFor } from '../../common/uploads/upload-paths';
import type { FileFilterCallback } from 'multer';
import { extname } from 'path';
import { AppConfigService } from './app-config.service';
import { UpdateAppConfigDto } from './dto/update-app-config.dto';
import { BulkUpdateAppConfigDto } from './dto/bulk-update-app-config.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { UserRole } from '../../database/enums';
import type { users as User } from '@prisma/client';

const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const ALLOWED_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];

/**
 * The upload ceiling, named rather than inlined because the message quotes it.
 *
 * A rejected upload used to be indistinguishable from any other failure: the
 * filter below called back with a plain `Error`, which Nest renders as a 500
 * "Internal server error", and an oversized file raised a `MulterError` nobody
 * caught, which rendered the same. The admin screen then showed "Failed to
 * upload image" for a HEIC from a phone, a 6MB PNG and a dropped connection
 * alike -- three different things to do about it and no way to tell which.
 */
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

// Maps the :slot route param to its app_config key. The frontend falls back to
// its compiled-in default asset whenever the stored value is empty.
const BRAND_IMAGE_SLOTS: Record<
  string,
  | 'brand_logo_url'
  | 'brand_splash_url'
  | 'brand_error_url'
  | 'brand_icon_url'
  | 'brand_story_url'
  | 'brand_hero_url'
  | 'brand_email_footer_url'
> = {
  logo: 'brand_logo_url',
  splash: 'brand_splash_url',
  // The backdrop behind every error page (v2-10). It used to be a fixed image
  // with no setting at all, so a member of any community met DinnerBears'
  // artwork whenever anything went wrong.
  error: 'brand_error_url',
  icon: 'brand_icon_url',
  story: 'brand_story_url',
  // The photograph behind the home-page hero (v2-14). Optional everywhere:
  // unset, the hero renders on the plain surface exactly as before.
  hero: 'brand_hero_url',
  // The band at the bottom of every transactional email (v2-55). A wide
  // graphic: it renders at the card's full 600px, so the slot is sized for a
  // banner rather than the square-ish marks the other slots take.
  emailFooter: 'brand_email_footer_url',
};

// Into the asking community's own `branding/<tenantId>/` (v2-61). The category
// stays publicly readable -- Brevo re-hosts a logo from a mail with no session
// and the login page renders one before there is one -- but a community's
// artwork is no longer reachable through another community's domain. See
// `upload-categories.ts`, where that decision is argued rather than inherited
// from the shape of a static mount.
const brandImageStorage = tenantScopedStorage(UPLOAD_CATEGORIES.branding);

const imageFilter = (
  _req: any,
  file: Express.Multer.File,
  cb: FileFilterCallback,
): void => {
  const ext = extname(file.originalname).toLowerCase();
  if (ALLOWED_MIME.includes(file.mimetype) && ALLOWED_EXT.includes(ext)) {
    cb(null, true);
    return;
  }
  // A BadRequestException, not an Error: multer hands whatever it is to Nest
  // unchanged, and only an HttpException carries a status and a message the
  // client is allowed to see. Naming the rejected type matters because the
  // common case is a phone photo -- HEIC looks like a normal image everywhere
  // except here.
  cb(
    new BadRequestException(
      `${ext || file.mimetype} is not a supported image. Use JPEG, PNG, WebP or GIF.`,
    ),
  );
};

@Controller('admin/config')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AppConfigAdminController {
  constructor(private readonly appConfigService: AppConfigService) {}

  @Get('legal')
  getLegalConfig() {
    return this.appConfigService.getLegalConfig();
  }

  @Get('site-settings')
  getSiteSettings() {
    return this.appConfigService.getSiteSettings();
  }

  // Replaces this community's Terms and Privacy Policy with the platform
  // templates and un-confirms them. Declared before the generic ':key' routes
  // for the usual reason, though it is also the only POST among them.
  @Post('legal/restore-defaults')
  async restoreLegalDefaults(@CurrentUser() user: User) {
    await this.appConfigService.restoreLegalDefaults(user.id);
    return this.appConfigService.getLegalConfig();
  }

  // Uploads a brand image (logo | splash | icon), stores it under the asking
  // community's own `branding/<tenantId>/` (v2-61), and records the resulting
  // path in the matching app_config row. The unique filename doubles as cache-busting — a new
  // upload yields a new URL, so clients never serve a stale cached image.
  @Post('branding/image/:slot')
  @UseInterceptors(
    FileInterceptor('image', {
      storage: brandImageStorage,
      fileFilter: imageFilter,
      limits: { fileSize: MAX_UPLOAD_BYTES },
    }),
  )
  async uploadBrandImage(
    @Param('slot') slot: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: User,
    @Req() req: Request,
  ) {
    const key = BRAND_IMAGE_SLOTS[slot];
    if (!key) throw new BadRequestException('Unknown brand image slot');
    // Multer drops an oversized file silently -- it aborts the stream, leaves
    // `file` undefined and does NOT raise through the filter path, so without
    // this the handler reads as "no file chosen". The two cases are told apart
    // by whether the request carried a body at all.
    if (!file) {
      const declared = Number(req.headers['content-length'] ?? 0);
      if (declared > MAX_UPLOAD_BYTES) {
        throw new BadRequestException(
          `That image is ${(declared / 1024 / 1024).toFixed(1)}MB. The limit is ` +
            `${MAX_UPLOAD_BYTES / 1024 / 1024}MB -- save it as JPEG or WebP, or at a smaller size.`,
        );
      }
      throw new BadRequestException('No image uploaded');
    }
    const url = storedUrlFor(UPLOAD_CATEGORIES.branding, file.filename);
    await this.appConfigService.updateConfigValue(key, url, user.id);
    return { value: url };
  }

  // Clears a brand image override, reverting that slot to the compiled-in
  // default asset (stores an empty string rather than deleting the row).
  @Patch('branding/image/:slot/reset')
  async resetBrandImage(@Param('slot') slot: string, @CurrentUser() user: User) {
    const key = BRAND_IMAGE_SLOTS[slot];
    if (!key) throw new BadRequestException('Unknown brand image slot');
    await this.appConfigService.updateConfigValue(key, '', user.id);
    return { value: '' };
  }

  // Saves many keys in one request — used by /admin/settings' single Save
  // button, which previously fired one PATCH per field and could trip the
  // global write-rate-limit on a double-click or retry (see AppConfigService
  // .updateConfigValues for detail).
  @Patch('bulk')
  bulkUpdate(@Body() dto: BulkUpdateAppConfigDto, @CurrentUser() user: User) {
    return this.appConfigService.updateConfigValues(dto.entries, user.id);
  }

  @Patch(':key')
  update(
    @Param('key') key: string,
    @Body() dto: UpdateAppConfigDto,
    @CurrentUser() user: User,
  ) {
    return this.appConfigService.updateConfigValue(key, dto.value, user.id);
  }
}
