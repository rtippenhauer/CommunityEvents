/**
 * What time it is in a community (v2-98).
 *
 * **A community is a row, so its timezone is a column.** Before this file,
 * `America/New_York` was hardcoded in eleven places across seven files — the
 * RSVP cutoff, ICS generation, the calendar feed's `X-WR-TIMEZONE`, admin
 * reporting, the event list's notion of "today", the location snapshot and the
 * Facebook sync. Every tenant on the deployment is Eastern today, so this was
 * latent rather than live; a community in Denver would have got Eastern
 * cutoffs, Eastern calendar files and an Eastern "today".
 *
 * **Rendered in the community's zone, not the viewer's** (Rob, 2026-12-07).
 * Browser-local display was asked for first and then withdrawn: these dinners
 * happen in restaurants, so the event's local time is the truth. A member
 * checking the app from London should see a 6:30 dinner as 6:30, not 11:30 PM,
 * and an admin creating an event while travelling must not have their own zone
 * taken for the community's.
 *
 * **Nothing reads `tenant.timezone` at a call site.** Resolution goes through
 * `resolveTimeZone` because a per-city zone is expected rather than
 * hypothetical (Rob, 2026-12-10: "we might have to do it based on City if we
 * head down cities because I could see a community spanning multiple states").
 * The city column exists from the start and overrides the tenant's when set, so
 * a caller never has to be found again.
 */

/**
 * The zone every community that existed when this column was added was in, and
 * the fallback when a stored zone is missing or unusable.
 *
 * This is the value the `v2-98` migration wrote to every existing tenant, and
 * it is deliberately a real zone rather than UTC: falling back to UTC would
 * silently move every dinner five hours, which is the exact failure the item
 * exists to fix. A fallback should keep today's behaviour, and today's
 * behaviour is Eastern.
 */
export const DEFAULT_COMMUNITY_TIME_ZONE = 'America/New_York';

/**
 * Whether this runtime can actually do arithmetic in `zone`.
 *
 * Checked rather than trusted because a container built without full ICU knows
 * only UTC — the same reason `resolveQuotaTimeZone` checks. A stage image that
 * lost its ICU data would otherwise throw a RangeError from inside event
 * rendering rather than reporting a misconfiguration.
 */
export function isKnownTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Every canonical zone this runtime offers, read once.
 *
 * `UTC` is added because `supportedValuesOf` leaves it out — it is a link to
 * `Etc/UTC` rather than a canonical zone — and it is a legitimate choice for a
 * community that wants no local time at all.
 */
let selectableZones: Set<string> | null = null;
function zoneCatalogue(): Set<string> | null {
  if (selectableZones) return selectableZones;
  const intl = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] };
  try {
    const zones = intl.supportedValuesOf?.('timeZone');
    if (!zones?.length) return null;
    selectableZones = new Set([...zones, 'UTC']);
    return selectableZones;
  } catch {
    return null;
  }
}

/**
 * Whether `zone` may be **stored** as a community's or a city's zone.
 *
 * Stricter than `isKnownTimeZone`, and the difference is the point.
 * `Intl` also accepts the tz database's legacy fixed-offset names — `EST`,
 * `MST`, `HST`, `EST5EDT` — and those are not what an admin choosing "EST"
 * means. `EST` is UTC-5 *all year*: it reports EST in July, so every summer
 * event would be an hour out with nothing on screen to explain it. The
 * canonical list excludes them, which is also exactly the list the picker
 * offers, so the server accepts precisely what the UI can produce.
 *
 * Reading is deliberately permissive by comparison: a value already in a
 * column still renders through `isKnownTimeZone` rather than falling back, so
 * tightening this never makes an existing community's events unviewable.
 */
export function isSelectableTimeZone(zone: string): boolean {
  const catalogue = zoneCatalogue();
  // A runtime too old to enumerate its own zones: fall back to "can we do
  // arithmetic in it", which is where this check started.
  if (!catalogue) return isKnownTimeZone(zone);
  return catalogue.has(zone);
}

/**
 * The zone a community's times are in: the city's if it has one, else the
 * community's, else Eastern.
 *
 * **The single answer**, in the same sense as `resolveDefaultCityId` — a
 * caller that reads either column directly is the thing that has to be found
 * again when the next level is added.
 *
 * Falls back rather than throwing. A mistyped zone should not make a
 * community's events unviewable; it should render them the way they rendered
 * before the column existed, and let the caller notice.
 */
export function resolveTimeZone(source: {
  tenantTimeZone?: string | null;
  cityTimeZone?: string | null;
}): { timeZone: string; invalid?: string } {
  // City first: a community spanning two states is the case this ordering is
  // for, and a city-level zone is always more specific than the tenant's.
  const candidates = [source.cityTimeZone, source.tenantTimeZone];

  for (const raw of candidates) {
    const candidate = raw?.trim();
    if (!candidate) continue;
    if (isKnownTimeZone(candidate)) return { timeZone: candidate };
    return { timeZone: DEFAULT_COMMUNITY_TIME_ZONE, invalid: candidate };
  }

  return { timeZone: DEFAULT_COMMUNITY_TIME_ZONE };
}

