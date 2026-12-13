import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import type { ExistingEventsMode } from '../../../common/tenant/timezone-change.service';

export class UpdateCommunityTimeZoneDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  timezone!: string;

  /**
   * What to do with the events already on the calendar (v2-98).
   *
   * **Required whenever the change would touch one**, and the request is
   * refused without it rather than defaulting. Either answer silently rewrites
   * or silently moves somebody's dinners, so an older client that does not know
   * to ask must fail loudly instead of picking for the admin. Optional only
   * when nothing is affected, where both modes do the same nothing.
   */
  @IsIn(['keep_clock', 'keep_instant'])
  @IsOptional()
  existingEvents?: ExistingEventsMode;
}
