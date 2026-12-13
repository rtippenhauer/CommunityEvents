import {
  DEFAULT_COMMUNITY_TIME_ZONE,
  wallClockToInstant,
} from '../src/common/utils/timezone.util';

/**
 * Builds `events.starts_at` for a fixture (v2-98).
 *
 * Every suite used to seed `eventDate: toDateColumn('2026-03-14')` and
 * `eventTime: toTimeColumn('18:30')`. Those columns are gone and the start is a
 * UTC instant, so a fixture has to say which zone its wall-clock is in — and
 * for a seeded community that is the schema default, because nothing in these
 * suites sets a timezone.
 *
 * **Not `new Date('2026-03-14T18:30:00Z')`.** Writing the wall-clock straight
 * through as if it were UTC is exactly the bug this item exists to remove: the
 * event would be seeded four or five hours away from the time the test means,
 * and an RSVP-cutoff or Upcoming assertion would pass or fail for the wrong
 * reason depending on the month.
 */
export function startsAt(date: string, time = '18:30'): Date {
  return wallClockToInstant(date, time, DEFAULT_COMMUNITY_TIME_ZONE);
}

/**
 * A date `days` from today, as `YYYY-MM-DD`, in the community's zone.
 *
 * Several suites carried a private copy of this that read `new
 * Date().toISOString()` — UTC, so after 19:00 Eastern it returned tomorrow and
 * a "today" fixture seeded the wrong day. That is the v2-93 shape, in the test
 * helpers rather than the app.
 */
export function dayOffset(days: number): string {
  const now = new Date();
  const base = wallClockToInstant(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: DEFAULT_COMMUNITY_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now),
    '12:00',
    DEFAULT_COMMUNITY_TIME_ZONE,
  );
  base.setUTCDate(base.getUTCDate() + days);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: DEFAULT_COMMUNITY_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(base);
}

/** `startsAt` for a day relative to today — the common fixture shape. */
export function startsAtOffset(days: number, time = '18:30'): Date {
  return startsAt(dayOffset(days), time);
}
