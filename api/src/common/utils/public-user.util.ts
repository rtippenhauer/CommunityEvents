import { UPLOAD_CATEGORIES } from '../uploads/upload-categories';
import { parseUploadUrl } from '../uploads/upload-paths';

/**
 * Structural, not tied to either ORM's user type. During the Prisma swap both
 * a TypeORM UserEntity and a Prisma `users` row get passed through here, and
 * they are not assignable to one another (their enum-typed columns differ), so
 * naming the three fields actually read keeps both callers working.
 */
interface UserLike {
  id: number;
  fullName: string;
  profilePhotoPath: string | null;
}

export interface PublicUser {
  id: number;
  fullName: string;
  profilePhotoPath: string | null;
}

/**
 * Reduces a raw user row (which has no @Exclude decorators and would
 * otherwise serialize password_hash, calendar_token, verification/reset
 * tokens, email, etc. straight into the HTTP response) down to the fields
 * safe to show to any other caller.
 */
export function toPublicUser(user: UserLike | null | undefined): PublicUser | null {
  if (!user) return null;
  return { id: user.id, fullName: user.fullName, profilePhotoPath: user.profilePhotoPath };
}

/**
 * Same as toPublicUser, but for responses served to fully anonymous callers
 * (no login at all). Uploaded profile photos require a login to view, so
 * serving one here would just 401 in the visitor's browser — this nulls it out
 * instead. Preset avatars are safe to show: the static bear set (/avatars/*)
 * and admin-uploaded ones are both served without an auth check.
 *
 * **The category decides, not a prefix string** (v2-61). Asking
 * `parseUploadUrl` which category a path names covers both stored prefixes,
 * and keeps this answer tied to the registry entry that says `avatars` is
 * public and `profiles` is not — the two facts that make this function
 * correct. A hard-coded `/api/uploads/avatars/` test silently started nulling
 * out newly uploaded avatars the moment new uploads were recorded under
 * `/api/v1/uploads/`, which would have shown up as members losing their
 * picture on the one page nobody is signed in to.
 */
export function toAnonSafeUser(user: UserLike | null | undefined): PublicUser | null {
  const pub = toPublicUser(user);
  if (!pub) return null;
  const path = pub.profilePhotoPath;
  const uploaded = parseUploadUrl(path);
  const isPresetAvatar =
    (path?.startsWith('/avatars/') ?? false) ||
    uploaded?.category === UPLOAD_CATEGORIES.avatars;
  return { ...pub, profilePhotoPath: isPresetAvatar ? path : null };
}

/**
 * For "my own profile" responses — the caller is allowed to see most of
 * their own row, but there's no reason a profile JSON response should ever
 * carry live secrets: the password hash, active reset/verification tokens,
 * or the calendar feed token (fetched separately by the calendar settings
 * endpoint when actually needed).
 */
export function stripUserSecrets<T extends object>(user: T): Omit<T, 'passwordHash' | 'emailVerificationToken' | 'passwordResetToken' | 'calendarToken'> {
  const clone = { ...user };
  delete (clone as any).passwordHash;
  delete (clone as any).emailVerificationToken;
  delete (clone as any).passwordResetToken;
  delete (clone as any).calendarToken;
  return clone;
}
