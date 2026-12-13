import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { UPLOAD_CATEGORIES } from '../../common/uploads/upload-categories';
import { tenantScopedStorage } from '../../common/uploads/upload-storage';
import { storedUrlFor } from '../../common/uploads/upload-paths';
import type { FileFilterCallback } from 'multer';
import type { Request } from 'express';
import { extname } from 'path';
import { FeedbackService } from './feedback.service';
import { CreateFeedbackDto } from './dto/create-feedback.dto';
import { CreateNoteDto } from './dto/create-note.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { FeedbackCategory, UserRole } from '../../database/enums';
import type { users as User } from '@prisma/client';
import { isElevatedRole } from '../../common/utils/roles.util';

const ALLOWED_IMAGE_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const ALLOWED_IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];

@Controller('feedback')
@UseGuards(JwtAuthGuard)
export class FeedbackController {
  constructor(private readonly feedbackService: FeedbackService) {}

  /**
   * This community's own board, which as of 2026-10-04 takes **comments only**.
   *
   * Rob moved the boundary: bugs and feature requests are about the *product*
   * and belong to whoever builds it, so they go to the global `system_reports`
   * board where every community can see them. A general comment is about this
   * community -- its venues, its schedule, its people -- and has no audience
   * outside it.
   *
   * Refused here rather than removed from `feedback_category`, because the
   * enum still describes **existing rows**. Those are deliberately left where
   * they are: their authors wrote them for this community's admins before any
   * of this existed, and moving them would retroactively widen an audience
   * nobody offered them a choice about.
   */
  @Post()
  create(@Body() dto: CreateFeedbackDto, @CurrentUser() user: User) {
    if (user.role === UserRole.NON_VALIDATED) {
      throw new ForbiddenException('Non-validated members cannot submit feedback');
    }
    if (dto.category !== FeedbackCategory.COMMENT) {
      throw new BadRequestException({
        message:
          'Bugs and feature requests go to the platform board, where every community can see ' +
          'them. This board is for comments about this community.',
        reason: 'use_system_reports',
      });
    }
    return this.feedbackService.create(dto, user.id);
  }

  @Post('images')
  @UseInterceptors(
    FileInterceptor('image', {
      // Into the asking community's own `feedback/<tenantId>/`, and behind a
      // guard that requires a signed-in member of that community (v2-61).
      //
      // This mount was `public` and flat, which made it the worst of the seven:
      // these are pictures members took of their own screens, which is
      // precisely the material most likely to show somebody else's name or
      // address, and anyone holding the URL could fetch them without signing
      // in at all. `v2-71` named this mount and the reports board as the two to
      // audit first; the audit is this line.
      storage: tenantScopedStorage(UPLOAD_CATEGORIES.feedback, 'feedback-'),
      limits: { fileSize: 8 * 1024 * 1024 },
      fileFilter: (_req: Request, file: Express.Multer.File, cb: FileFilterCallback) => {
        const ext = extname(file.originalname).toLowerCase();
        if (ALLOWED_IMAGE_MIME.includes(file.mimetype) && ALLOWED_IMAGE_EXT.includes(ext)) {
          cb(null, true);
        } else {
          cb(new Error('Only JPEG, PNG, WebP, and GIF images are allowed'));
        }
      },
    }),
  )
  uploadImage(
    @CurrentUser() user: User,
    @UploadedFile() file: Express.Multer.File,
  ): { url: string } {
    if (user.role === UserRole.NON_VALIDATED) {
      throw new ForbiddenException('Non-validated members cannot upload images');
    }
    if (!file) throw new BadRequestException('No image provided');
    return { url: storedUrlFor(UPLOAD_CATEGORIES.feedback, file.filename) };
  }

  @Get()
  findAll(
    @CurrentUser() user: User,
    @Query('category') category?: FeedbackCategory,
    @Query('sort') sort?: 'newest' | 'upvotes',
  ) {
    return this.feedbackService.findPublic(user.id, category, sort ?? 'newest');
  }

  @Get('mine')
  findMine(@CurrentUser() user: User) {
    return this.feedbackService.findMine(user.id);
  }

  @Get('my-stats')
  getMyStats(@CurrentUser() user: User) {
    return this.feedbackService.getMemberStats(user.id);
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: User) {
    const isAdmin = isElevatedRole(user.role);
    return this.feedbackService.findOne(id, user.id, isAdmin);
  }

  @Post(':id/upvote')
  toggleUpvote(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: User) {
    return this.feedbackService.toggleUpvote(id, user.id);
  }

  @Get(':id/notes')
  getNotes(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: User) {
    const isAdmin = isElevatedRole(user.role);
    return this.feedbackService.getNotes(id, user.id, isAdmin);
  }

  @Post(':id/notes')
  addNote(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateNoteDto,
    @CurrentUser() user: User,
  ) {
    if (user.role === UserRole.NON_VALIDATED) {
      throw new ForbiddenException('Non-validated members cannot add notes');
    }
    const isAdmin = isElevatedRole(user.role);
    return this.feedbackService.addNote(id, user.id, dto, isAdmin);
  }
}