/**
 * How far `zone` is from UTC at a given instant, in milliseconds, expressed so
 * that `instant + offset` reads as the local wall-clock.
 *
 * Measured rather than assumed, which is what makes every function here
 * DST-aware without a table of transition dates.
 */
function zoneOffsetMs(instant: Date, zone: string): number {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(instant);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '00';
  // `hour12: false` renders midnight as 24 in some ICU versions; normalise it,
  // because `T24:00:00Z` is not a date this parser accepts.
  const hour = get('hour') === '24' ? '00' : get('hour');
  const asIfUtc = new Date(
    `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}:${get('second')}Z`,
  );
  return asIfUtc.getTime() - instant.getTime();
}

/**
 * The real UTC instant at which a wall-clock date and time occurs in `zone`.
 *
 * This is the conversion `v2-62` found written backwards in `ics.util.ts`,
 * which is why it lives in one place now: a timestamp five hours early in one
 * file is a sign the rule is misunderstood, not that one line was typed wrong.
 *
 * `timeStr` accepts `HH:MM` or `HH:MM:SS`; a Prisma `@db.Time` column renders
 * as the latter.
 *
 * **Measured twice on purpose.** The first offset is read at the wall-clock
 * interpreted as UTC, which can sit on the wrong side of a DST transition from
 * the instant it names — within an hour of the spring-forward or fall-back the
 * single-pass version lands an hour out. Re-measuring at the candidate instant
 * and re-applying fixes it. Ambiguous wall-clocks during the fall-back hour
 * resolve to the first (daylight) occurrence, and nonexistent ones during the
 * spring-forward gap resolve forward into standard time; neither is a time a
 * dinner is scheduled at, but both are defined rather than accidental.
 */
export function wallClockToInstant(dateStr: string, timeStr: string, zone: string): Date {
  const [h = 0, min = 0, sec = 0] = timeStr.split(':').map(Number);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const naive = new Date(`${dateStr}T${pad(h)}:${pad(min)}:${pad(sec)}Z`);

  const firstGuess = new Date(naive.getTime() - zoneOffsetMs(naive, zone));
  const refined = new Date(naive.getTime() - zoneOffsetMs(firstGuess, zone));
  return refined;
}

/**
 * An instant seen as a wall-clock in `zone`: the inverse of
 * `wallClockToInstant`.
 *
 * Returns the two halves separately because that is the shape the HTTP
 * response has always had — `eventDate` and `eventTime` stay the JSON keys the
 * frontend consumes after `v2-98` drops the two columns behind them, so the
 * frontend is unchanged and a test says so.
 */
export function instantToWallClock(
  instant: Date,
  zone: string,
): { date: string; time: string } {
  const shifted = new Date(instant.getTime() + zoneOffsetMs(instant, zone));
  const iso = shifted.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 19) };
}

/**
 * Today's date in a community's zone, as `YYYY-MM-DD`.
 *
 * **Not `toDateString(new Date())`.** That reads UTC components, which is right
 * for a Prisma DATE column — those come back as midnight UTC, so the UTC parts
 * *are* the stored date — and wrong for an instant. From 19:00 Eastern (20:00
 * in summer) the UTC date has already rolled over, so every event happening
 * that evening compared as yesterday's.
 *
 * That was `v2-93`, found by Glitch through the Facebook sync (relayed by Rob,
 * 2026-12-06: "it looks like the server is comparing the time in UTC, where
 * 9:03 PM tonight already passed") — right about the cause, and it was not only
 * the sync. Three callers had it, and dinners are an evening activity, so all
 * three failed only in the window they were needed. This replaces
 * `easternDateString`, which was that fix with the zone baked in.
 */
export function todayInZone(zone: string, instant: Date = new Date()): string {
  return instantToWallClock(instant, zone).date;
}

/**
 * The short name a zone goes by at a given instant — `EST`, `EDT`, `MDT`.
 *
 * **Measured at the instant, not looked up for the zone**, because the answer
 * changes with DST: the same community is `EST` in January and `EDT` in July,
 * and an invite for a July dinner that says `EST` is telling the reader
 * something false about an hour.
 *
 * `v2-98`'s definition of done asks that every rendered time say which zone it
 * is in — "a labelled time is what makes the community's zone defensible to a
 * member who is somewhere else". The ICS feed and the invite emails carried a
 * hardcoded `ET` before this, which was correct only for communities in
 * Eastern and silently wrong for the rest.
 *
 * Falls back to the offset form (`GMT-5`) when the runtime has no short name
 * for the zone, which is what `Intl` gives for most of the world anyway.
 */
export function zoneAbbreviation(instant: Date, zone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    timeZoneName: 'short',
  }).formatToParts(instant);
  return parts.find((p) => p.type === 'timeZoneName')?.value ?? '';
}
