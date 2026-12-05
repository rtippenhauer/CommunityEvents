import type { CookieOptions } from 'express';

export const ACCESS_TOKEN_COOKIE = 'access_token';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Options for the session cookie (REQ-TENANT-01.7).
 *
 * **Host-only, deliberately: there is no `domain`.** A cookie without a Domain
 * attribute is returned only to the exact host that set it, never to siblings
 * and never to subdomains. Under v2 a tenant *is* a domain, so this is the
 * difference between a session that belongs to one community and a session that
 * belongs to all of them.
 *
 * It used to carry `domain: BASE_DOMAIN`, and the comment there explained that
 * as letting a session started on one chapter subdomain work on the others.
 * That was a reasonable thing to want when every subdomain was the same
 * community; it is precisely the wrong thing now, because `.example.com` covers
 * every tenant under it. Scoping to the apex would have shared one login across
 * every community on the deployment.
 *
 * A consequence this used to warn about, now handled: **Google's OAuth
 * round-trip lands on a single fixed callback host**, so a host-only cookie set
 * there does not travel back to a different tenant's host. v2-8 solved it the
 * way REQ-TENANT-01.8 specifies — the callback issues a single-use ticket and
 * redirects to the originating host, which redeems it for a cookie it can
 * actually set. Nothing in this file changed to make that work, which is the
 * point: the handoff exists so the cookie's scope does not have to be widened.
 *
 * **`sameSite` stays `strict`, and this is now measured rather than argued.**
 * REQ-TENANT-01.8 expected it to need relaxing to `lax`, on the reasoning that
 * browsers withhold a Strict cookie from a request arriving via a cross-site
 * redirect. That reasoning applies to a cookie *sent* on the redirect; here
 * there is no cookie yet. The cross-site hop is the navigation to
 * `/auth/callback`, and the cookie is set on the same-site POST the landing
 * page then makes to `/auth/handoff`.
 *
 * The requirement asked for this to be confirmed in a real browser rather than
 * read off the spec. **Confirmed on stage 2026-08-30**: Google sign-in
 * completes on a non-root community and the session sticks, and signing in on
 * one community leaves the other signed out. Do not "fix" this to `lax` on the
 * strength of the spec-reading above — it was tried the other way and `strict`
 * is correct for this flow.
 *
 * `secure` follows NODE_ENV because local development is plain HTTP.
 */
export function accessTokenCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: SEVEN_DAYS_MS,
    path: '/',
  };
}

/**
 * Every variant of the session cookie a browser might still be holding.
 *
 * A cookie's identity to the browser is (name, domain, path) and — for
 * overwriting purposes — its Secure flag matters too, so a cookie set with one
 * combination is not replaced by a `Set-Cookie` using another. It sits alongside
 * it, and whichever the browser decides to send can carry a dead session, which
 * looks to the user like a fresh login that "didn't stick".
 *
 * Two separate reasons to clear more than one:
 *
 *  - A NODE_ENV flip between deploys changes `secure`, which is why the pair of
 *    secure/insecure clears already existed.
 *  - **v2-6 moved the cookie from `domain: BASE_DOMAIN` to host-only.** Every
 *    session issued before that upgrade is holding a domain-scoped cookie that a
 *    host-only `Set-Cookie` cannot touch, and it would outlive the change by up
 *    to its seven-day lifetime — on the wrong scope, still shared across
 *    tenants. Clearing the legacy domain variants is what makes the migration
 *    take effect on the next login rather than a week later.
 *
 * Safe to keep indefinitely: clearing a cookie that was never set is a no-op.
 * Removable once no session predating the v2-6 deploy can still exist.
 */
export function staleAccessTokenCookieVariants(
  legacyDomains: string | undefined | ReadonlyArray<string | undefined>,
): CookieOptions[] {
  const variants: CookieOptions[] = [
    { path: '/', secure: true },
    { path: '/', secure: false },
  ];

  const candidates = typeof legacyDomains === 'string' || legacyDomains === undefined
    ? [legacyDomains]
    : legacyDomains;

  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate) continue;
    const domain = candidate.toLowerCase();
    if (seen.has(domain)) continue;
    seen.add(domain);
    variants.push(
      { path: '/', domain, secure: true },
      { path: '/', domain, secure: false },
    );
  }

  return variants;
}

/**
 * The domains a pre-cutover session cookie could have been scoped to, derived
 * from the host the request actually arrived on.
 *
 * **Why the request host and not `BASE_DOMAIN`.** v1 scoped its cookie to its
 * own deployment's `BASE_DOMAIN`, and under v2 a tenant *is* a domain -- so the
 * legacy cookie a visitor holds is scoped to *their community's* host, which
 * has nothing to do with this deployment's base domain. Clearing only
 * `BASE_DOMAIN` clears a domain that community never had a cookie on, and the
 * real one survives: the browser then holds two cookies named `access_token`,
 * sends both, and the server reads whichever comes first. A dead v1 token wins
 * on age, so a correct password appears to sign in and the session never
 * sticks, with nothing in any log to explain it.
 *
 * Returns the host and each parent down to the registrable domain -- for
 * `stage.dinnerbears.com`, both `stage.dinnerbears.com` and `dinnerbears.com`,
 * because v1 stage scoped to the former and v1 production to the latter.
 *
 * **`www.` is NOT stripped, and that is the whole point of this revision.** It
 * used to be, on the reading that `www` is a cosmetic prefix and the real
 * cookie lives on the bare domain. v1 derives its cookie domain from
 * `BASE_DOMAIN`, falling back to the frontend URL's host with `www.` removed --
 * so whether the legacy cookie sits on `dinnerbears.com` or on
 * `www.dinnerbears.com` depends entirely on what that variable was set to in
 * the container, which this deployment cannot see. Stripping the prefix here
 * made one of those two cases unclearable.
 *
 * It was not unclearable in theory. The DinnerBears production cutover was
 * rolled back on 2026-12-04 because of it: every member arriving at
 * `www.dinnerbears.com` held a v1 cookie scoped to `.www.dinnerbears.com`,
 * v2's host-only `Set-Cookie` could not overwrite a domain-scoped cookie, and
 * the clear list named only `dinnerbears.com` -- a domain no cookie was ever
 * on. The browser then sent two `access_token` cookies and the dead one won.
 * Incognito worked, which is the signature.
 *
 * Emitting the full host costs one extra `Set-Cookie` header on hosts that
 * never had a `www` cookie, because clearing one that was never set is a no-op.
 * Being wrong in the other direction costs a login nobody can complete.
 *
 * Stopping at two labels is deliberate rather than a public-suffix lookup: a
 * browser refuses a `Domain` attribute that is a public suffix, so an over-long
 * candidate like `co.uk` is ignored rather than harmful. Clearing a cookie that
 * was never set is a no-op, so breadth here costs nothing but a response header.
 */
export function legacyCookieDomainsForHost(host: string | undefined): string[] {
  if (!host) return [];

  const full = host.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');

  // An IP literal or a single-label host (`localhost`) can hold no domain
  // cookie at all, so there is nothing to clear.
  if (!full || full.includes(':') || /^[\d.]+$/.test(full)) return [];

  const labels = full.split('.');
  const domains: string[] = [];
  for (let i = 0; i + 2 <= labels.length; i += 1) {
    domains.push(labels.slice(i).join('.'));
  }

  return domains;
}
