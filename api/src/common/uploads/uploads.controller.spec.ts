import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { ForbiddenException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import type { Request, Response } from 'express';
import type { users as User } from '@prisma/client';
import { UploadsController } from './uploads.controller';

/**
 * `v2-61`, and it carries forward every assertion from the
 * `ProfilePhotosController` spec it replaces (`v2-71`).
 *
 * Two different faults are pinned here and they are easy to confuse:
 *
 *  - **Tenant isolation.** A file is resolved inside the asking community's
 *    directory, so another community's file is a 404 because it is not there
 *    -- not because anything compared two ids. These tests prove the lookup
 *    really is scoped, including for the public categories, where it is the
 *    only protection there is.
 *  - **Cacheability.** An authenticated response that a shared cache may store
 *    is a public response. Nothing else in the system notices a missing cache
 *    header -- the app always requests the bare URL and gets a correct answer
 *    -- so this file is the only thing standing between that header and a
 *    silent regression. That is not hypothetical: it is what happened.
 */
describe('UploadsController', () => {
  let root: string;
  let controller: UploadsController;
  let res: Response & { headers: Record<string, string>; sentPath?: string; sentOpts?: unknown };

  const OURS = 11;
  const THEIRS = 12;

  const member = { id: 1, tenantId: OURS } as User;
  const foreignMember = { id: 2, tenantId: THEIRS } as User;

  const req = (tenantId: number): Request => ({ tenant: { id: tenantId } }) as Request;
  // Separate from `req` on purpose: passing `undefined` to a parameter with a
  // default gets the default, which quietly turned this case into its
  // opposite.
  const reqWithNoTenant = (): Request => ({}) as Request;

  const previous = process.env.UPLOAD_PATH;

  /** Writes `<category>/<tenantId>/<name>`, or `<category>/<name>` if flat. */
  const seed = (category: string, name: string, tenantId?: number): void => {
    const dir =
      tenantId === undefined ? join(root, category) : join(root, category, String(tenantId));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), 'not-really-an-image');
  };

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ce-uploads-'));
    process.env.UPLOAD_PATH = root;
    controller = new UploadsController();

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

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
    if (previous === undefined) delete process.env.UPLOAD_PATH;
    else process.env.UPLOAD_PATH = previous;
  });

  // ── the isolation this item exists for ──────────────────────────────────
  describe('tenant isolation', () => {
    it('serves a public file to an unauthenticated visitor on its own host', () => {
      seed('branding', 'logo.png', OURS);
      controller.serve('branding', 'logo.png', null, req(OURS), res);
      expect(res.sentPath).toBe(join(root, 'branding', String(OURS), 'logo.png'));
    });

    // The assertion the whole item is for. Before this, the same request
    // returned the file: nothing in the path recorded whose it was.
    it('404s another community s public file, by construction', () => {
      seed('branding', 'logo.png', THEIRS);
      expect(() => controller.serve('branding', 'logo.png', null, req(OURS), res)).toThrow(
        NotFoundException,
      );
    });

    // 404 and not 403: a 403 would confirm the file exists somewhere, which is
    // the one thing an unguessable filename was protecting.
    it('does not distinguish another community s file from one that never existed', () => {
      seed('locations', 'real.jpg', THEIRS);
      const foreign = (): void => controller.serve('locations', 'real.jpg', null, req(OURS), res);
      const absent = (): void => controller.serve('locations', 'nope.jpg', null, req(OURS), res);
      expect(foreign).toThrow(NotFoundException);
      expect(absent).toThrow(NotFoundException);
    });

    // A genuine session, the wrong host. The cookie is host-only and
    // login_sessions is scoped, so this should be unreachable -- but
    // JwtStrategy reads the user with findUnique({ id }), which the scoping
    // extension cannot narrow, so the compare is kept.
    it('refuses a member of another community even with a valid session', () => {
      seed('profiles', 'face.jpg', OURS);
      expect(() => controller.serve('profiles', 'face.jpg', foreignMember, req(OURS), res)).toThrow(
        ForbiddenException,
      );
    });

    // TenantMiddleware 404s an unresolved host before any handler runs; if
    // that ever stops being true, this must not resolve out of a directory
    // named `undefined`.
    it('404s when no tenant was resolved for the request', () => {
      seed('branding', 'logo.png', OURS);
      expect(() => controller.serve('branding', 'logo.png', null, reqWithNoTenant(), res)).toThrow(
        NotFoundException,
      );
    });
  });

  // ── access levels, from the registry ────────────────────────────────────
  describe('access', () => {
    it('refuses a member-only category to an unauthenticated request', () => {
      seed('profiles', 'face.jpg', OURS);
      expect(() => controller.serve('profiles', 'face.jpg', null, req(OURS), res)).toThrow(
        UnauthorizedException,
      );
    });

    // The mount was public, which made it the worst of the seven: these are
    // pictures members took of their own screens.
    it('refuses feedback screenshots to an unauthenticated request', () => {
      seed('feedback', 'feedback-1.png', OURS);
      expect(() => controller.serve('feedback', 'feedback-1.png', null, req(OURS), res)).toThrow(
        UnauthorizedException,
      );
    });

    it('serves a member-only category to a member of the owning community', () => {
      seed('profiles', 'face.jpg', OURS);
      controller.serve('profiles', 'face.jpg', member, req(OURS), res);
      expect(res.sentPath).toBe(join(root, 'profiles', String(OURS), 'face.jpg'));
    });

    // reports/ is deliberately flat and readable by any signed-in user:
    // system_reports is global because a report outlives its community and is
    // read by every other community's admins.
    it('serves a report screenshot from the flat directory to any signed-in user', () => {
      seed('reports', 'report-1.png');
      controller.serve('reports', 'report-1.png', foreignMember, req(OURS), res);
      expect(res.sentPath).toBe(join(root, 'reports', 'report-1.png'));
    });

    it('still requires a session for a report screenshot', () => {
      seed('reports', 'report-1.png');
      expect(() => controller.serve('reports', 'report-1.png', null, req(OURS), res)).toThrow(
        UnauthorizedException,
      );
    });
  });

  // ── v2-71's assertions, carried forward ─────────────────────────────────
  describe('cacheability', () => {
    it('marks a member-only response private and uncacheable', () => {
      seed('profiles', 'face.jpg', OURS);
      controller.serve('profiles', 'face.jpg', member, req(OURS), res);

      const cacheControl = res.headers['cache-control'];
      expect(cacheControl).toBeDefined();
      expect(cacheControl).toContain('private');
      expect(cacheControl).toContain('no-store');
      expect(cacheControl).not.toContain('public');
    });

    it('marks a report screenshot private too', () => {
      seed('reports', 'report-1.png');
      controller.serve('reports', 'report-1.png', member, req(OURS), res);
      expect(res.headers['cache-control']).toContain('no-store');
    });

    // Safe despite the URL not naming the tenant: an HTTP cache keys on the
    // full target URI, host included, so two communities never share an entry.
    it('lets a public response be cached, with revalidation', () => {
      seed('branding', 'logo.png', OURS);
      controller.serve('branding', 'logo.png', null, req(OURS), res);
      expect(res.headers['cache-control']).toContain('public');
      expect(res.headers['cache-control']).toContain('must-revalidate');
      expect(res.headers['cache-control']).not.toContain('no-store');
    });

    // Express would otherwise overwrite the header above with its own default,
    // which is how the defect arrived in the first place.
    it('stops sendFile writing its own Cache-Control back over it', () => {
      seed('profiles', 'face.jpg', OURS);
      controller.serve('profiles', 'face.jpg', member, req(OURS), res);
      expect((res as { sentOpts?: { cacheControl?: boolean } }).sentOpts?.cacheControl).toBe(false);
    });
  });

  // ── the path segments are attacker-supplied ─────────────────────────────
  describe('untrusted parameters', () => {
    // The old mounts got this free by only existing for seven names; a
    // `:category` parameter does not.
    it('404s a category that is not in the registry', () => {
      mkdirSync(join(root, 'secrets'), { recursive: true });
      writeFileSync(join(root, 'secrets', 'keys.txt'), 'nope');
      expect(() => controller.serve('secrets', 'keys.txt', member, req(OURS), res)).toThrow(
        NotFoundException,
      );
      expect(() => controller.serve('..', 'keys.txt', member, req(OURS), res)).toThrow(
        NotFoundException,
      );
    });

    it('cannot be walked out of the tenant directory', () => {
      seed('profiles', 'face.jpg', THEIRS);
      expect(() =>
        controller.serve('profiles', `../${THEIRS}/face.jpg`, member, req(OURS), res),
      ).toThrow(NotFoundException);
      expect(() =>
        controller.serve('profiles', '../../../etc/passwd', member, req(OURS), res),
      ).toThrow(NotFoundException);
    });

    // The category is checked before the filesystem is touched.
    it('404s a file that is not there', () => {
      expect(() => controller.serve('profiles', 'missing.jpg', member, req(OURS), res)).toThrow(
        NotFoundException,
      );
    });
  });
});
