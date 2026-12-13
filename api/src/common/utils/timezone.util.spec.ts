import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COMMUNITY_TIME_ZONE,
  instantToWallClock,
  isKnownTimeZone,
  resolveTimeZone,
  todayInZone,
  wallClockToInstant,
  isSelectableTimeZone,
  zoneAbbreviation,
} from './timezone.util';

const NY = 'America/New_York';
const DENVER = 'America/Denver';

describe('resolveTimeZone', () => {
  it('prefers the city over the community, because a community can span states', () => {
    expect(resolveTimeZone({ tenantTimeZone: NY, cityTimeZone: DENVER })).toEqual({
      timeZone: DENVER,
    });
  });

  it('falls back to the community when the city has none', () => {
    expect(resolveTimeZone({ tenantTimeZone: DENVER, cityTimeZone: null })).toEqual({
      timeZone: DENVER,
    });
  });

  it('treats a blank city zone as absent rather than as a zone', () => {
    expect(resolveTimeZone({ tenantTimeZone: DENVER, cityTimeZone: '   ' })).toEqual({
      timeZone: DENVER,
    });
  });

  it('falls back to Eastern, not UTC, when nothing is stored', () => {
    // Falling back to UTC would move every dinner five hours, which is the
    // failure this item exists to fix.
    expect(resolveTimeZone({})).toEqual({ timeZone: DEFAULT_COMMUNITY_TIME_ZONE });
    expect(DEFAULT_COMMUNITY_TIME_ZONE).toBe(NY);
  });

  it('reports a stored zone this runtime cannot use instead of throwing', () => {
    expect(resolveTimeZone({ tenantTimeZone: 'Mars/Olympus_Mons' })).toEqual({
      timeZone: DEFAULT_COMMUNITY_TIME_ZONE,
      invalid: 'Mars/Olympus_Mons',
    });
  });

  it('does not fall through a bad city zone to a good tenant one', () => {
    // A mistyped city zone is a misconfiguration to surface, not something to
    // paper over with the tenant's -- silently rendering Eastern times under a
    // Denver city is how the original bug stayed invisible.
    expect(resolveTimeZone({ tenantTimeZone: NY, cityTimeZone: 'Nowhere/Here' })).toEqual({
      timeZone: DEFAULT_COMMUNITY_TIME_ZONE,
      invalid: 'Nowhere/Here',
    });
  });
});

describe('isKnownTimeZone', () => {
  it('accepts a real zone and refuses a made-up one', () => {
    expect(isKnownTimeZone(NY)).toBe(true);
    expect(isKnownTimeZone('Mars/Olympus_Mons')).toBe(false);
  });
});

/**
 * These are the specs `v2-62`'s definition of done asks for: a known local time
 * pinned to its expected `Z` value, "so the next person cannot 'fix' it back".
 */
describe('wallClockToInstant', () => {
  it('converts a winter Eastern evening to UTC (EST, +5)', () => {
    expect(wallClockToInstant('2026-11-18', '17:42:37', NY).toISOString()).toBe(
      '2026-11-18T22:42:37.000Z',
    );
  });

  it('converts a summer Eastern evening to UTC (EDT, +4)', () => {
    expect(wallClockToInstant('2026-07-14', '18:30', NY).toISOString()).toBe(
      '2026-07-14T22:30:00.000Z',
    );
  });

  it('accepts HH:MM and HH:MM:SS identically', () => {
    expect(wallClockToInstant('2026-07-14', '18:30', NY).toISOString()).toBe(
      wallClockToInstant('2026-07-14', '18:30:00', NY).toISOString(),
    );
  });

  it('uses the zone it is given, not a hardcoded one', () => {
    // The whole point of the item: a Denver community's 18:30 is not Eastern.
    expect(wallClockToInstant('2026-07-14', '18:30', DENVER).toISOString()).toBe(
      '2026-07-15T00:30:00.000Z',
    );
  });

  it('is DST-aware across the spring-forward boundary', () => {
    // 2026-03-08 02:00 EST -> 03:00 EDT. 01:30 is still EST (+5).
    expect(wallClockToInstant('2026-03-08', '01:30', NY).toISOString()).toBe(
      '2026-03-08T06:30:00.000Z',
    );
    // 04:00 is EDT (+4).
    expect(wallClockToInstant('2026-03-08', '04:00', NY).toISOString()).toBe(
      '2026-03-08T08:00:00.000Z',
    );
  });

  it('is DST-aware across the fall-back boundary', () => {
    // 2026-11-01 02:00 EDT -> 01:00 EST. 00:30 is EDT (+4).
    expect(wallClockToInstant('2026-11-01', '00:30', NY).toISOString()).toBe(
      '2026-11-01T04:30:00.000Z',
    );
    // 05:00 is EST (+5).
    expect(wallClockToInstant('2026-11-01', '05:00', NY).toISOString()).toBe(
      '2026-11-01T10:00:00.000Z',
    );
  });

  it('resolves the ambiguous fall-back hour to the first occurrence', () => {
    // 01:30 happens twice on 2026-11-01. Defined rather than accidental: the
    // daylight (+4) occurrence wins.
    expect(wallClockToInstant('2026-11-01', '01:30', NY).toISOString()).toBe(
      '2026-11-01T05:30:00.000Z',
    );
  });
});

