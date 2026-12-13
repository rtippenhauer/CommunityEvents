import { Injectable, NotFoundException } from '@nestjs/common';
import { unlink } from 'fs/promises';
import { diskPathForStoredUrl } from '../../common/uploads/upload-paths';
import type { avatar as Avatar } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';

export interface AvatarManifestEntry {
  id: number;
  path: string;
  label: string;
}

@Injectable()
export class AvatarsService {
  constructor(private readonly prisma: PrismaService) {}

  async getManifest(): Promise<AvatarManifestEntry[]> {
    const rows = await this.prisma.avatar.findMany({
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    });
    return rows.map((a) => ({ id: a.id, path: a.path, label: a.label }));
  }

  /** Whether a given path is one of this community's preset avatars — the
   *  authoritative check for setAvatar (users can't set an arbitrary path).
   *  Scoped, so a member cannot adopt a preset another community uploaded by
   *  pasting its path. */
  async pathExists(path: string): Promise<boolean> {
    return (await this.prisma.avatar.count({ where: { path } })) > 0;
  }

  async create(path: string, label: string): Promise<Avatar> {
    const max = await this.prisma.avatar.aggregate({ _max: { sortOrder: true } });
    return this.prisma.avatar.create({
      data: { path, label, sortOrder: (max._max.sortOrder ?? -1) + 1 },
    });
  }

  async updateLabel(id: number, label: string): Promise<Avatar> {
    await this.requireAvatar(id);
    return this.prisma.avatar.update({ where: { id }, data: { label } });
  }

  async remove(id: number): Promise<void> {
    const avatar = await this.requireAvatar(id);
    await this.prisma.avatar.delete({ where: { id } });
    // Best-effort cleanup of the underlying file for uploaded avatars. Static
    // /avatars/* assets ship in the image and are left alone. A member who had
    // this avatar selected keeps the now-dangling path; the frontend falls back
    // to a default when the image 404s.
    // `parseUploadUrl` answers null for the `/avatars/bear-*.png` assets that
    // ship in the frontend image, which is exactly the distinction the comment
    // above draws -- and it recognises both stored prefixes, so an avatar
    // uploaded before v2-61 is still cleaned up.
    const diskPath = diskPathForStoredUrl(avatar.path, avatar.tenantId);
    if (diskPath) {
      await unlink(diskPath).catch(() => undefined);
    }
  }

  /**
   * The row, or 404 — and the reason every write above goes through it.
   *
   * **`findFirst`, not `findUnique`** (v2-47). An avatar id is unique across
   * the whole deployment, so `findUnique({ where: { id } })` gives the scoping
   * extension nothing to narrow: it matched one row and that row might be
   * another community's. `findFirst` takes the injected `tenant_id` predicate,
   * so an id belonging to somebody else simply does not resolve and the caller
   * gets the same 404 as for an id that never existed. The `update` and
   * `delete` that follow may then key on the id alone, because this call has
   * already proved the row is ours.
   *
   * This is the same correction the email lookups took when `users` became
   * scoped, and for the same reason: a compound key the caller does not supply
   * is not enforced by it being unique.
   */
  private async requireAvatar(id: number): Promise<Avatar> {
    const avatar = await this.prisma.avatar.findFirst({ where: { id } });
    if (!avatar) throw new NotFoundException('Avatar not found');
    return avatar;
  }
}
