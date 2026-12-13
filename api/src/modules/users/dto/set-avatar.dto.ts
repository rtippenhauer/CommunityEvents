import { IsString, Matches } from 'class-validator';

export class SetAvatarDto {
  // Format gate only — accepts a static preset (/avatars/…, shipped in the
  // image) or an uploaded one. The authoritative check that the path is really
  // one of THIS instance's avatars happens in UsersService.setAvatar against
  // the avatar table, so a well-formed but non-existent path is still
  // rejected.
  //
  // **Both upload prefixes** (v2-61). `/api/uploads/` is what every avatar
  // uploaded before that item is stored under -- the storage layout changed and
  // the stored URLs deliberately did not -- and `/api/v1/uploads/` is what new
  // ones carry. Accepting only the newer shape would have made every existing
  // preset avatar unselectable, which this gate would have reported as a
  // malformed request.
  @IsString()
  @Matches(
    /^(\/avatars\/[a-zA-Z0-9_-]+|\/api(\/v1)?\/uploads\/avatars\/[a-zA-Z0-9_.-]+)\.(jpg|jpeg|png|webp|gif)$/,
  )
  avatarPath: string;
}
