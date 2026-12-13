import type { locations as Location } from '@prisma/client';
import type { PrismaService } from '../../database/prisma/prisma.service';
import { EventStatus } from '../../database/enums';
import { todayInZone, wallClockToInstant } from './timezone.util';

/**
 * The instant today began where the community is, as the lower bound on
 * `events.starts_at` (v2-98).
 *
 * Was `easternToday()`, a 'YYYY-MM-DD' in a hardcoded America/New_York. The
 * zone is a parameter now because this module is pure and the caller has
 * already resolved it -- a community outside Eastern was getting Eastern's idea
 * of which day it was, which decided whether a renamed location propagated to a
 * dinner happening tonight.
 */
export function startOfTodayIn(zone: string, now: Date = new Date()): Date {
  return wallClockToInstant(todayInZone(zone, now), '00:00:00', zone);
}

/** The location columns an event keeps its own copy of. */
export type EventLocationDetails = Pick<Location, 'id' | 'name' | 'address' | 'lat' | 'lng'>;

/**
 * The titles the event form writes by itself, as prefixes: a title equal to
 * one of these plus the location's name was composed by us, not typed by a
 * person. The legacy 'Bear Dinner at ' is still here because DinnerBears
 * events predate the configurable term. Kept in step with the same list in
 * `event-form-dialog.component.ts`, which decides when to re-fill the field.
 */
export function generatedTitlePrefixes(dinnerTerm: string): string[] {
  return [`${dinnerTerm} at `, 'Bear Dinner at '];
}

/**
 * The event's new title after its location was renamed, or null to leave the
 * title alone.
 *
 * Only an exact match is rewritten. A title that merely *contains* the old
 * name may well have been typed by a member ("Terry's birthday at the old
 * place"), and silently editing someone's words is worse than leaving a stale
 * name: the stale name is visible and fixable, a rewrite is neither.
 */
export function retitleForRename(
  title: string,
  previousName: string,
  newName: string,
  dinnerTerm: string,
): string | null {
  if (previousName === newName) return null;
  for (const prefix of generatedTitlePrefixes(dinnerTerm)) {
    if (title === `${prefix}${previousName}`) return `${prefix}${newName}`;
  }
  return null;
}

/**
 * Events keep their own copy of their location's name, address and
 * coordinates, so a past dinner still shows where it actually was after the
 * place is renamed or moves. Upcoming (and today's) events should follow the
 * location, though -- otherwise correcting a location leaves the old text on
 * every dinner already scheduled there, and the only workaround (switching the
 * event away and back) emails every RSVP a "details changed" notice.
 * Cancelled and past events are left alone. Sends nothing.
 *
 * Both the manual edit and enrichment write through this one helper (v1 PR
 * #41); a rename that took any other path would leave the copy stale. Scoped by
 * the tenant extension like any other `events` write -- a location id already
 * belongs to exactly one community, so the predicate only narrows further.
 *
 * Pass `previousName` and `dinnerTerm` to carry a rename into the event
 * *title* as well. The title is a separate column written once when the event
 * is created, so without this a renamed location left the old name -- and for
 * a home named by its street address, the address -- on the detail page of
 * every event already scheduled there, while the list card beside it showed
 * the new name.
 */
export async function refreshUpcomingEventLocations(
  prisma: Pick<PrismaService, 'events'>,
  location: EventLocationDetails,
  /**
   * The community's timezone. Required, not defaulted: a default would be a
   * second place that decides which zone a community is in, and the point of
   * `resolveTimeZone` is that there is exactly one.
   */
  zone: string,
  options: { previousName?: string | null; dinnerTerm?: string | null } = {},
): Promise<number> {
  const where = {
    locationId: location.id,
    // "Today and later", measured where the community is. Note this object is
    // assigned to a variable before it reaches Prisma, so TypeScript applies no
    // excess-property check to it -- a stale field name here compiles and fails
    // at runtime, which is how the old `eventDate` survived the v2-98 refactor
    // until the e2e suite caught it.
    startsAt: { gte: startOfTodayIn(zone) },
    status: { not: EventStatus.CANCELLED },
  };

  const result = await prisma.events.updateMany({
    where,
    data: {
      locationName: location.name,
      locationAddress: location.address,
      locationLat: location.lat,
      locationLng: location.lng,
    },
  });

  // Row at a time rather than one updateMany: each new title depends on the
  // row's own current title, which SQL cannot express here.
  const { previousName, dinnerTerm } = options;
  if (previousName && dinnerTerm && previousName !== location.name) {
    const scheduled = await prisma.events.findMany({ where, select: { id: true, title: true } });
    for (const event of scheduled) {
      const title = retitleForRename(event.title, previousName, location.name, dinnerTerm);
      if (title) await prisma.events.update({ where: { id: event.id }, data: { title } });
    }
  }

  return result.count;
}
