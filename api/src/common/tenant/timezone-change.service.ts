import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma/prisma.service';
import { instantToWallClock, wallClockToInstant, zoneAbbreviation } from '../utils/timezone.util';

/**
 * What to do with events that already exist when a zone changes (v2-98).
 *
 * `keep_clock` rewrites `starts_at` so the wall-clock an admin typed survives
 * the move: a 6:30 PM dinner stays a 6:30 PM dinner, at a different instant.
 * `keep_instant` writes nothing and lets the displayed time shift instead.
 *
 * **Neither is the safe default, which is why there isn't one.** Correcting a
 * misconfigured zone means `keep_clock` -- the times were always meant to be
 * local times in the right zone, and nobody fixing a setting intends to move
 * every dinner by three hours. A community that has genuinely relocated means
 * `keep_instant`. The server cannot tell these apart, so it refuses to guess
 * and the admin is asked (Rob, 2026-12-13).
 */
export type ExistingEventsMode = 'keep_clock' | 'keep_instant';

/** One event, rendered the three ways the confirmation dialog compares. */
export interface TimeZoneChangeSample {
  title: string;
  /** How it reads today, in the zone being left. */
  current: string;
  /** How it would read under `keep_clock` -- same clock, new label. */
  keepClock: string;
  /** How it would read under `keep_instant` -- same moment, new clock. */
  keepInstant: string;
}

/** The blast radius of a zone change, before anybody commits to it. */
export interface TimeZoneChangeImpact {
  from: string;
  to: string;
  /** Future events whose rendered time this change would touch. */
  affected: number;
  /** The soonest affected event, or null when there are none. */
  sample: TimeZoneChangeSample | null;
}

/**
 * Moving a community or a city between timezones, and what that does to the
 * events already on the calendar (v2-98).
 *
 * **Only future events are ever rewritten.** A dinner that has already started
 * happened at the moment it happened; rewriting it would falsify a record to
 * tidy a setting, and the attendees' own calendars have long since fired. The
 * cut is `starts_at > now`, not `v2-99`'s two-hour Upcoming grace, because an
 * event in progress is still one nobody should be moving out from under.
 *
 * Shared by both write paths on purpose. A community's zone and a city's
 * override are the same question asked at two levels, and the first version of
 * this shipped the preview on neither.
 */
@Injectable()
export class TimeZoneChangeService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Events a change to the **community's** zone would touch: the ones with no
   * city override standing between them and it.
   *
   * An event in a city that carries its own zone is unaffected by definition,
   * which is the whole point of the override -- and counting it would overstate
   * the damage to an admin deciding whether to go ahead.
   */
  communityScope(now: Date): Prisma.eventsWhereInput {
    return {
      startsAt: { gt: now },
      OR: [{ cityId: null }, { city: { timezone: null } }],
    };
  }

  /** Events a change to one city's override would touch: that city's. */
  cityScope(cityId: number, now: Date): Prisma.eventsWhereInput {
    return { startsAt: { gt: now }, cityId };
  }

  /**
   * What the change would do, without doing it.
   *
   * Returns `affected: 0` when the resolved zone is not actually moving --
   * clearing a city override that already matched the community's zone is a
   * write, but it is not a change anybody can see, and the dialog should not
   * ask about it.
   */
  async impact(opts: {
    scope: Prisma.eventsWhereInput;
    from: string;
    to: string;
    now?: Date;
  }): Promise<TimeZoneChangeImpact> {
    const { scope, from, to } = opts;
    if (from === to) return { from, to, affected: 0, sample: null };

    const [affected, soonest] = await Promise.all([
      this.prisma.events.count({ where: scope }),
      this.prisma.events.findFirst({
        where: scope,
        orderBy: { startsAt: 'asc' },
        select: { title: true, startsAt: true },
      }),
    ]);

    return {
      from,
      to,
      affected,
      sample: soonest
        ? {
            title: soonest.title,
            current: describe(soonest.startsAt, from),
            keepClock: describe(shift(soonest.startsAt, from, to), to),
            keepInstant: describe(soonest.startsAt, to),
          }
        : null,
    };
  }

  /**
   * Rewrites future events so their wall-clock survives the move.
   *
   * A no-op for `keep_instant`, which is the mode that means "the stored
   * moments are already right". Runs on the caller's transaction client so the
   * zone and the events it governs can never be half-written -- a failure
   * partway through would otherwise leave some dinners moved and some not, with
   * nothing on screen to say which.
   *
   * Each row is updated individually because the new instant is not a constant
   * offset from the old one: a shift that crosses a DST boundary moves some of
   * a community's events by three hours and others by two, and a single `UPDATE
   * ... INTERVAL` would quietly get the far side of the transition wrong.
   */
  async shiftExisting(
    tx: Prisma.TransactionClient,
    opts: { scope: Prisma.eventsWhereInput; from: string; to: string; mode: ExistingEventsMode },
  ): Promise<number> {
    if (opts.mode === 'keep_instant' || opts.from === opts.to) return 0;

    const events = await tx.events.findMany({
      where: opts.scope,
      select: { id: true, startsAt: true },
    });

    for (const event of events) {
      await tx.events.update({
        where: { id: event.id },
        data: { startsAt: shift(event.startsAt, opts.from, opts.to) },
      });
    }
    return events.length;
  }
}

/** The instant that shows the same wall-clock in `to` as `instant` does in `from`. */
function shift(instant: Date, from: string, to: string): Date {
  const wall = instantToWallClock(instant, from);
  return wallClockToInstant(wall.date, wall.time, to);
}

/** An instant as a reader in `zone` would see it, labelled with the zone. */
function describe(instant: Date, zone: string): string {
  const formatted = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(instant);
  return `${formatted} ${zoneAbbreviation(instant, zone)}`.trim();
}
