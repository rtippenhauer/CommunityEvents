import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { BrandConfigService } from './brand-config.service';

export type EventStatus = 'draft' | 'published' | 'cancelled';

export interface PostTextInvite {
  url: string;
  flavor: 'member' | 'non_validated';
  maxUses: number | null;
  expiresAt: string;
}

interface EventLocation {
  id: number;
  name: string;
  isPrivate: boolean;
  isResidence: boolean;
  // Null when private and the viewer hasn't RSVP'd "Going" (or isn't admin/mod).
  address: string | null;
  lat: number | null;
  lng: number | null;
  websiteUrl: string | null;
  photos: Array<{ id: number; filePath: string }>;
}

export interface GuestLink {
  id: number;
  token: string;
  recipientName: string | null;
  usedAt: string | null;
  cancelledAt: string | null;
  expiresAt: string;
  createdAt: string;
}

export type RsvpStatus = 'going' | 'maybe' | 'not_going';

export interface Rsvp {
  id: number;
  eventId: number;
  userId: number;
  user: { id: number; fullName: string; profilePhotoPath: string | null };
  status: RsvpStatus;
  additionalGuests: number;
  guestNames: string[] | null;
  bringingItem: string | null;
  guestLinks: GuestLink[] | undefined;
  /**
   * Who created this RSVP (v2-29). `facebook_sync` is the only one the sync
   * will ever remove -- an RSVP a member or an admin made is never touched.
   */
  source?: 'member' | 'admin' | 'facebook_sync';
  /**
   * The member's Facebook +1s, kept **beside** `guestNames` and never merged
   * into it. These follow the Facebook comments on every sync and may go down;
   * `guestNames` is the member's own entry and the sync never touches it. Shown
   * on their own line for that reason.
   */
  facebookGuestNames?: string[] | null;
  facebookGuestCount?: number;
  createdAt: string;
}

/**
 * Somebody Going on Facebook whose account nobody has linked to a member yet
 * (v2-29).
 *
 * Counted in the headcount with their +1s, and shown on the event page beside
 * the members -- the count includes them, so omitting the names would make the
 * number disagree with the list under it.
 */
export interface FacebookAttendee {
  facebookAccountId: number;
  name: string;
  plusOnes: number;
  plusOneNames: string[];
  attended: boolean | null;
}

interface PublicRsvp {
  id: number;
  recipientName: string | null;
  cancelledAt: string | null;
}

export interface Event {
  id: number;
  cityId: number | null;
  /**
   * Null when the community does not use cities, or when the event predates
   * the city being filed (v2-24). `subdomain` went with the column.
   *
   * Typed nullable deliberately: the event card rendered `city.name`
   * unguarded and threw on every card the moment city filtering was turned
   * off. The null is what makes that a compile error next time.
   */
  city: { id: number; name: string } | null;
  locationId: number | null;
  location: EventLocation | null;
  locationName: string;
  // Null when the location is private and the viewer hasn't earned visibility.
  locationAddress: string | null;
  locationLat: number | null;
  locationLng: number | null;
  title: string;
  description: string | null;
  additionalInfo: string | null;
  /**
   * The event's date and time in the COMMUNITY's timezone, not the browser's
   * (v2-98). These are what the admin typed and what every member sees,
   * wherever they are: the dinner is in a restaurant, so the restaurant's
   * clock is the truth.
   */
  eventDate: string;
  eventTime: string;
  /**
   * The community's IANA zone, and the abbreviation to show beside a time
   * (v2-98).
   *
   * `timeZoneLabel` is measured at the EVENT's instant, not at now, so a
   * January dinner reads EST and a July one EDT. Showing it is what makes the
   * community's zone defensible to a member reading from somewhere else: an
   * unlabelled 6:30 PM is a different claim to every viewer.
   */
  timeZone: string;
  timeZoneLabel: string;
  /**
   * The same moment as a real UTC instant.
   *
   * Added in `v2-98` alongside the pair above, which it is derived from
   * server-side. Prefer it for anything that has to leave the app -- a
   * calendar link, an external share -- because a wall-clock with no zone is
   * resolved by whoever receives it.
   */
  startsAt: string;
  status: EventStatus;
  publishedAt: string | null;
  cancelledAt: string | null;
  cancelledReason: string | null;
  facebookShareText: string | null;
  isSecret: boolean;
  reservationAssigneeId: number | null;
  reservationAssignee: { id: number; fullName: string } | null;
  reservationContactName: string | null;
  reservationContactEmail: string | null;
  reservationConfirmed: boolean;
  reservationConfirmedBy: string | null;
  reservationConfirmedAt: string | null;
  reservationConfirmedNote: string | null;
  createdById: number;
  createdByUser: { id: number; fullName: string; profilePhotoPath: string | null };
  rsvps: Rsvp[];
  publicRsvps: PublicRsvp[];
  /** Present on the detail response only (v2-29), not on the list. */
  facebookAttendees?: FacebookAttendee[];
  /**
   * The merged headcount: members and their guests and Facebook +1s, plus
   * public guest signups, plus Facebook-only people and their +1s. Detail only.
   */
  totalGoing?: number;
  goingCount: number;
  totalAttending?: number;
  attendeeSnippet?: Array<{ fullName: string; profilePhotoPath: string | null }>;
  myRsvpStatus?: 'going' | 'maybe' | null;
  createdAt: string;
  updatedAt: string;
  /** Only present on the response right after a PATCH that flips isSecret. */
  secretDinnerResync?: { enabled: true; awarded: number } | { enabled: false; removed: number };
}

