import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

/**
 * No raw SQL in the application may read the clock through MySQL (v2-62).
 *
 * MySQL evaluates `NOW()`, `CURDATE()`, `CURTIME()` and `CURRENT_TIMESTAMP`
 * against its session time zone. Both the stage and production servers run
 * `SYSTEM`, which is Eastern, while the application reads every datetime
 * column as UTC -- `timezone: 'Z'` is pinned in PrismaService on purpose. So a
 * `NOW()` in a raw statement writes a value five hours early in winter and
 * four in summer, into a column everything else treats as UTC.
 *
 * Ten statements did exactly that, found only by reading every raw query by
 * hand: two in `bootstrap.ts`, one provisioning a service account, three in
 * the achievements backfills, one email usage bucket, two in the release-notes
 * importer and one in the release publisher. `tsc` cannot see inside a
 * template string, and neither can the Prisma extension -- so this spec is the
 * only thing that can hold the rule.
 *
 * The fix at each site is `UTC_TIMESTAMP()` or `UTC_DATE()`, or binding a JS
 * `Date`. Prisma's own `@default(now())` and `@updatedAt` are client-side and
 * already correct; this is about the statements that bypass them.
 */
describe('raw SQL never reads the clock from MySQL', () => {
  const SRC = join(__dirname, '..', '..');

  /**
   * Session-zone clock functions. `UTC_TIMESTAMP`/`UTC_DATE` are the allowed
   * forms.
   *
   * The word boundary goes INSIDE the `CURRENT_TIMESTAMP` alternative, not
   * after the group. A trailing `\b` can never match at the end of `NOW()`,
   * because the characters either side of that position -- `)` and whatever
   * follows -- are both non-word, so the pattern matched nothing at all and
   * the scan below passed while looking for an impossibility. The planted
   * offender in the last test is what caught it.
   *
   * The leading guard is `(?<![.\w])` rather than `\b` because the pattern is
   * case-insensitive, and `\bNOW\s*\(\s*\)` happily matches JavaScript's own
   * `Date.now()` -- which is correct code, and there are several. Excluding a
   * preceding `.` keeps the method call out while still catching a bare
   * `NOW()` inside a template string.
   */
  const BANNED = /(?<![.\w])(?:NOW\s*\(\s*\)|CURDATE\s*\(\s*\)|CURTIME\s*\(\s*\)|CURRENT_TIMESTAMP\b)/i;

  function sourceFiles(dir: string): string[] {
    const out: string[] = [];
    for (const entry of readdirSync(dir)) {
      if (entry === 'node_modules' || entry === 'dist') continue;
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        out.push(...sourceFiles(full));
      } else if (entry.endsWith('.ts') && !entry.endsWith('.spec.ts')) {
        out.push(full);
      }
    }
    return out;
  }

  /**
   * Strips `//` and block comments before scanning.
   *
   * Without this the spec fails on the comments that explain the rule, which
   * would be a comical reason to lose the rule -- the obvious next move being
   * to delete the explanation rather than the bug.
   */
  function stripComments(code: string): string {
    return code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  }

  it('uses UTC_TIMESTAMP()/UTC_DATE() rather than the session clock', () => {
    const offenders: string[] = [];

    for (const file of sourceFiles(SRC)) {
      const stripped = stripComments(readFileSync(file, 'utf8'));
      stripped.split('\n').forEach((line, i) => {
        if (BANNED.test(line)) {
          offenders.push(`${file.slice(SRC.length + 1).replace(/\\/g, '/')}:${i + 1}  ${line.trim()}`);
        }
      });
    }

    expect(offenders, `session-zone clock in raw SQL:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('scans a meaningful number of files, so a broken walk cannot pass silently', () => {
    // The assertion above passes trivially if `sourceFiles` returns nothing --
    // a path mistake would read as a clean bill of health.
    expect(sourceFiles(SRC).length).toBeGreaterThan(100);
  });

  it('catches a planted offender, so the regex is known to bite', () => {
    expect(BANNED.test('VALUES (?, NOW())')).toBe(true);
    expect(BANNED.test('VALUES (?, CURDATE())')).toBe(true);
    expect(BANNED.test('DEFAULT CURRENT_TIMESTAMP(6)')).toBe(true);
    // And does not fire on the forms that are correct.
    expect(BANNED.test('VALUES (?, UTC_TIMESTAMP())')).toBe(false);
    expect(BANNED.test('VALUES (?, UTC_DATE())')).toBe(false);
    // Nor on JavaScript's own clock, which is UTC and entirely fine.
    expect(BANNED.test('const now = Date.now();')).toBe(false);
    expect(BANNED.test('new Date(Date.now() - 1000)')).toBe(false);
  });
});
