import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { UPLOAD_CATEGORIES } from '../../common/uploads/upload-categories';
import { tenantScopedStorage } from '../../common/uploads/upload-storage';
import { storedUrlFor } from '../../common/uploads/upload-paths';
import type { FileFilterCallback } from 'multer';
import { extname } from 'path';
import { AvatarsService } from './avatars.service';
import { UpdateAvatarLabelDto } from './dto/update-avatar.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { UserRole } from '../../database/enums';

const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const ALLOWED_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];

// Into the asking community's own `avatars/<tenantId>/` (v2-61). `avatar` has
// been a scoped model since v2-47 -- a community's picker is its own -- and
// this is the storage catching up with the rows.
const avatarStorage = tenantScopedStorage(UPLOAD_CATEGORIES.avatars);

const imageFilter = (_req: any, file: Express.Multer.File, cb: FileFilterCallback): void => {
  const ext = extname(file.originalname).toLowerCase();
  if (ALLOWED_MIME.includes(file.mimetype) && ALLOWED_EXT.includes(ext)) {
    cb(null, true);
  } else {
    cb(new Error('Only JPEG, PNG, WebP, and GIF images are allowed'));
  }
};

@Controller('admin/avatars')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AvatarsAdminController {
  constructor(private readonly avatarsService: AvatarsService) {}

  @Get()
  list() {
    return this.avatarsService.getManifest();
  }

  // Uploads a preset avatar image, stores it under /api/uploads/avatars/, and
  // records it in the avatar table. The unique filename doubles as cache-busting.
  @Post()
  @UseInterceptors(
    FileInterceptor('image', {
      storage: avatarStorage,
      fileFilter: imageFilter,
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  async upload(
    @UploadedFile() file: Express.Multer.File,
    @Body('label') label?: string,
  ) {
    if (!file) throw new BadRequestException('No image uploaded');
    const cleanLabel = (label ?? '').trim() || 'Avatar';
    const path = storedUrlFor(UPLOAD_CATEGORIES.avatars, file.filename);
    return this.avatarsService.create(path, cleanLabel);
  }

  @Patch(':id')
  updateLabel(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateAvatarLabelDto) {
    return this.avatarsService.updateLabel(id, dto.label);
  }

  @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number) {
    await this.avatarsService.remove(id);
    return { deleted: true };
  }
}