describe('instantToWallClock', () => {
  it('is the inverse of wallClockToInstant', () => {
    const instant = wallClockToInstant('2026-11-18', '17:42:37', NY);
    expect(instantToWallClock(instant, NY)).toEqual({
      date: '2026-11-18',
      time: '17:42:37',
    });
  });

  it('renders one instant differently in two zones', () => {
    const instant = new Date('2026-07-14T22:30:00Z');
    expect(instantToWallClock(instant, NY)).toEqual({ date: '2026-07-14', time: '18:30:00' });
    expect(instantToWallClock(instant, DENVER)).toEqual({ date: '2026-07-14', time: '16:30:00' });
  });

  it('rolls the date back for a late-evening Eastern event', () => {
    // The v2-93 shape: 21:03 Eastern is already tomorrow in UTC.
    expect(instantToWallClock(new Date('2026-12-07T02:03:00Z'), NY)).toEqual({
      date: '2026-12-06',
      time: '21:03:00',
    });
  });
});

/** The v2-93 regression, now asked in the community's zone rather than Eastern. */
describe('todayInZone', () => {
  it('is still yesterday just after UTC midnight', () => {
    expect(todayInZone(NY, new Date('2026-12-07T00:10:00Z'))).toBe('2026-12-06');
  });

  it('rolls over at local midnight, not UTC midnight', () => {
    expect(todayInZone(NY, new Date('2026-12-07T04:59:00Z'))).toBe('2026-12-06');
    expect(todayInZone(NY, new Date('2026-12-07T05:01:00Z'))).toBe('2026-12-07');
  });

  it('rolls over at a different moment in a different zone', () => {
    const instant = new Date('2026-12-07T05:01:00Z');
    expect(todayInZone(NY, instant)).toBe('2026-12-07');
    expect(todayInZone(DENVER, instant)).toBe('2026-12-06');
  });
});

describe('isSelectableTimeZone', () => {
  it('accepts the canonical zones and UTC', () => {
    for (const zone of ['America/New_York', 'America/Denver', 'Europe/Berlin', 'UTC']) {
      expect(isSelectableTimeZone(zone)).toBe(true);
    }
  });

  // The whole reason this is separate from `isKnownTimeZone`. `Intl` accepts
  // these -- they are real tz database entries -- but they are FIXED offsets:
  // `EST` reports EST in July. An admin choosing it means "US Eastern" and
  // would get a community that never observes daylight saving, with nothing on
  // screen to say so.
  it.each(['EST', 'MST', 'HST', 'EST5EDT'])('refuses the legacy fixed-offset name %s', (zone) => {
    expect(isKnownTimeZone(zone)).toBe(true);
    expect(isSelectableTimeZone(zone)).toBe(false);
  });

  it.each(['Mars/Olympus', 'UTC+5', ''])('refuses %p, which is not a zone at all', (zone) => {
    expect(isSelectableTimeZone(zone)).toBe(false);
  });
});

