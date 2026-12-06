import { setTestTenantFallback } from '../src/common/tenant/tenant-store';
// Runs before the e2e Nest app boots (see vitest.config.e2e.ts "setupFiles").
// Values are dummy/local-only — this app never talks to real Google/Facebook/
// email providers in tests, these just satisfy configService.getOrThrow()
// calls made at module-construction time. Only set if not already present,
// so CI can override any of these via real env vars if needed.
import * as path from 'node:path';

// process.cwd() rather than __dirname: both runners start in api/, and
// __dirname does not exist in an ES module, which is how Vitest loads this.
const TEST_DIR = path.join(process.cwd(), 'test');

function setDefault(key: string, value: string): void {
  if (!process.env[key]) process.env[key] = value;
}

setDefault('NODE_ENV', 'test');
setDefault('DB_HOST', '127.0.0.1');
setDefault('DB_PORT', '3025');
setDefault('DB_USER', 'root');
setDefault('DB_PASSWORD', 'test');
setDefault('DB_NAME', 'dinnerbears_test');
setDefault('JWT_SECRET', 'test-jwt-secret-not-for-real-use');
// 32 bytes of base64, fixed rather than random: a value that changed per run
// would still work (every spec writes and reads within one process), but a
// fixed one means a ciphertext captured in a failing test is reproducible.
setDefault('SECRET_ENCRYPTION_KEY', 'Y29tbXVuaXR5ZXZlbnRzLXRlc3Qta2V5LTMyYnl0ZXM=');
// No GOOGLE_CLIENT_* or FACEBOOK_APP_* here as of v2-8: OAuth credentials are a
// community's own, on its `tenants` row, and there is no deployment-wide app to
// fall back to. A spec that needs a provider gives its tenant one -- see
// auth.e2e-spec.ts and per-tenant-oauth.e2e-spec.ts.
setDefault('APP_URL', 'http://localhost:8081');
setDefault('BASE_DOMAIN', 'localhost');
setDefault('UPLOAD_PATH', '/tmp/dinnerbears-test-uploads');
setDefault('CLAUDE_AUTOMATION_SECRET', 'test-automation-secret-not-for-real-use');
setDefault('CLOUDFLARE_EMAIL_SECRET', 'test-cloudflare-email-secret-not-for-real-use');
setDefault('BREVO_WEBHOOK_SECRET', 'test-brevo-webhook-secret-not-for-real-use');
// **The deployment has sending credentials, because almost every spec assumes a
// community that can send** (v2-56). Nothing reaches Brevo: the specs that care
// stub `BrevoService.send`. What these buy is that `isConfigured()` answers true,
// which the immediate-send path now consults -- it has to, since it chooses
// between Brevo and the Resend overflow the way the dispatcher does. Without
// them every `sendNow` in the suite would resolve no permitted provider and
// queue instead, which is correct behaviour for a community with no credentials
// and the wrong fixture for a test about what a send writes down.
//
// A spec that wants the no-credentials case clears them on its own tenant's
// `email_provider_config` row, or uses a tenant on its own domain -- those get
// no env fallback at all, by v2-12.
setDefault('BREVO_API_KEY', 'test-brevo-api-key-not-for-real-use');
setDefault('BREVO_FROM_EMAIL', 'noreply@localhost');
setDefault('BREVO_FROM_NAME', 'CommunityEvents Test');
setDefault('RELEASE_NOTES_DIR', path.join(TEST_DIR, 'fixtures', 'release-notes'));

/**
 * The tenant every spec's fixtures and requests belong to.
 *
 * Pinned rather than auto-incremented because TenantResolutionService caches
 * resolutions for a few seconds across a truncation — see seedRequestTenant.
 */
export const TEST_TENANT_ID = 1;

/**
 * Establishes a tenant context for the worker itself, before any spec runs.
 *
 * From v2-5 the Prisma extension refuses to touch a tenant-scoped model with no
 * tenant in context. Requests get one from TenantMiddleware, but the ~56 places
 * where specs seed fixtures by calling Prisma directly do not go through HTTP at
 * all, and would otherwise every one of them throw. Setting it once here is the
 * alternative to wrapping fixture setup in runWithTenant across 28 spec files.
 *
 * A module-level fallback rather than AsyncLocalStorage because Vitest runs each
 * hook and each test body in a sibling async context: a store entered here, or
 * in a beforeEach, is simply not visible inside the it() that follows. Request
 * handling still opens its own real ALS scope via runWithTenant, which takes
 * precedence, so this does not weaken what the specs are testing.
 */
setTestTenantFallback(TEST_TENANT_ID);
