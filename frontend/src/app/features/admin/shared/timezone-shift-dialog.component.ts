import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatRadioModule } from '@angular/material/radio';
import { MatIconModule } from '@angular/material/icon';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import {
  CommunityTimeService,
  type ExistingEventsMode,
  type TimeZoneChangeImpact,
} from '../../../core/services/community-time.service';

export interface TimeZoneShiftDialogData {
  /** What is moving: the whole community, or one city. */
  scopeLabel: string;
  impact: TimeZoneChangeImpact;
}

/**
 * What should happen to events already on the calendar when a zone changes
 * (v2-98, Rob 2026-12-13).
 *
 * **Asked, never assumed.** `events.starts_at` is a stored instant, so leaving
 * it alone moves every future dinner's displayed time — which is right for a
 * community that has relocated and wrong for one correcting a setting it typed
 * in wrong. The server cannot tell those apart and neither can this dialog, so
 * it shows the count, shows one real event rendered both ways, and makes the
 * admin pick.
 *
 * **Only future events are offered.** A dinner that has already happened
 * happened at the moment it happened; the dialog says so rather than leaving
 * an admin to wonder whether their history just moved.
 */
@Component({
  selector: 'app-timezone-shift-dialog',
  standalone: true,
  imports: [MatDialogModule, MatButtonModule, MatRadioModule, MatIconModule, ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>Change {{ data.scopeLabel }} time zone?</h2>

    <mat-dialog-content>
      <p class="lead">
        {{ data.impact.affected }}
        scheduled {{ data.impact.affected === 1 ? 'event is' : 'events are' }} shown in
        <strong>{{ describe(data.impact.from) }}</strong
        >. Moving to <strong>{{ describe(data.impact.to) }}</strong> can mean two different things.
      </p>

      <mat-radio-group class="choices" [formControl]="mode">
        <div class="choice">
          <mat-radio-button value="keep_clock">
            <span class="choice-title">Keep the times as typed</span>
          </mat-radio-button>
          <p class="choice-body">
            A 6:30 PM dinner stays a 6:30 PM dinner. The stored moment moves, so anyone who already
            added it to their calendar sees it shift.
            <strong>Choose this if the zone was simply set wrong.</strong>
          </p>
          @if (data.impact.sample; as sample) {
            <p class="sample">
              {{ sample.title }}: <span class="was">{{ sample.current }}</span>
              &rarr; <span class="now">{{ sample.keepClock }}</span>
            </p>
          }
        </div>

        <div class="choice">
          <mat-radio-button value="keep_instant">
            <span class="choice-title">Keep the same moments</span>
          </mat-radio-button>
          <p class="choice-body">
            Nothing is rewritten; the times on screen change instead.
            <strong>Choose this if the community has actually moved</strong> and the dinners are
            still happening when they were always going to happen.
          </p>
          @if (data.impact.sample; as sample) {
            <p class="sample">
              {{ sample.title }}: <span class="was">{{ sample.current }}</span>
              &rarr; <span class="now">{{ sample.keepInstant }}</span>
            </p>
          }
        </div>
      </mat-radio-group>

      <p class="past-note">
        <mat-icon inline>history</mat-icon>
        &ngsp;Events that have already started are never changed, either way.
      </p>
    </mat-dialog-content>

    <mat-dialog-actions align="end">
      <button mat-button [mat-dialog-close]="null">Cancel</button>
      <button mat-flat-button color="primary" [mat-dialog-close]="mode.value">
        Change time zone
      </button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      .lead {
        margin: 0 0 1rem;
      }
      .choices {
        display: flex;
        flex-direction: column;
        gap: 1rem;
      }
      .choice {
        display: block;
        padding: 0.75rem;
        border: 1px solid var(--ce-border);
        border-radius: 8px;
        cursor: pointer;
      }
      .choice-title {
        font-weight: 600;
      }
      .choice-body {
        margin: 0.25rem 0 0 2.5rem;
        font-size: 0.875rem;
        line-height: 1.45;
      }
      .sample {
        margin: 0.5rem 0 0 2.5rem;
        font-size: 0.8125rem;
        opacity: 0.85;
      }
      .sample .was {
        text-decoration: line-through;
        opacity: 0.7;
      }
      .sample .now {
        font-weight: 600;
      }
      .past-note {
        margin: 1.25rem 0 0;
        font-size: 0.8125rem;
        opacity: 0.75;
      }
    `,
  ],
})
export class TimeZoneShiftDialogComponent {
  readonly data = inject<TimeZoneShiftDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef =
    inject<MatDialogRef<TimeZoneShiftDialogComponent, ExistingEventsMode | null>>(MatDialogRef);
  private readonly communityTime = inject(CommunityTimeService);

  /**
   * Defaults to keeping the clock, which is the commoner intent by a wide
   * margin: a zone is far more often corrected than genuinely relocated. It is
   * still a visible, changeable choice rather than something that happens
   * without being read.
   */
  readonly mode = new FormControl<ExistingEventsMode>('keep_clock', { nonNullable: true });

  describe(zone: string): string {
    return this.communityTime.describeZone(zone);
  }
}
