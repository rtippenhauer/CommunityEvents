import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import type {
  ExistingEventsMode,
  TimeZoneChangeImpact,
} from './community-time.service';

export interface AdminCity {
  id: number;
  name: string;
  isActive: boolean;
  /**
   * The community's default city, or null/absent on every other row.
   *
   * Never `false` — it is a marker backed by a unique index, not a boolean.
   * Compare with `=== true`.
   */
  isDefault?: boolean | null;
  /**
   * This city's own timezone, or null when it inherits the community's
   * (v2-98). An IANA name such as `America/Denver`.
   */
  timezone?: string | null;
  createdAt: string;
}

/** The admin list, which carries the feature's own state beside the rows. */
export interface AdminCitiesResponse {
  cities: AdminCity[];
  enabled: boolean;
  /**
   * The community's own zone, which every city without an override is shown
   * in. Sent with the list so a row can say what it inherits rather than
   * leaving a blank where a zone belongs (Rob, 2026-12-13).
   */
  communityTimezone: string;
}

export interface CreateCityPayload {
  name: string;
  isActive?: boolean;
}

export interface UpdateCityPayload {
  name?: string;
  /**
   * What to do with events already scheduled in this city when the zone moves.
   * Required by the server whenever the change would touch one.
   */
  existingEvents?: ExistingEventsMode;
  /**
   * Omit to leave the override alone, `null` to clear it back to inheriting
   * the community's zone, a string to set it. Three states, so the field is
   * deliberately nullable rather than optional-only.
   */
  timezone?: string | null;
}

/** What retiring a city would move, per table, before anybody commits to it. */
export interface CityRetirementImpact {
  cityId: number;
  cityName: string;
  requiresDestination: boolean;
  rows: Array<{ model: string; label: string; count: number; action: 'move' | 'clear' | 'remove' }>;
}

@Injectable({ providedIn: 'root' })
export class CitiesAdminService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/v1/admin/cities';

  getAll(): Observable<AdminCitiesResponse> {
    return this.http.get<AdminCitiesResponse>(this.base);
  }

  create(payload: CreateCityPayload): Observable<AdminCity> {
    return this.http.post<AdminCity>(this.base, payload);
  }

  update(id: number, payload: UpdateCityPayload): Observable<AdminCity> {
    return this.http.patch<AdminCity>(`${this.base}/${id}`, payload);
  }

  /** Names the city the backfill files under, and new members land in. */
  setDefault(id: number): Observable<AdminCity> {
    return this.http.post<AdminCity>(`${this.base}/${id}/default`, {});
  }

  reactivate(id: number): Observable<AdminCity> {
    return this.http.post<AdminCity>(`${this.base}/${id}/reactivate`, {});
  }

  /**
   * What changing this city's zone would do to the events already scheduled in
   * it. `null` means clearing the override back to the community's zone.
   */
  timezoneImpact(id: number, timezone: string | null): Observable<TimeZoneChangeImpact> {
    return this.http.get<TimeZoneChangeImpact>(`${this.base}/${id}/timezone-impact`, {
      params: timezone ? { timezone } : {},
    });
  }

  retirementImpact(id: number): Observable<CityRetirementImpact> {
    return this.http.get<CityRetirementImpact>(`${this.base}/${id}/retirement-impact`);
  }

  retire(id: number, moveToCityId?: number): Observable<CityRetirementImpact> {
    return this.http.post<CityRetirementImpact>(`${this.base}/${id}/retire`, { moveToCityId });
  }

  /**
   * Its own route rather than a switch on Admin → Site Settings, because it
   * rewrites data as well as the flag: turning it on backfills every event,
   * venue and member that has no city, filing them under the default city.
   * The settings endpoint refuses this key outright.
   *
   * Turning it **off** writes only the flag. It used to clear every
   * assignment and retire every city, which made turning it back on a
   * data-loss event rather than a reversal (Rob, on stage, 2026-10-31).
   */
  setFeature(enabled: boolean): Observable<{ enabled: boolean }> {
    return this.http.put<{ enabled: boolean }>(`${this.base}/feature`, { enabled });
  }
}
