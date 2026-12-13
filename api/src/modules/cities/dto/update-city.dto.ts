import { IsIn, IsInt, IsOptional, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';
import type { ExistingEventsMode } from '../../../common/tenant/timezone-change.service';

export class UpdateCityDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @IsOptional()
  name?: string;

  /**
   * This city's own timezone, overriding its community's (v2-98).
   *
   * **Three states, not two.** Omitted leaves it alone, an explicit `null`
   * clears it back to inheriting the community's zone, and a string sets an
   * override — the same contract a stored credential uses, and for the same
   * reason: without it there is no way to express "stop overriding" that is
   * distinguishable from "don't touch this".
   *
   * `ValidateIf` rather than `IsOptional`, because `IsOptional` skips
   * validation for `null` as well as `undefined` and would let any null
   * through unexamined while also accepting a nonsense string beside it.
   */
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  timezone?: string | null;

  /**
   * What to do with this city's already-scheduled events when the override
   * moves (v2-98). Required whenever the change would touch one; see
   * `ExistingEventsMode` for why there is no default.
   */
  @IsIn(['keep_clock', 'keep_instant'])
  @IsOptional()
  existingEvents?: ExistingEventsMode;
}

/**
 * Retiring a city, which is the only way one ever leaves circulation —
 * **a city is never deleted** (Rob, 2026-10-18).
 *
 * `moveToCityId` is required when the community has cities turned on, because
 * with the feature on a city is required for an event, a location and a member
 * to function, so the rows on the retired one have to land somewhere. With the
 * feature off there is nowhere to move them to and nothing that needs one, so
 * they are cleared instead.
 *
 * Deliberately not guarded by the retype-the-name confirmation that deleting a
 * community uses: this is not destructive. Every row keeps its history and
 * every foreign key stays valid.
 */
export class RetireCityDto {
  @IsInt()
  @IsOptional()
  moveToCityId?: number;
}
