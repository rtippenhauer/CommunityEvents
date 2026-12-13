import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

/**
 * What changing a zone would do to the events already scheduled (v2-98).
 *
 * Fetched before the save, not after, because the choice it drives cannot be
 * undone by a second save: once `keep_instant` has left the stored moments
 * alone, nothing records what the wall-clocks used to be.
 */
export interface TimeZoneChangeImpact {
  from: string;
  to: string;
  affected: number;
  sample: {
    title: string;
    current: string;
    keepClock: string;
    keepInstant: string;
  } | null;
}

/**
 * What to do with events that already exist when the zone moves.
 *
 * `keep_clock` keeps the times as typed and rewrites the stored moments;
 * `keep_instant` keeps the moments and lets the shown times change.
 */
export type ExistingEventsMode = 'keep_clock' | 'keep_instant';

export interface CommunityTimeZone {
  /** The stored IANA name, e.g. `America/New_York`. */
  timezone: string;
  /** Its abbreviation right now, e.g. `EST`. Empty if the zone is unusable. */
  label: string;
  /** Whether this is still the platform default rather than a chosen value. */
  isDefault: boolean;
}

/**
 * The community's timezone (v2-98).
 *
 * Its own service rather than a key on the site-settings screen's bulk save,
 * because it is a column on `tenants` and not an `app_config` row — those are
 * served to unauthenticated visitors and are a different store with a
 * different lifetime. Folding it into the bulk endpoint would have made one
 * save path write two tables.
 */
@Injectable({ providedIn: 'root' })
export class CommunityTimeService {
  private readonly http = inject(HttpClient);

  get(): Observable<CommunityTimeZone> {
    return this.http.get<CommunityTimeZone>('/api/v1/admin/community/timezone');
  }

  /** What moving the community to `timezone` would touch, before saving. */
  impact(timezone: string): Observable<TimeZoneChangeImpact> {
    return this.http.get<TimeZoneChangeImpact>('/api/v1/admin/community/timezone/impact', {
      params: { timezone },
    });
  }

  /**
   * `existingEvents` is required by the server whenever the change would touch
   * an event, and omitted only when the preview said nothing is affected.
   */
  set(timezone: string, existingEvents?: ExistingEventsMode): Observable<CommunityTimeZone> {
    return this.http.patch<CommunityTimeZone>('/api/v1/admin/community/timezone', {
      timezone,
      ...(existingEvents ? { existingEvents } : {}),
    });
  }

  /**
   * How a zone reads to a person: `America/New_York (EST)`.
   *
   * The abbreviation is measured now rather than stored, for the same reason
   * the server measures it at the event's own instant — a zone's short name
   * changes with daylight saving and a fixed label would be wrong half the
   * year.
   */
  describeZone(zone: string): string {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        timeZoneName: 'short',
      }).formatToParts(new Date());
      const abbr = parts.find((part) => part.type === 'timeZoneName')?.value;
      return abbr ? `${zone} (${abbr})` : zone;
    } catch {
      return zone;
    }
  }

  /**
   * Every zone this browser knows, for the picker.
   *
   * `Intl.supportedValuesOf` is the browser's own copy of the IANA database,
   * so the list cannot drift out of step with it the way a hardcoded array
   * would. The server validates against *its* copy regardless — the two are
   * different machines and need not agree, and the one that stores the value
   * is the one that decides.
   */
  availableZones(): string[] {
    const intl = Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] };
    try {
      const zones = intl.supportedValuesOf?.('timeZone');
      // UTC is absent from that list — it is a link to `Etc/UTC` rather than a
      // canonical zone — and the server accepts it, so the picker offers it.
      if (zones?.length) return ['UTC', ...zones];
    } catch {
      // Fall through to the short list below.
    }
    return [
      'America/New_York',
      'America/Chicago',
      'America/Denver',
      'America/Phoenix',
      'America/Los_Angeles',
      'America/Anchorage',
      'Pacific/Honolulu',
      'Europe/London',
      'UTC',
    ];
  }
}
