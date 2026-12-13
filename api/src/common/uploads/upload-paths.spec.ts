import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { join, sep } from 'path';
import {
  CANONICAL_UPLOAD_PREFIX,
  LEGACY_UPLOAD_PREFIX,
  attachmentPathPattern,
  diskPathForStoredUrl,
  parseUploadUrl,
  storedUrlFor,
  tenantUploadDirs,
  uploadDir,
  uploadFilePath,
  uploadRoot,
} from './upload-paths';
import { UPLOAD_CATEGORIES } from './upload-categories';

/**
 * `v2-61`. These are the functions that decide where a file goes and which
 * community it belongs to, so a mistake here is a cross-tenant read or a
 * photograph that cannot be found again.
 */
describe('upload paths', () => {
  const previous = process.env.UPLOAD_PATH;
  beforeEach(() => {
    process.env.UPLOAD_PATH = join('/srv', 'uploads');
  });
  afterEach(() => {
    if (previous === undefined) delete process.env.UPLOAD_PATH;
    else process.env.UPLOAD_PATH = previous;
  });

  // Read per call, not captured at import: the container, the e2e harness and
  // this spec each set it at a different moment.
  it('reads UPLOAD_PATH at call time', () => {
    process.env.UPLOAD_PATH = '/elsewhere';
    expect(uploadRoot()).toBe('/elsewhere');
  });

  describe('uploadDir', () => {
    it('puts a partitioned category under the tenant id', () => {
      expect(uploadDir(UPLOAD_CATEGORIES.locations, 11)).toBe(
        join('/srv', 'uploads', 'locations', '11'),
      );
    });

    // The whole point of the category being unpartitioned -- a bug report
    // outlives the community that filed it, so its screenshots cannot sit in a
    // directory a purge erases.
    it('leaves reports flat', () => {
      expect(uploadDir(UPLOAD_CATEGORIES.reports, 11)).toBe(join('/srv', 'uploads', 'reports'));
    });
  });

  describe('uploadFilePath', () => {
    it('resolves a plain filename inside the tenant directory', () => {
      expect(uploadFilePath(UPLOAD_CATEGORIES.profiles, 7, 'face.jpg')).toBe(
        join('/srv', 'uploads', 'profiles', '7', 'face.jpg'),
      );
    });

    // A filename arrives as a path segment, which is attacker-supplied. The
    // guarantee is not that a traversal attempt is rejected -- `basename`
    // reduces most of them to a harmless name -- but that whatever comes back
    // is inside this tenant's directory and nowhere else.
    it('never resolves outside the tenant directory', () => {
      const own = join('/srv', 'uploads', 'profiles', '7');
      for (const name of [
        '../face.jpg',
        '../../../etc/passwd',
        '..\\..\\face.jpg',
        '/etc/passwd',
        // The one that matters most: another community's id in the name must
        // not become another community's directory.
        '../12/face.jpg',
        '..%2F..%2Fface.jpg',
      ]) {
        const resolved = uploadFilePath(UPLOAD_CATEGORIES.profiles, 7, name);
        expect(resolved).not.toBeNull();
        expect(resolved?.startsWith(own + sep)).toBe(true);
        expect(resolved).not.toContain(join('profiles', '12'));
      }
    });

    // The two names that would resolve to the directory itself, and the empty
    // one. `basename` cannot make these safe, so they are refused outright.
    it('refuses the names basename cannot make safe', () => {
      expect(uploadFilePath(UPLOAD_CATEGORIES.profiles, 7, '..')).toBeNull();
      expect(uploadFilePath(UPLOAD_CATEGORIES.profiles, 7, '.')).toBeNull();
      expect(uploadFilePath(UPLOAD_CATEGORIES.profiles, 7, '')).toBeNull();
      expect(uploadFilePath(UPLOAD_CATEGORIES.profiles, 7, 'a\u0000.jpg')).toBeNull();
    });
  });

  describe('parseUploadUrl', () => {
    // Both are in the database: the static mounts answered outside the api/v1
    // prefix, ProfilePhotosController inside it.
    it('accepts both stored prefixes', () => {
      expect(parseUploadUrl(`${LEGACY_UPLOAD_PREFIX}locations/a.jpg`)).toEqual({
        category: UPLOAD_CATEGORIES.locations,
        filename: 'a.jpg',
      });
      expect(parseUploadUrl(`${CANONICAL_UPLOAD_PREFIX}locations/a.jpg`)).toEqual({
        category: UPLOAD_CATEGORIES.locations,
        filename: 'a.jpg',
      });
    });

    // The callers that delete files key on this answer, so a false positive
    // unlinks a file we do not own.
    it('refuses anything that is not one of ours', () => {
      expect(parseUploadUrl(null)).toBeNull();
      expect(parseUploadUrl(undefined)).toBeNull();
      expect(parseUploadUrl('')).toBeNull();
      // Ships in the frontend image -- must never be unlinked.
      expect(parseUploadUrl('/avatars/bear-wizard.png')).toBeNull();
      expect(parseUploadUrl('https://lh3.googleusercontent.com/a/photo.jpg')).toBeNull();
      expect(parseUploadUrl(`${LEGACY_UPLOAD_PREFIX}not-a-category/a.jpg`)).toBeNull();
      expect(parseUploadUrl(`${LEGACY_UPLOAD_PREFIX}locations/`)).toBeNull();
      expect(parseUploadUrl(`${LEGACY_UPLOAD_PREFIX}locations`)).toBeNull();
    });

    // v2-71's cache-buster: the query string is the whole difference between a
    // request that hit the edge cache and one that reached the guard.
    it('ignores a query string and a fragment', () => {
      expect(parseUploadUrl(`${CANONICAL_UPLOAD_PREFIX}branding/logo.png?cb=99`)?.filename).toBe(
        'logo.png',
      );
      expect(parseUploadUrl(`${CANONICAL_UPLOAD_PREFIX}branding/logo.png#x`)?.filename).toBe(
        'logo.png',
      );
    });
  });

  describe('diskPathForStoredUrl', () => {
    // The tenant is an argument because HardDeleteTask sweeps users across
    // communities under runUnscoped, where there is no context to read.
    it('resolves a legacy URL under the tenant it is given', () => {
      expect(diskPathForStoredUrl(`${LEGACY_UPLOAD_PREFIX}avatars/a.png`, 3)).toBe(
        join('/srv', 'uploads', 'avatars', '3', 'a.png'),
      );
    });

    it('answers null rather than a path for a URL that is not ours', () => {
      expect(diskPathForStoredUrl('/avatars/bear-wizard.png', 3)).toBeNull();
    });
  });

  describe('storedUrlFor', () => {
    it('writes the canonical prefix', () => {
      expect(storedUrlFor(UPLOAD_CATEGORIES.feedback, 'feedback-1.png')).toBe(
        '/api/v1/uploads/feedback/feedback-1.png',
      );
    });

    // Round trip: what a write records must be what a read resolves.
    it('round-trips through parseUploadUrl for every category', () => {
      for (const category of Object.values(UPLOAD_CATEGORIES)) {
        const parsed = parseUploadUrl(storedUrlFor(category, 'x.png'));
        expect(parsed?.category.dir).toBe(category.dir);
        expect(parsed?.filename).toBe('x.png');
      }
    });
  });

  describe('tenantUploadDirs', () => {
    // Derived from the registry, so a category added later is erased by the
    // purge without anyone remembering to add it.
    it('lists every partitioned category and no others', () => {
      const dirs = tenantUploadDirs(11);
      const expected = Object.values(UPLOAD_CATEGORIES).filter((c) => c.partition);
      expect(dirs).toHaveLength(expected.length);
      for (const category of expected) {
        expect(dirs).toContain(join('/srv', 'uploads', category.dir, '11'));
      }
      expect(dirs.some((d) => d.includes('reports'))).toBe(false);
    });
  });
  describe('attachmentPathPattern', () => {
    // The regression this exists for. Both boards shipped a hand-written
    // pattern matching only the legacy prefix, so the upload succeeded, the URL
    // came back correct, and submitting the ticket answered "images must be
    // uploaded here first" for every screenshot. Asserting the validator
    // against what the upload route actually returns is the check that fails
    // the moment the two disagree again.
    it('accepts exactly what the upload route returns, for every category', () => {
      for (const category of Object.values(UPLOAD_CATEGORIES)) {
        const url = storedUrlFor(category, '1791248124628-902350518.png');
        expect(attachmentPathPattern(category).test(url)).toBe(true);
      }
    });

    it('still accepts the legacy prefix, so older screenshots re-attach', () => {
      const pattern = attachmentPathPattern(UPLOAD_CATEGORIES.feedback);
      expect(pattern.test('/api/uploads/feedback/feedback-1791248124628-9023.png')).toBe(true);
      expect(pattern.test('/api/v1/uploads/feedback/feedback-1791248124628-9023.png')).toBe(true);
    });

    it('refuses another category, an off-site URL and a walked path', () => {
      const pattern = attachmentPathPattern(UPLOAD_CATEGORIES.feedback);
      // These render as <img src> in front of a community's admins.
      expect(pattern.test('/api/v1/uploads/profiles/face.jpg')).toBe(false);
      expect(pattern.test('https://evil.example/pixel.png')).toBe(false);
      expect(pattern.test('/api/v1/uploads/feedback/../profiles/face.jpg')).toBe(false);
      expect(pattern.test('/api/v1/uploads/feedback/sub/face.jpg')).toBe(false);
      expect(pattern.test('/api/v2/uploads/feedback/face.png')).toBe(false);
    });
  });
});
