import { Component, input, ChangeDetectionStrategy } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { Event } from '../../../core/services/events.service';
import { formatEventTime, initials as sharedInitials } from '../../utils/format-event';

@Component({
  selector: 'app-event-card',
  standalone: true,
  imports: [DatePipe, RouterLink, MatIconModule],
  template: `
    <a
      class="event-card"
      [class.cancelled]="event().status === 'cancelled'"
      [class.draft]="event().status === 'draft'"
      [routerLink]="['/events', event().id]"
    >
      <!-- Photo header — keep exactly as-is -->
      <div class="card-photo" [class.compact]="compact()">
        @if (event().location?.photos?.length) {
          <img
            [src]="event().location!.photos[0].filePath"
            [alt]="event().locationName"
            loading="lazy"
          />
        } @else {
          <div class="card-photo-placeholder"></div>
        }
        @if (event().status === 'cancelled') {
          <div class="cancelled-overlay">CANCELLED</div>
        } @else if (event().status === 'draft') {
          <div class="draft-overlay">DRAFT</div>
        } @else if (isPrivateHidden) {
          <div class="private-overlay">
            <mat-icon class="private-overlay-icon">lock</mat-icon>
            <span>Private until RSVP</span>
          </div>
        }
        <div class="card-photo-fade"></div>
      </div>

      <!-- Card body -->
      <div class="card-body">
        <div class="card-date">
          {{ event().eventDate | date: 'EEE, MMM d' }} &middot; {{ formatTime(event().eventTime) }}
          <span class="tz-label">{{ event().timeZoneLabel }}</span>
        </div>
        @if (!compact() && event().city) {
          <div class="card-city">{{ event().city!.name }}</div>
        }
        <div class="card-location" [class.muted]="event().status === 'cancelled'">
          {{ event().locationName }}
        </div>
      </div>

      <!-- Footer -->
      <div class="card-footer">
        @if (event().status === 'cancelled') {
          <span class="cancelled-badge">
            <mat-icon class="cancelled-badge-icon">cancel</mat-icon>
            Event cancelled
          </span>
        } @else {
          <div class="footer-left">
            @if (snippet.length > 0) {
              <div class="avatar-cluster">
                @for (a of snippet; track $index) {
                  <div class="avatar-chip" [style.z-index]="snippet.length - $index">
                    {{ initials(a.fullName) }}
                  </div>
                }
              </div>
            }
            @if (totalAttending > 0) {
              <span class="going-count">{{ totalAttending }} going</span>
            }
          </div>
          <div class="footer-right">
            @if (event().myRsvpStatus === 'going') {
              <span class="rsvp-pill rsvp-pill--done">
                <mat-icon class="rsvp-pill-icon">check_circle</mat-icon>
                Going
              </span>
            } @else if (event().myRsvpStatus === 'maybe') {
              <span class="rsvp-pill rsvp-pill--done">
                <mat-icon class="rsvp-pill-icon">check_circle</mat-icon>
                Maybe
              </span>
            } @else if (!isPast) {
              <span class="rsvp-pill rsvp-pill--cta">RSVP</span>
            }
          </div>
        }
      </div>
    </a>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [
    `
      .event-card {
        display: flex;
        flex-direction: column;
        background: #fff;
        border: 1px solid var(--ce-rule);
        border-radius: 10px;
        overflow: hidden;
        cursor: pointer;
        text-decoration: none;
        color: inherit;
        transition:
          box-shadow 0.2s,
          transform 0.15s;
        &:hover {
          box-shadow: 0 6px 20px rgba(61, 28, 5, 0.12);
          transform: translateY(-2px);
        }
      }
      .cancelled {
        opacity: 0.85;
      }
      .draft {
        opacity: 0.85;
      }

      // ── Photo header ──────────────────────────────────────────────────────────

      .card-photo {
        position: relative;
        height: 160px;
        overflow: hidden;
        background: linear-gradient(135deg, var(--ce-chrome) 0%, var(--ce-chrome-soft) 100%);
        &.compact {
          height: 110px;
        }
        img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }
      }

      .card-photo-placeholder {
        width: 100%;
        height: 100%;
      }

      .card-photo-fade {
        position: absolute;
        bottom: 0;
        left: 0;
        right: 0;
        height: 50%;
        background: linear-gradient(to bottom, transparent, rgba(44, 21, 3, 0.35));
        pointer-events: none;
      }

      .cancelled-overlay,
      .draft-overlay {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 1.4rem;
        font-weight: 900;
        letter-spacing: 0.12em;
        color: #fff;
        text-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
      }
      .cancelled-overlay {
        background: var(--ce-error-overlay);
      }
      .draft-overlay {
        background: rgba(160, 110, 0, 0.68);
      }
      .private-overlay {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        background: rgba(44, 21, 3, 0.6);
        color: #fff;
        font-size: 0.8rem;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        text-shadow: 0 2px 8px rgba(0, 0, 0, 0.4);
      }
      .private-overlay-icon {
        font-size: 26px;
        width: 26px;
        height: 26px;
      }

      // ── Card body ─────────────────────────────────────────────────────────────

      .card-body {
        padding: 12px 14px 10px;
      }

      .card-date {
        /* The zone every card carries, because a community can span two of
           them: a Cincinnati dinner and a Kansas one in the same list are
           Eastern and Central, so an unlabelled time is ambiguous ON THE SAME
           PAGE, not merely to a traveller. Quieter than the time it
           qualifies. */
        .tz-label {
          font-size: 0.85em;
          font-weight: 600;
          opacity: 0.7;
        }
        font-size: 0.72rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--ce-primary);
        margin-bottom: 2px;
      }

      .card-city {
        font-size: 0.72rem;
        // Was a bare #999, which is 2.85:1 on a light card -- below AA, and a
        // colour belonging to no community. The token is contrast-checked
        // against --ce-surface in palette.ts.
        color: var(--ce-text-muted);
        margin-bottom: 3px;
      }

      .card-location {
        font-size: 0.95rem;
        font-weight: 600;
        color: var(--ce-chrome-deep);
        margin-bottom: 0;
        &.muted {
          color: #b00000;
        }
      }

      // ── Footer ────────────────────────────────────────────────────────────────

      .card-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 14px 10px;
        border-top: 1px solid rgba(44, 21, 3, 0.12);
        min-height: 40px;
      }

      .footer-left {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }

      .footer-right {
        flex-shrink: 0;
      }

      // Avatar cluster
      .avatar-cluster {
        display: flex;
        align-items: center;
      }

      .avatar-chip {
        width: 24px;
        height: 24px;
        border-radius: 50%;
        background: #f5deb3;
        color: var(--ce-text);
        font-size: 0.6rem;
        font-weight: 700;
        display: flex;
        align-items: center;
        justify-content: center;
        border: 2px solid #fff;
        margin-left: -6px;
        position: relative;
        flex-shrink: 0;
        &:first-child {
          margin-left: 0;
        }
      }

      .going-count {
        font-size: 0.78rem;
        color: #888;
        white-space: nowrap;
      }

      // RSVP pill
      .rsvp-pill {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 4px 12px;
        border-radius: 20px;
        font-size: 0.75rem;
        font-weight: 600;
        white-space: nowrap;
        line-height: 1;
      }

      .rsvp-pill--cta {
        background: #c8860a;
        color: #fff;
        border: none;
      }

      .rsvp-pill--done {
        background: transparent;
        color: #2e7d32;
        border: 1.5px solid #2e7d32;
      }

      .rsvp-pill-icon {
        font-size: 14px;
        width: 14px;
        height: 14px;
      }

      // Cancelled footer badge
      .cancelled-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        color: #b00000;
        font-size: 0.78rem;
        font-weight: 600;
      }

      .cancelled-badge-icon {
        font-size: 15px;
        width: 15px;
        height: 15px;
      }
    `,
  ],
})
export class EventCardComponent {
  readonly event = input.required<Event>();
  readonly compact = input(false);

  get snippet() {
    return this.event().attendeeSnippet ?? [];
  }
  get totalAttending() {
    const event = this.event();
    return event.totalAttending ?? event.goingCount ?? 0;
  }
  // A private venue whose address is withheld from this viewer — the backend
  // also strips its photos, so cover the placeholder to make the state clear
  // rather than showing a bare gradient.
  get isPrivateHidden(): boolean {
    const loc = this.event().location;
    return !!loc?.isPrivate && !loc.address;
  }
  get isPast(): boolean {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (this.event().eventDate < todayStr) return true;
    if (this.event().eventDate > todayStr) return false;
    const [h, min] = this.event().eventTime.split(':').map(Number);
    return now.getHours() * 60 + now.getMinutes() >= h * 60 + min - 150;
  }

  initials(name: string): string {
    return sharedInitials(name);
  }

  formatTime(time: string): string {
    return formatEventTime(time);
  }
}