export interface ReservationConfirmInfo {
  eventTitle: string;
  locationName: string;
  eventDate: string;
  eventTime: string;
  inviteToken?: string;
}

export interface GuestLinkInfo {
  eventTitle: string;
  eventDate: string;
  eventTime: string;
  eventStatus: string;
  locationName: string;
  locationAddress: string | null;
  locationLat: number | null;
  locationLng: number | null;
  locationPhotoUrl: string | null;
  invitedByName: string;
  recipientName: string | null;
  usedAt: string | null;
  cancelledAt: string | null;
  expiresAt: string;
}

export interface CreateEventPayload {
  /** Null where the community has city filtering off (`v2-24`). */
  cityId: number | null;
  locationId: number;
  title: string;
  description?: string | null;
  additionalInfo?: string | null;
  facebookShareText?: string | null;
  eventDate: string;
  eventTime: string;
  status?: EventStatus;
  isSecret?: boolean;
}

export interface UpdateEventPayload {
  /** Null where the community has city filtering off (`v2-24`). */
  cityId?: number | null;
  locationId?: number;
  title?: string;
  description?: string | null;
  additionalInfo?: string | null;
  facebookShareText?: string | null;
  eventDate?: string;
  eventTime?: string;
  status?: EventStatus;
  cancelledReason?: string | null;
  isSecret?: boolean;
}

@Injectable({ providedIn: 'root' })
export class EventsService {
  private readonly http = inject(HttpClient);
  private readonly brandConfig = inject(BrandConfigService);
  private readonly base = '/api/v1/events';

  private readonly noCache = { headers: { 'Cache-Control': 'no-cache' } };

  getAll(filters: { cityId?: number | 'all'; upcoming?: boolean; fromDate?: string; status?: EventStatus } = {}): Observable<Event[]> {
    const params: Record<string, string> = {};
    if (filters.cityId) params['cityId'] = String(filters.cityId);
    if (filters.fromDate) params['fromDate'] = filters.fromDate;
    else if (filters.upcoming !== undefined) params['upcoming'] = String(filters.upcoming);
    if (filters.status) params['status'] = filters.status;
    return this.http.get<Event[]>(this.base, { params, ...this.noCache });
  }

  getOne(id: number): Observable<Event> {
    return this.http.get<Event>(`${this.base}/${id}`, this.noCache);
  }

  create(payload: CreateEventPayload): Observable<Event> {
    return this.http.post<Event>(this.base, payload);
  }

