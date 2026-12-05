import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { UnauthorizedException, NotFoundException } from '@nestjs/common';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { Response } from 'express';
import { ProfilePhotosController } from './profile-photos.controller';
import type { users as User } from '@prisma/client';

/**
 * v2-71. A profile photo is member-only, and until 2026-12-05 it was public
 * anyway: the guard worked, but the response carried `res.sendFile`'s default
 * `Cache-Control: public`, so Cloudflare cached it and served it to anybody.
 *
 * Nothing else in the system notices a missing cache header — the app always
 * requests the bare URL and gets a correct answer — so this file is the only
 * thing standing between that header and a silent regression.
 */
describe('ProfilePhotosController', () => {
  let dir: string;
  let controller: ProfilePhotosController;
  let res: Response & { headers: Record<string, string>; sentPath?: string; sentOpts?: unknown };

  const member = { id: 1 } as User;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ce-profile-photos-'));
    mkdirSync(join(dir, 'profiles'), { recursive: true });
    writeFileSync(join(dir, 'profiles', 'face.jpg'), 'not-really-a-jpeg');

    controller = new ProfilePhotosController({
      get: (_key: string, _def?: string) => dir,
    } as never);

    const headers: Record<string, string> = {};
    res = {
      headers,
      setHeader(name: string, value: string) {
        headers[name.toLowerCase()] = value;
        return this as unknown as Response;
      },
      sendFile(p: string, opts?: unknown) {
        (res as { sentPath?: string }).sentPath = p;
        (res as { sentOpts?: unknown }).sentOpts = opts;
      },
    } as never;
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('refuses an unauthenticated request', () => {
    expect(() => controller.getPhoto('face.jpg', null, res)).toThrow(UnauthorizedException);
  });

  it('404s a file that is not there', () => {
    expect(() => controller.getPhoto('missing.jpg', member, res)).toThrow(NotFoundException);
  });

  // The assertion this file exists for.
  it('marks the response private and uncacheable', () => {
    controller.getPhoto('face.jpg', member, res);

    const cacheControl = res.headers['cache-control'];
    expect(cacheControl).toBeDefined();
    expect(cacheControl).toContain('private');
    expect(cacheControl).toContain('no-store');
    expect(cacheControl).not.toContain('public');
  });

  // Express would otherwise overwrite the header above with its own default,
  // which is how the defect arrived in the first place.
  it('stops sendFile writing its own Cache-Control back over it', () => {
    controller.getPhoto('face.jpg', member, res);

    expect((res as { sentOpts?: { cacheControl?: boolean } }).sentOpts?.cacheControl).toBe(false);
  });

  // Path traversal was already handled by basename(); pinned here because this
  // route reads from disk by a user-supplied name.
  it('cannot be walked out of the profiles directory', () => {
    expect(() => controller.getPhoto('../../../etc/passwd', member, res)).toThrow(
      NotFoundException,
    );
  });
});
