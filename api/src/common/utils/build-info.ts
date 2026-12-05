import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What build is running (v2-58).
 *
 * Extracted from `HealthService`, which read these two values for the footer,
 * once `/muse/me` needed the same pair. Muse runs on Glitch and cannot open the
 * site it drives -- stage is IP-locked and prod is somebody else's browser -- so
 * the identity call is the only place it can learn which build answered it. One
 * copy rather than two, because a version reported differently by two endpoints
 * is worse than one not reported at all.
 *
 * **Read once at module load, deliberately.** The container's WORKDIR (`/app`)
 * holds `package.json` beside `dist/`, so this reflects what was baked into the
 * deployed image rather than what is tagged in git, and neither value can change
 * while the process lives.
 */
const { version } = JSON.parse(
  readFileSync(join(process.cwd(), 'package.json'), 'utf-8'),
) as { version: string };

/** The version in the image's `package.json`. */
export const APP_VERSION: string = version;

/**
 * The commit the image was stamped with, or `'unknown'`.
 *
 * `'unknown'` rather than null or an empty string: it is what `/health` has
 * always answered, callers already render it, and a locally-run process
 * genuinely does not know.
 */
export const GIT_COMMIT: string = process.env.GIT_COMMIT ?? 'unknown';