  update(id: number, payload: UpdateEventPayload): Observable<Event> {
    return this.http.patch<Event>(`${this.base}/${id}`, payload);
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/${id}`);
  }

  rsvp(
    eventId: number,
    status: RsvpStatus,
    additionalGuests: number,
    guestNames?: string[],
    bringingItem?: string,
  ): Observable<Rsvp> {
    return this.http.post<Rsvp>(`${this.base}/${eventId}/rsvp`, {
      status,
      additionalGuests,
      guestNames,
      bringingItem,
    });
  }

  unrsvp(eventId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/${eventId}/rsvp`);
  }

  generateGuestLink(eventId: number, recipientName?: string, recipientEmail?: string): Observable<GuestLink> {
    return this.http.post<GuestLink>(`${this.base}/${eventId}/rsvp/link`, { recipientName, recipientEmail });
  }

  getGuestLinkInfo(token: string): Observable<GuestLinkInfo> {
    return this.http.get<GuestLinkInfo>(`${this.base}/guest-link/${token}`);
  }

  confirmGuestRsvp(token: string, guestName?: string): Observable<{ message: string }> {
    return this.http.post<{ message: string }>(`${this.base}/guest-link/${token}`, { guestName });
  }

  cancelGuestRsvp(token: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/guest-link/${token}`);
  }

  removeGuestLink(eventId: number, linkId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/${eventId}/rsvp/link/${linkId}`);
  }

  publicRsvp(eventId: number, name: string, email: string): Observable<{ success: boolean }> {
    return this.http.post<{ success: boolean }>(`${this.base}/${eventId}/public-rsvp`, { name, email });
  }

  mapsUrl(lat: number | null, lng: number | null, address: string | null): string | null {
    if (lat && lng) return `https://www.google.com/maps?q=${lat},${lng}`;
    if (!address) return null;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
  }

  /** Assumed event length — no end time is stored. Mirrors the API's. */
  private static readonly EVENT_DURATION_MS = 2 * 60 * 60 * 1000;

  googleCalendarUrl(event: Event): string {
    // UTC with the trailing `Z`, from the instant (v2-98/v2-62).
    //
    // This built a FLOATING `20260714T183000` out of the wall-clock strings,
    // with no zone marker at all -- Google resolves that in the local time of
    // whoever clicks it, so a member travelling was invited to 6:30 PM wherever
    // they were standing rather than 6:30 at the restaurant. It also wrote the
    // end hour as `pad(h + 2)`, which renders "24" or "25" for a late event
    // instead of rolling into the next day. The server-side copy of this link
    // had both defects and was fixed the same way.
    const toUtcStamp = (iso: string): string => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const start = new Date(event.startsAt);
    const startDt = toUtcStamp(start.toISOString());
    const endDt = toUtcStamp(
      new Date(start.getTime() + EventsService.EVENT_DURATION_MS).toISOString(),
    );
    const details: string[] = [`🍽️ ${event.locationName}`];
    if (event.description) details.push(event.description);
    if (event.additionalInfo) details.push(event.additionalInfo);
    details.push(`View event: ${window.location.origin}/events/${event.id}`);
    const params = new URLSearchParams({
      action: 'TEMPLATE',
      text: event.title,
      dates: `${startDt}/${endDt}`,
      location: event.locationAddress ?? event.locationName,
      details: details.join('\n\n'),
    });
    return `https://calendar.google.com/calendar/render?${params.toString()}`;
  }

  generatePostText(event: Event, invite?: PostTextInvite): string {
    const [y, m, d] = event.eventDate.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    const dateStr = date.toLocaleDateString('en-US', {
      weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
    });
    const [h, min] = event.eventTime.split(':').map(Number);
    const ampm = h >= 12 ? 'PM' : 'AM';
    const timeStr = `${h % 12 || 12}:${String(min).padStart(2, '0')} ${ampm}`;

    const brandName = this.brandConfig.brand().name;
    const inviteBlock = invite ? this.formatInviteBlock(invite) : null;
    const noInviteLine = `\n${brandName} is invite-only. Interested in joining? Ask a member to invite you!`;

    let text: string;
    if (event.facebookShareText) {
      text = event.facebookShareText;
    } else {
      const lines = [
        `${brandName} ${this.brandConfig.dinnerSingular()} Night!\n`,
        `🍽️ ${event.locationName}`,
        `📅 ${dateStr} at ${timeStr}`,
        `📍 ${event.locationAddress ?? 'Address available after RSVP'}`,
      ];
      if (event.description) lines.push(`\n${event.description}`);
      lines.push(`\nRSVP: ${window.location.origin}/events/${event.id}`);
      lines.push(inviteBlock ? `\n${inviteBlock}` : noInviteLine);
      text = lines.join('\n');
    }

    if (invite && event.facebookShareText) {
      text += `\n\n${inviteBlock}`;
    }

    return text;
  }

  private formatInviteBlock(invite: PostTextInvite): string {
    const roleLine = invite.flavor === 'non_validated'
      ? `Not a ${this.brandConfig.brand().name} member yet? RSVP as a guest using this link:`
      : 'New here? Join using this invite link:';

    const limits: string[] = [];
    if (invite.maxUses != null) limits.push(`limited to ${invite.maxUses} uses`);
    const expiry = new Date(invite.expiresAt);
    const expiryStr = `${expiry.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} at ${expiry.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
    limits.push(`expires ${expiryStr}`);
    const limitNote = ` (${limits.join(', ')})`;

    return `${roleLine}${limitNote}\n${invite.url}`;
  }

  setReservation(eventId: number, payload: {
    assigneeId?: number | null;
    contactName?: string | null;
    contactEmail?: string | null;
    confirmed?: boolean;
    confirmedNote?: string | null;
  }): Observable<Event> {
    return this.http.patch<Event>(`${this.base}/${eventId}/reservation`, payload);
  }

  // The assigned member marking their own reservation made. Not admin-only:
  // the API refuses anyone but the assignee.
  confirmOwnReservation(eventId: number): Observable<Event> {
    return this.http.post<Event>(`${this.base}/${eventId}/reservation/confirm`, {});
  }

  getReservationInfo(token: string): Observable<ReservationConfirmInfo> {
    return this.http.get<ReservationConfirmInfo>(`${this.base}/reservation-confirm/${token}`);
  }

  confirmReservation(token: string): Observable<ReservationConfirmInfo> {
    return this.http.post<ReservationConfirmInfo>(`${this.base}/reservation-confirm/${token}`, {});
  }
}
