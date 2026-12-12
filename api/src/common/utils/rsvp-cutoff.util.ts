/**
 * The two boundaries either side of an event's start.
 *
 * **They are different boundaries on purpose**, and they are stated together
 * here so a reader sees that rather than discovering it. One runs backwards
 * from the start and closes RSVPs; the other runs forwards and moves the event
 * out of Upcoming. They happen to be similar magnitudes, which is exactly how
 * one gets reused for the other.
 */

/**
 * RSVP closes 150 minutes (2.5 hours) **before** the start — the point at which
 * the reservation coordinator finalizes the headcount with the location. Shared
 * by RSVP enforcement and event invite-link expiration so both agree on the
 * same instant.
 */
export const RSVP_CUTOFF_MINUTES_BEFORE = 150;

/**
 * An event stays in Upcoming until 120 minutes (2 hours) **after** the start,
 * and is Past from then on (v2-99).
 *
 * Rob settled on two hours after first saying one (2026-12-07): "it only stays
 * upcoming for an 2 hours past the start time. At that point it should be
 * past." The reason for a grace window at all is his too: "I don't think we
 * want to do it right at the event time because someone running late might
 * want to see it." Two hours is the window a dinner actually occupies —
 * somebody arriving at 7:15, or still at the table at 8, is looking at a live
 * event rather than a historical one.
 */
export const UPCOMING_GRACE_MINUTES_AFTER = 120;

/**
 * The instant RSVP closes for an event starting at `startsAt`.
 *
 * **This used to need a timezone and no longer does.** It took a wall-clock
 * date and time, rebuilt the real instant by measuring the America/New_York
 * offset, and did calendar arithmetic to roll the date back when the cutoff
 * crossed midnight. All of that was correct and all of it is gone: `v2-98`
 * stores the start as an instant, so the cutoff is a subtraction. DST cannot
 * enter into it, because there are no wall-clocks left to interpret.
 */
export function computeRsvpCutoffAt(startsAt: Date): Date {
  return new Date(startsAt.getTime() - RSVP_CUTOFF_MINUTES_BEFORE * 60_000);
}

/** Whether RSVP has closed for an event starting at `startsAt`. */
export function isPastRsvpCutoff(startsAt: Date, now: Date = new Date()): boolean {
  return now >= computeRsvpCutoffAt(startsAt);
}

/**
 * The instant an event starting at `startsAt` stops being Upcoming.
 *
 * Past from this moment, so an event belongs to exactly one of the two lists
 * and never falls out of both.
 */
export function upcomingUntil(startsAt: Date): Date {
  return new Date(startsAt.getTime() + UPCOMING_GRACE_MINUTES_AFTER * 60_000);
}

/**
 * Whether an event has dropped out of Upcoming.
 *
 * **Not "has it started".** An event in progress is still Upcoming for two
 * hours; see `UPCOMING_GRACE_MINUTES_AFTER`.
 */
export function isPastUpcomingWindow(startsAt: Date, now: Date = new Date()): boolean {
  return now >= upcomingUntil(startsAt);
}

/**
 * The **exclusive** lower bound on `startsAt` for Upcoming at `now`.
 *
 * Put it in a Prisma `where` as `{ startsAt: { gt: upcomingCutoffInstant() } }`
 * — indexable against `idx_city_starts_at`. The same question asked of the two
 * old wall-clock columns needed raw SQL over a computed expression and could
 * not use the index at all.
 *
 * **`gt`, not `gte`.** An event exactly 120 minutes past its start is Past —
 * "it only stays upcoming for an 2 hours past the start time. At that point it
 * should be past" (Rob, 2026-12-07) — so `isPastUpcomingWindow` returns true at
 * the boundary and an inclusive bound would have put that one event in both
 * lists. Caught by the spec that asserts the query bound and the predicate
 * cannot disagree, which is the clause of v2-99's definition of done requiring
 * an event to belong to exactly one list.
 */
export function upcomingCutoffInstant(now: Date = new Date()): Date {
  return new Date(now.getTime() - UPCOMING_GRACE_MINUTES_AFTER * 60_000);
}
