import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { FileInterceptor } from '@nestjs/platform-express';
import { UPLOAD_CATEGORIES } from '../../common/uploads/upload-categories';
import { tenantScopedStorage } from '../../common/uploads/upload-storage';
import { storedUrlFor } from '../../common/uploads/upload-paths';
import type { Request } from 'express';
import type { FileFilterCallback } from 'multer';
import { extname } from 'path';
import { Response } from 'express';
import { UsersService } from './users.service';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { SetAvatarDto } from './dto/set-avatar.dto';
import { UpdateNotificationPrefsDto } from './dto/update-notification-prefs.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { RequireFeature } from '../../common/decorators/require-feature.decorator';
import { EmailService } from '../email/email.service';
import { AppConfigService } from '../app-config/app-config.service';
import { EmailStatus, SuppressionReason, UserRole } from '../../database/enums';
import type { users as User } from '@prisma/client';
import { ConfigService } from '@nestjs/config';
import {
  ACCESS_TOKEN_COOKIE,
  legacyCookieDomainsForHost,
  staleAccessTokenCookieVariants,
} from '../../common/utils/auth-cookie.util';

const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp'];
const ALLOWED_EXT = ['.jpg', '.jpeg', '.png', '.webp'];

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  private readonly legacyCookieDomain: string;

  constructor(
    private readonly usersService: UsersService,
    private readonly emailService: EmailService,
    private readonly appConfig: AppConfigService,
    configService: ConfigService,
  ) {
    // Only ever used to clear the pre-v2-6 domain-scoped cookie; nothing sets
    // one any more. Same default as AuthController's, so the two cannot name
    // different domains and leave a cookie behind.
    const appUrl = configService.get<string>('APP_URL', 'http://localhost:8081');
    this.legacyCookieDomain = configService.get<string>(
      'BASE_DOMAIN',
      new URL(appUrl).hostname.replace(/^www\./, ''),
    );
  }

  @Get('me')
  getProfile(@CurrentUser() user: User) {
    return this.usersService.findById(user.id);
  }

  @Delete('me')
  @HttpCode(204)
  async deleteSelf(
    @CurrentUser() user: User,
    @Body() body: { confirm?: string },
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    if (body?.confirm !== 'DELETE') {
      throw new BadRequestException('confirm must be "DELETE"');
    }
    await this.usersService.softDeleteSelf(user);
    // Every variant, not just the host-only one. This cleared `{ path: '/' }`
    // alone while login was still setting a domain-scoped cookie, which meant
    // deleting your own account left the session cookie in the browser -- it
    // only stopped working because the account was gone, not because the cookie
    // was removed.
    const domains = [...legacyCookieDomainsForHost(res.req?.hostname), this.legacyCookieDomain];
    for (const options of staleAccessTokenCookieVariants(domains)) {
      res.clearCookie(ACCESS_TOKEN_COOKIE, options);
    }
  }

  @Get('members')
  @RequireFeature('feature_members')
  getMembers(@CurrentUser() user: User, @Query('sort') sort?: string) {
    const sortParam = sort === 'alpha' ? 'alpha' : 'newest';
    return this.usersService.findMembers(user.role, sortParam);
  }

  @Get(':id')
  getMemberProfile(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() viewer: User,
  ) {
    return this.usersService.findMemberProfile(id, viewer.id, viewer.role);
  }

  @Patch('me')
  updateProfile(@CurrentUser() user: User, @Body() dto: UpdateProfileDto) {
    return this.usersService.updateProfile(user, dto);
  }

  @Post('me/photo')
  @UseInterceptors(
    FileInterceptor('photo', {
      // Into the asking community's own `profiles/<tenantId>/` (v2-61).
      // Already the only guarded category before this item; now it is guarded
      // by the same code as the other seven rather than by the one controller
      // that happened to get it right.
      storage: tenantScopedStorage(UPLOAD_CATEGORIES.profiles),
      limits: { fileSize: 5 * 1024 * 1024 },
      fileFilter: (_req: Request, file: Express.Multer.File, cb: FileFilterCallback) => {
        const ext = extname(file.originalname).toLowerCase();
        if (ALLOWED_MIME.includes(file.mimetype) && ALLOWED_EXT.includes(ext)) {
          cb(null, true);
        } else {
          cb(new Error('Only JPEG, PNG, and WebP images are allowed'));
        }
      },
    }),
  )
  async uploadPhoto(
    @CurrentUser() user: User,
    @UploadedFile() file: Express.Multer.File,
  ): Promise<{ url: string }> {
    const url = storedUrlFor(UPLOAD_CATEGORIES.profiles, file.filename);
    await this.usersService.updatePhotoPath(user.id, url);
    return { url };
  }

  @Post('me/avatar')
  selectAvatar(
    @CurrentUser() user: User,
    @Body() dto: SetAvatarDto,
  ): Promise<{ url: string }> {
    return this.usersService.setAvatar(user.id, dto.avatarPath);
  }

  @Get('me/notification-prefs')
  getNotificationPrefs(@CurrentUser() user: User) {
    return this.emailService.getNotificationPrefs(user.id);
  }

  @Patch('me/notification-prefs')
  updateNotificationPrefs(@CurrentUser() user: User, @Body() dto: UpdateNotificationPrefsDto) {
    return this.emailService.updateNotificationPrefs(user.id, dto);
  }

  @Post('me/unsubscribe')
  async unsubscribe(@CurrentUser() user: User): Promise<{ message: string }> {
    await this.usersService.updateEmailStatus(user.id, EmailStatus.UNSUBSCRIBED);
    await this.emailService.suppress(user.email, SuppressionReason.UNSUBSCRIBED);
    return {
      message: `You have been unsubscribed from ${await this.appConfig.brandName()} emails.`,
    };
  }

  @Post('me/resubscribe')
  async resubscribe(@CurrentUser() user: User): Promise<{ message: string }> {
    if (user.emailStatus === EmailStatus.COMPLAINED) {
      return { message: 'Spam complaints cannot be self-reversed. Please contact us.' };
    }
    await this.usersService.updateEmailStatus(user.id, EmailStatus.ACTIVE);
    await this.emailService.removeSuppression(user.email);
    return {
      message: `You have been resubscribed to ${await this.appConfig.brandName()} emails.`,
    };
  }

  @Patch(':id/validate')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MODERATOR)
  validateMember(@Param('id', ParseIntPipe) id: number) {
    return this.usersService.validateMember(id);
  }
}