/**
 * Zones that do not observe daylight saving (Rob, 2026-12-13).
 *
 * Nothing here is a list of which places switch and which do not -- the
 * offset is **measured** at the instant in question, every time, by asking
 * `Intl` to render it. That is why Arizona and Saskatchewan need no special
 * case: their rule is already in the runtime's copy of the IANA database, and
 * a place that changes its mind is a runtime update rather than a code change.
 *
 * This is also what `isSelectableTimeZone` protects. `MST` is a *fixed*
 * UTC-7 and would give a community in Denver Arizona's behaviour all year,
 * which is indistinguishable from correct for four months and silently an
 * hour out for the other eight.
 */
describe('daylight saving is measured, never assumed', () => {
  const JANUARY = '2027-01-15';
  const JULY = '2027-07-15';

  /** The zone's offset from UTC at a given wall-clock, in hours. */
  const offsetHours = (date: string, zone: string): number => {
    const instant = wallClockToInstant(date, '12:00', zone);
    return (Date.parse(`${date}T12:00:00Z`) - instant.getTime()) / 3_600_000;
  };

  it.each([
    // Switches: an hour closer to UTC in summer, and renames itself.
    ['America/New_York', -5, -4, 'EST', 'EDT'],
    ['America/Denver', -7, -6, 'MST', 'MDT'],
    ['America/Chicago', -6, -5, 'CST', 'CDT'],
  ])('%s moves between winter and summer', (zone, winter, summer, winterName, summerName) => {
    expect(offsetHours(JANUARY, zone)).toBe(winter);
    expect(offsetHours(JULY, zone)).toBe(summer);
    expect(zoneAbbreviation(new Date(`${JANUARY}T18:00:00Z`), zone)).toBe(winterName);
    expect(zoneAbbreviation(new Date(`${JULY}T18:00:00Z`), zone)).toBe(summerName);
  });

  it.each([
    // Arizona, which has sat out daylight saving since 1968.
    ['America/Phoenix', -7, 'MST'],
    // Saskatchewan, which is on Central time and never moves off it.
    ['America/Regina', -6, 'CST'],
    // Yukon, which stopped switching in 2020 and sits on -7 permanently.
    // Labelled `GMT-7` rather than `MST`: the runtime has no short name for
    // it, which is the documented fallback and is what most of the world
    // gets. A community there sees `GMT-7` beside its times, which is
    // unlovely but true -- and a label that said `MST` would be claiming a
    // US zone it is not in.
    ['America/Whitehorse', -7, 'GMT-7'],
    ['UTC', 0, 'UTC'],
  ])('%s stays put all year', (zone, offset, name) => {
    expect(offsetHours(JANUARY, zone)).toBe(offset);
    expect(offsetHours(JULY, zone)).toBe(offset);
    expect(zoneAbbreviation(new Date(`${JANUARY}T18:00:00Z`), zone)).toBe(name);
    expect(zoneAbbreviation(new Date(`${JULY}T18:00:00Z`), zone)).toBe(name);
  });

  // The whole point of a community zone: 6:30 PM is 6:30 PM in both months,
  // and the instant behind it differs by an hour where the zone switches and
  // not at all where it does not.
  it('keeps a dinner at 6:30 PM year round, and says which 6:30 it is', () => {
    const switching = ['2027-01-15', '2027-07-15'].map((date) =>
      wallClockToInstant(date, '18:30', 'America/Denver'),
    );
    const fixed = ['2027-01-15', '2027-07-15'].map((date) =>
      wallClockToInstant(date, '18:30', 'America/Phoenix'),
    );

    for (const [winter, summer] of [switching, fixed].map((pair) => pair)) {
      expect(instantToWallClock(winter, 'UTC').time).toBeTruthy();
      expect(instantToWallClock(summer, 'UTC').time).toBeTruthy();
    }

    // Denver's winter 6:30 PM is 01:30 UTC; its summer 6:30 PM is 00:30 UTC.
    expect(instantToWallClock(switching[0], 'UTC').time).toBe('01:30:00');
    expect(instantToWallClock(switching[1], 'UTC').time).toBe('00:30:00');
    // Phoenix's is 01:30 UTC in both: same wall-clock, same instant.
    expect(instantToWallClock(fixed[0], 'UTC').time).toBe('01:30:00');
    expect(instantToWallClock(fixed[1], 'UTC').time).toBe('01:30:00');
  });
});
