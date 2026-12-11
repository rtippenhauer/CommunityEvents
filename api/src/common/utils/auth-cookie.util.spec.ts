import { describe, expect, it } from 'vitest';
import {
  ACCESS_TOKEN_COOKIE,
  accessTokenCookieOptions,
  legacyCookieDomainsForHost,
  staleAccessTokenCookieVariants,
} from './auth-cookie.util';

/**
 * The session cookie's *scope* is a security property, not a formatting detail:
 * under v2 a tenant is a domain, so a `domain` attribute on this cookie is one
 * login shared across every community on the deployment. It carried
 * `domain: BASE_DOMAIN` until v2-6, which is exactly that bug, so the absence of
 * the attribute is worth asserting rather than assuming.
 */
describe('access token cookie', () => {
  it('is host-only — no domain attribute at all', () => {
    expect(accessTokenCookieOptions()).not.toHaveProperty('domain');
  });

  it('is httpOnly, strict and path-wide', () => {
    const options = accessTokenCookieOptions();
    expect(options.httpOnly).toBe(true);
    expect(options.sameSite).toBe('strict');
    expect(options.path).toBe('/');
  });

  it('lives for seven days', () => {
    expect(accessTokenCookieOptions().maxAge).toBe(7 * 24 * 60 * 60 * 1000);
  });

  it('is named access_token', () => {
    expect(ACCESS_TOKEN_COOKIE).toBe('access_token');
  });

  describe('clearing stale variants', () => {
    // A cookie set with one (domain, secure) combination is not replaced by a
    // Set-Cookie using another — it sits alongside it, and the browser may send
    // either. Every combination the app has ever set has to be cleared or a
    // dead session can outlive a fresh login.
    it('covers both Secure flags for the host-only cookie', () => {
      const variants = staleAccessTokenCookieVariants(undefined);

      expect(variants).toHaveLength(2);
      expect(variants.every((v) => v.domain === undefined)).toBe(true);
      expect(variants.map((v) => v.secure).sort()).toEqual([false, true]);
    });

    // The migration case: sessions issued before v2-6 hold a domain-scoped
    // cookie that a host-only Set-Cookie cannot touch, and it would otherwise
    // outlive the change by up to seven days — still shared across tenants.
    it('also covers the legacy domain-scoped pair when a domain is given', () => {
      const variants = staleAccessTokenCookieVariants('example.com');

      expect(variants).toHaveLength(4);
      const legacy = variants.filter((v) => v.domain === 'example.com');
      expect(legacy).toHaveLength(2);
      expect(legacy.map((v) => v.secure).sort()).toEqual([false, true]);
    });

    it('every variant clears the same path the cookie was set on', () => {
      for (const variant of staleAccessTokenCookieVariants('example.com')) {
        expect(variant.path).toBe(accessTokenCookieOptions().path);
      }
    });

    // The multi-tenant case. A list is what the controllers now pass, because
    // the domain to clear belongs to the visitor's community, not to this
    // deployment.
    it('accepts several legacy domains and clears a pair for each', () => {
      const variants = staleAccessTokenCookieVariants([
        'stage.dinnerbears.com',
        'dinnerbears.com',
      ]);

      expect(variants).toHaveLength(6);
      expect(variants.filter((v) => v.domain === 'stage.dinnerbears.com')).toHaveLength(2);
      expect(variants.filter((v) => v.domain === 'dinnerbears.com')).toHaveLength(2);
    });

    it('does not emit the same domain twice', () => {
      const variants = staleAccessTokenCookieVariants([
        'dinnerbears.com',
        'DinnerBears.com',
        undefined,
      ]);

      expect(variants).toHaveLength(4);
    });
  });

  /**
   * Regression: a DinnerBears member's v1 cookie is scoped to
   * `stage.dinnerbears.com`, while this deployment's BASE_DOMAIN is
   * `communityeventsproject.com`. Clearing only BASE_DOMAIN left the real
   * cookie in place, so the browser held two named `access_token`, sent both,
   * and the dead v1 token won on age -- a correct password that never stuck.
   */
  describe('legacy domains for a host', () => {
    it('returns the host and each parent down to the registrable domain', () => {
      expect(legacyCookieDomainsForHost('stage.dinnerbears.com')).toEqual([
        'stage.dinnerbears.com',
        'dinnerbears.com',
      ]);
    });

    it('returns the bare domain for an apex host', () => {
      expect(legacyCookieDomainsForHost('dinnerbears.com')).toEqual(['dinnerbears.com']);
    });

    it('strips a port but KEEPS a leading www.', () => {
      // The www host is a candidate in its own right: v1 scoped its cookie to
      // whatever BASE_DOMAIN held, which on DinnerBears production was the www
      // host. Dropping it here left a live v1 cookie on `.www.dinnerbears.com`
      // that no Set-Cookie from v2 could reach, and rolled back a cutover.
      expect(legacyCookieDomainsForHost('www.dinnerbears.com:8443')).toEqual([
        'www.dinnerbears.com',
        'dinnerbears.com',
      ]);
    });

    it('covers both scopes a v1 cookie could sit on for a www host', () => {
      const domains = legacyCookieDomainsForHost('www.dinnerbears.com');
      expect(domains).toContain('www.dinnerbears.com');
      expect(domains).toContain('dinnerbears.com');
    });

    it('ignores a trailing dot on the host', () => {
      expect(legacyCookieDomainsForHost('dinnerbears.com.')).toEqual(['dinnerbears.com']);
    });

    it('is case-insensitive', () => {
      expect(legacyCookieDomainsForHost('Stage.DinnerBears.COM')).toEqual([
        'stage.dinnerbears.com',
        'dinnerbears.com',
      ]);
    });

    // A browser accepts no Domain attribute for these, so there is nothing a
    // stale domain-scoped cookie could have been set on.
    it('returns nothing for a single-label host, an IP or no host', () => {
      expect(legacyCookieDomainsForHost('localhost')).toEqual([]);
      expect(legacyCookieDomainsForHost('192.168.2.241')).toEqual([]);
      expect(legacyCookieDomainsForHost(undefined)).toEqual([]);
    });
  });
});
