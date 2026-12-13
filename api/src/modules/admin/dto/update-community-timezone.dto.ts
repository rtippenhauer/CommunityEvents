import { IsString, MaxLength, MinLength } from 'class-validator';

/**
 * The community's timezone (v2-98).
 *
 * An IANA name such as `America/New_York`, not an offset and not an
 * abbreviation: an offset cannot express DST, and `EST` is ambiguous across
 * countries. The value is checked against the runtime's own zone table in the
 * controller rather than against a list kept here — a list in the code would
 * be a second thing to update whenever the zone database moves.
 */
export class UpdateCommunityTimeZoneDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  timezone!: string;
}
