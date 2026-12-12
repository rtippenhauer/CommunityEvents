import { describe, expect, it } from 'vitest';
import {
  RSVP_CUTOFF_MINUTES_BEFORE,
  UPCOMING_GRACE_MINUTES_AFTER,
  computeRsvpCutoffAt,
  isPastRsvpCutoff,
  isPastUpcomingWindow,
  upcomingCutoffInstant,
  upcomingUntil,
} from './rsvp-cutoff.util';

/**
 * These used to be wall-clock tests: a date string, a time string, and a pinned
 * `Z` value proving the America/New_York conversion was DST-aware. The
 * conversion moved to `timezone.util.ts` (v2-98) and the event now stores an
 * instant, so what is left here is arithmetic either side of that instant. The
 * DST cases did not disappear -- see `timezone.util.spec.ts`, which is where a
 * wall-clock is interpreted now.
 */

const START = new Date('2026-07-14T22:30:00Z'); // 6:30 PM Eastern

describe('the two boundaries are different boundaries', () => {
  it('runs 150 minutes backwards and 120 minutes forwards', () => {
    // Stated as a test because the two are similar magnitudes, which is
    // exactly how one gets reused for the other.
    expect(RSVP_CUTOFF_MINUTES_BEFORE).toBe(150);
    expect(UPCOMING_GRACE_MINUTES_AFTER).toBe(120);
    expect(computeRsvpCutoffAt(START).getTime()).toBeLessThan(START.getTime());
    expect(upcomingUntil(START).getTime()).toBeGreaterThan(START.getTime());
  });
});

describe('computeRsvpCutoffAt', () => {
  it('is 2.5 hours before the start', () => {
    expect(computeRsvpCutoffAt(START).toISOString()).toBe('2026-07-14T20:00:00.000Z');
  });

  it('crosses midnight without calendar arithmetic', () => {
    // The old implementation rolled the date back by hand when the cutoff
    // landed on the previous day. Subtracting from an instant cannot get this
    // wrong.
    expect(computeRsvpCutoffAt(new Date('2026-07-14T01:00:00Z')).toISOString()).toBe(
      '2026-07-13T22:30:00.000Z',
    );
  });
});

describe('isPastRsvpCutoff', () => {
  it('is open one minute before the cutoff', () => {
    expect(isPastRsvpCutoff(START, new Date('2026-07-14T19:59:00Z'))).toBe(false);
  });

  it('is closed exactly at the cutoff', () => {
    expect(isPastRsvpCutoff(START, new Date('2026-07-14T20:00:00Z'))).toBe(true);
  });

  it('is closed after the cutoff', () => {
    expect(isPastRsvpCutoff(START, new Date('2026-07-14T20:01:00Z'))).toBe(true);
  });

  it('is open well before the event', () => {
    expect(isPastRsvpCutoff(START, new Date('2026-07-01T12:00:00Z'))).toBe(false);
  });
});

/**
 * v2-99's definition of done asks for a test at 1h59m and 2h01m past the start,
 * and says to move the event rather than the clock (Rob, 2026-12-07) -- so
 * these build the start relative to a fixed `now` instead of faking a clock.
 */
describe('isPastUpcomingWindow', () => {
  const now = new Date('2026-07-14T22:30:00Z');
  const minutesBefore = (m: number): Date => new Date(now.getTime() - m * 60_000);

  it('an event that started 119 minutes ago is still Upcoming', () => {
    expect(isPastUpcomingWindow(minutesBefore(119), now)).toBe(false);
  });

  it('an event that started 121 minutes ago is Past', () => {
    expect(isPastUpcomingWindow(minutesBefore(121), now)).toBe(true);
  });

  it('flips exactly at two hours', () => {
    expect(isPastUpcomingWindow(minutesBefore(120), now)).toBe(true);
  });

  it('an event in progress is Upcoming, not Past', () => {
    // The grace window exists for this: "someone running late might want to
    // see it" (Rob, 2026-12-07).
    expect(isPastUpcomingWindow(minutesBefore(30), now)).toBe(false);
  });

  it('an event that has not started is Upcoming', () => {
    expect(isPastUpcomingWindow(new Date(now.getTime() + 3_600_000), now)).toBe(false);
  });
});

describe('upcomingCutoffInstant', () => {
  it('is the lower bound a Prisma where clause compares startsAt against', () => {
    const now = new Date('2026-07-14T22:30:00Z');
    expect(upcomingCutoffInstant(now).toISOString()).toBe('2026-07-14T20:30:00.000Z');
  });

  it('agrees with isPastUpcomingWindow, so one list cannot contradict the other', () => {
    // An event belongs to exactly one of Upcoming and Past. If the bound used
    // by the query and the predicate used elsewhere ever disagreed, an event
    // would vanish from both -- which is the second clause of v2-99's
    // definition of done.
    const now = new Date('2026-07-14T22:30:00Z');
    const bound = upcomingCutoffInstant(now);
    for (const offset of [-121, -120, -119, 0, 60]) {
      const startsAt = new Date(now.getTime() + offset * 60_000);
      // `gt`, matching the where clause the bound is written for.
      const inUpcomingQuery = startsAt > bound;
      expect(inUpcomingQuery).toBe(!isPastUpcomingWindow(startsAt, now));
    }
  });
});
