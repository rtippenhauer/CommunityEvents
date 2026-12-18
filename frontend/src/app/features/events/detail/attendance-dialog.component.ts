import {
  Component,
  effect,
  ElementRef,
  inject,
  signal,
  viewChild,
  ChangeDetectionStrategy,
} from '@angular/core';
import { debounceTime, distinctUntilChanged, Subject, switchMap } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  AttendanceEntry,
  EventCommentsService,
  MemberSearchResult,
} from '../../../core/services/event-comments.service';
import { FacebookAccountsService } from '../../../core/services/facebook-accounts.service';

export interface AttendanceDialogData {
  eventId: number;
}

@Component({
  selector: 'app-attendance-dialog',
  standalone: true,
  imports: [
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
  ],
  template: `
    <h2 mat-dialog-title><mat-icon>how_to_reg</mat-icon> Attendance</h2>
    <mat-dialog-content>
      @if (attendanceLoading()) {
        <div class="att-loading"><mat-spinner diameter="24" /></div>
      } @else {
        <!-- An empty list is the case that most needs Add Walk-in, not the
             one that hides it (v2-97). Nobody RSVPed and five people turned
             up is an ordinary evening; before this the dialog answered it
             with a sentence and a Close button. The emptiness is a note
             inside the panel now, so the search and the action survive it. -->
        @if (attendanceList().length === 0) {
          <p class="no-attendance">No Going RSVPs for this event — add a walk-in below.</p>
        } @else {
          <div class="attendance-list">
            @for (entry of attendanceList(); track rowKey(entry)) {
              <div
                class="attendance-row"
                [class.att-guest-row]="entry.type === 'guest'"
                [class.att-facebook-row]="entry.type === 'facebook'"
              >
                <span class="att-name">
                  {{ entry.memberName }}
                  @if (entry.isWalkin) {
                    <span class="walkin-badge">Walk-in</span>
                  }
                  @if (entry.type === 'guest') {
                    <span class="guest-badge">Guest</span>
                    @if (!entry.linkUsed) {
                      <span class="guest-pending-badge">Link not used</span>
                    }
                  }
                  <!-- v2-29. The source badge answers "why is this person
                     here", which is a real question once a mirror can add
                     somebody: a member marked Going by the sync never
                     pressed anything on the website. 'member' is the
                     ordinary case and is deliberately unbadged. -->
                  @if (entry.type === 'facebook') {
                    <span class="fb-badge">Facebook</span>
                    @if (entry.plusOnes) {
                      <span class="att-plus-ones">+{{ entry.plusOnes }}</span>
                    }
                  }
                  @if (entry.type === 'member' && entry.source === 'facebook_sync') {
                    <span class="fb-badge" matTooltip="Marked Going by the Facebook sync">
                      via Facebook
                    </span>
                  }
                  @if (entry.type === 'member' && entry.source === 'admin') {
                    <span class="guest-badge" matTooltip="An organizer added them">
                      Added by organizer
                    </span>
                  }
                </span>
                @if (entry.type === 'member') {
                  <label class="att-out-of-town">
                    <input
                      type="checkbox"
                      [checked]="entry.fromOtherCity"
                      (change)="setFromOtherCity(entry.userId!, $any($event.target).checked)"
                    />
                    Out of town
                  </label>
                  <div class="att-btns">
                    <button
                      mat-stroked-button
                      [class.att-yes]="entry.attended === true"
                      (click)="setAttended(entry.userId!, true)"
                    >
                      <mat-icon>check</mat-icon> Attended
                    </button>
                    <button
                      mat-stroked-button
                      [class.att-no]="entry.attended === false"
                      (click)="setAttended(entry.userId!, false)"
                    >
                      <mat-icon>close</mat-icon> No-show
                    </button>
                  </div>
                } @else if (entry.type === 'facebook') {
                  <div class="att-btns">
                    <button
                      mat-stroked-button
                      [class.att-yes]="entry.attended === true"
                      (click)="setFacebookAttended(entry, true)"
                    >
                      <mat-icon>check</mat-icon> Attended
                    </button>
                    <button
                      mat-stroked-button
                      [class.att-no]="entry.attended === false"
                      (click)="setFacebookAttended(entry, false)"
                    >
                      <mat-icon>close</mat-icon> No-show
                    </button>
                  </div>
                } @else {
                  <div class="att-btns">
                    <button
                      mat-stroked-button
                      [class.att-yes]="entry.attended === true"
                      (click)="setGuestAttended(entry.guestLinkId!, true)"
                    >
                      <mat-icon>check</mat-icon> Attended
                    </button>
                    <button
                      mat-stroked-button
                      [class.att-no]="entry.attended === false"
                      (click)="setGuestAttended(entry.guestLinkId!, false)"
                    >
                      <mat-icon>close</mat-icon> No-show
                    </button>
                    @if (entry.recipientEmail) {
                      <button
                        mat-icon-button
                        matTooltip="Resend invite email"
                        (click)="resendGuestInvite(entry.guestLinkId!)"
                      >
                        <mat-icon>send</mat-icon>
                      </button>
                    }
                  </div>
                }
              </div>
            }
          </div>
        }

        @if (showWalkinForm()) {
          <div class="walkin-form" #walkinFormEl>
            <mat-form-field appearance="outline" class="walkin-search-field">
              <mat-label>Add walk-in — search</mat-label>
              <input
                matInput
                [value]="walkinSearch()"
                (input)="onWalkinSearchInput($any($event.target).value)"
                autocomplete="off"
              />
              <mat-icon matSuffix>search</mat-icon>
            </mat-form-field>
            @if (walkinResults().length > 0) {
              <div class="walkin-results" #walkinResultsEl>
                @for (m of walkinResults(); track m.id) {
                  <button
                    mat-button
                    class="walkin-result-row"
                    (click)="selectWalkin(m)"
                    [disabled]="addingWalkin()"
                  >
                    <mat-icon>person</mat-icon> {{ m.fullName }}
                  </button>
                }
              </div>
            }
          </div>
        }
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      @if (!attendanceLoading()) {
        <!-- One action, because there was only ever one reachable (v2-97).
             v2-29 put an "Add to Going" button beside this one, meant for
             recording that somebody is coming. But this dialog opens only
             after the event has started, so that button could never be
             pressed before the thing it described -- it only ever recorded,
             after the fact, that somebody had been expected. A walk-in is
             what an organiser is actually doing here: the person turned up,
             mark them attended and award the point in one press. The
             pre-event version of this belongs on the event page and does not
             exist yet; the POST /events/:id/going route stays for it. -->
        <button mat-stroked-button (click)="toggleWalkinForm()">
          <mat-icon>person_add</mat-icon> Add Walk-in
        </button>
      }
      <button mat-stroked-button mat-dialog-close>Close</button>
    </mat-dialog-actions>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [
    `
      /* Material right-aligns the actions in a row and wraps what will not
         fit, which on a phone dropped the last button onto a line of its
         own under the others and read as though it belonged to something
         below. Two full-width buttons in a column instead, Add Walk-in
         first because it is the one with work behind it. */
      @media (max-width: 599.98px) {
        .mat-mdc-dialog-actions {
          flex-direction: column;
          align-items: stretch;
          gap: 8px;
          button {
            width: 100%;
            margin: 0;
          }
        }
      }

      mat-dialog-content {
        min-width: 320px;
      }
      .att-loading {
        display: flex;
        justify-content: center;
        padding: 16px;
      }
      .no-attendance {
        color: #999;
        font-size: 0.9rem;
        margin: 0;
      }
      .attendance-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .attendance-row {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 10px;
        padding: 8px;
        border-bottom: 1px solid #f0ebe3;
      }
      .att-name {
        font-size: 0.95rem;
        font-weight: 500;
        color: var(--ce-chrome);
        flex: 1;
      }
      .att-out-of-town {
        display: flex;
        align-items: center;
        gap: 4px;
        font-size: 0.8rem;
        color: #555;
        white-space: nowrap;
      }
      .att-btns {
        display: flex;
        gap: 8px;
      }
      .att-yes {
        border-color: #2e7d32 !important;
        color: #2e7d32 !important;
        background: #e8f5e9 !important;
      }
      .att-no {
        border-color: #c62828 !important;
        color: #c62828 !important;
        background: #ffebee !important;
      }
      .walkin-badge,
      .guest-badge,
      .guest-pending-badge,
      /* v2-29. Added to the shared rule rather than restyled: these two only
         declared colours, so they rendered as a coloured text run flush
         against the name instead of as chips. Found by looking at the dialog,
         not by reading it. */
      .fb-badge,
      .att-plus-ones {
        display: inline-block;
        font-size: 0.68rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.03em;
        padding: 1px 6px;
        border-radius: 8px;
        margin-left: 6px;
      }
      .walkin-badge {
        background: #fff3e0;
        color: var(--ce-primary-hover, #b8832e);
      }
      .guest-badge {
        background: #e3f2fd;
        color: #1565c0;
      }
      .guest-pending-badge {
        background: #fce4ec;
        color: #c62828;
      }
      .att-guest-row {
        background: #fafcff;
        border-radius: 4px;
        padding-left: 6px;
      }
      /* Facebook blue is a third-party brand colour, one of the deliberate
         exceptions CLAUDE.md names to the "no colour literals" rule: it means
         "this came from Facebook" and must not follow a community's palette.
         White on #1877F2 is Facebook's own pairing and clears AA at 4.6:1. */
      .fb-badge {
        background: #1877f2;
        color: #fff;
      }
      .att-facebook-row {
        background: #f3f8ff;
        border-radius: 4px;
        padding-left: 6px;
      }
      .att-plus-ones {
        background: var(--ce-surface-variant);
        color: var(--ce-text-muted);
      }
      .walkin-form {
        margin-top: 12px;
        border-top: 1px dashed var(--ce-rule);
        padding-top: 12px;
      }
      .walkin-search-field {
        width: 100%;
      }
      .walkin-results {
        display: flex;
        flex-direction: column;
        gap: 2px;
        max-height: 180px;
        overflow-y: auto;
      }
      .walkin-result-row {
        justify-content: flex-start;
      }
    `,
  ],
})
export class AttendanceDialogComponent {
  private readonly dialogRef = inject(MatDialogRef<AttendanceDialogComponent>);
  private readonly commentsService = inject(EventCommentsService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly facebookAccounts = inject(FacebookAccountsService);
  readonly data = inject<AttendanceDialogData>(MAT_DIALOG_DATA);

  readonly attendanceList = signal<AttendanceEntry[]>([]);
  readonly attendanceLoading = signal(false);
  readonly showWalkinForm = signal(false);
  readonly walkinSearch = signal('');
  readonly walkinResults = signal<MemberSearchResult[]>([]);
  readonly addingWalkin = signal(false);
  private readonly walkinSearch$ = new Subject<string>();

  private readonly walkinFormEl = viewChild<ElementRef<HTMLElement>>('walkinFormEl');
  private readonly walkinResultsEl = viewChild<ElementRef<HTMLElement>>('walkinResultsEl');

  constructor() {
    this.walkinSearch$
      .pipe(
        debounceTime(250),
        distinctUntilChanged(),
        switchMap((q) => this.commentsService.searchMembers(this.data.eventId, q)),
      )
      .subscribe((results) => this.walkinResults.set(results));
    this.loadAttendance();

    effect(() => {
      if (this.showWalkinForm()) {
        this.walkinFormEl()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });
    effect(() => {
      if (this.walkinResults().length > 0) {
        this.walkinResultsEl()?.nativeElement.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
        });
      }
    });
  }

  private loadAttendance(): void {
    this.attendanceLoading.set(true);
    this.commentsService.getAttendance(this.data.eventId).subscribe({
      next: (list) => {
        this.attendanceList.set(list);
        this.attendanceLoading.set(false);
      },
      error: () => this.attendanceLoading.set(false),
    });
  }

  setAttended(userId: number, attended: boolean): void {
    this.patchMember(userId, { attended });
  }

  setFromOtherCity(userId: number, fromOtherCity: boolean): void {
    this.patchMember(userId, { fromOtherCity });
  }

  /**
   * Every press writes through (v2-97). The guest tick, the Facebook tick
   * and Add Walk-in already did; only the member toggles were held back
   * behind a Save, so a dialog dismissed without pressing it lost the lot
   * without saying so. The server guards each award on
   * (member, point type, event), so pressing Attended twice, or flipping
   * back and forth, awards once.
   *
   * The row is updated first and rolled back if the write fails, because
   * the organiser is going down a list of faces and a control that waits
   * for a round trip before it moves is a control they press again.
   */
  private patchMember(userId: number, change: Partial<AttendanceEntry>): void {
    const before = this.attendanceList();
    const after = before.map((e) => (e.userId === userId ? { ...e, ...change } : e));
    this.attendanceList.set(after);

    const entry = after.find((e) => e.userId === userId);
    if (!entry || entry.attended === null) return;

    this.commentsService
      .markAttendance(this.data.eventId, [
        { userId, attended: entry.attended, fromOtherCity: entry.fromOtherCity },
      ])
      .subscribe({
        error: () => {
          this.attendanceList.set(before);
          this.snackBar.open('Failed to save attendance', 'OK', { duration: 3000 });
        },
      });
  }

  setGuestAttended(guestLinkId: number, attended: boolean): void {
    this.commentsService.markGuestAttendance(guestLinkId, attended).subscribe({
      next: () => {
        this.attendanceList.update((list) =>
          list.map((e) => (e.guestLinkId === guestLinkId ? { ...e, attended } : e)),
        );
      },
      error: () =>
        this.snackBar.open('Failed to update guest attendance', 'OK', { duration: 3000 }),
    });
  }

  resendGuestInvite(guestLinkId: number): void {
    this.commentsService.resendGuestInvite(guestLinkId).subscribe({
      next: () => this.snackBar.open('Invite resent!', 'OK', { duration: 2500 }),
      error: () => this.snackBar.open('Failed to resend invite', 'OK', { duration: 3000 }),
    });
  }

  onWalkinSearchInput(value: string): void {
    this.walkinSearch.set(value);
    this.walkinSearch$.next(value);
  }

  /**
   * A stable track key across the three row types.
   *
   * The ids come from different tables, so a bare id would collide -- member 3
   * and Facebook account 3 are different rows, and Angular would reuse the DOM
   * node of one for the other.
   */
  rowKey(entry: AttendanceEntry): string {
    if (entry.type === 'member') return 'm' + entry.userId;
    if (entry.type === 'guest') return 'g' + entry.guestLinkId;
    return 'f' + entry.facebookAccountId;
  }

  toggleWalkinForm(): void {
    this.showWalkinForm.update((open) => !open);
  }

  /**
   * Attendance for a Facebook-only person.
   *
   * Written immediately, as every control in this dialog now is: these rows
   * were never part of the member/guest save payload, so batching them was
   * never on offer in the first place.
   */
  setFacebookAttended(entry: AttendanceEntry, attended: boolean): void {
    const accountId = entry.facebookAccountId;
    if (accountId === undefined) return;

    // Tapping the active state again clears it back to "not marked", which is
    // the third state and the way out of a mistaken tap.
    const next = entry.attended === attended ? null : attended;

    this.facebookAccounts.markAttendance(accountId, this.data.eventId, next).subscribe({
      next: () => {
        this.attendanceList.update((list) =>
          list.map((row) =>
            row.type === 'facebook' && row.facebookAccountId === accountId
              ? { ...row, attended: next }
              : row,
          ),
        );
      },
      error: () => {
        this.snackBar.open('Could not save that', 'OK', { duration: 3000 });
      },
    });
  }

  selectWalkin(member: MemberSearchResult): void {
    this.addingWalkin.set(true);
    this.commentsService.addWalkin(this.data.eventId, member.id).subscribe({
      next: (entry) => {
        this.attendanceList.update((list) => {
          const existing = list.findIndex((e) => e.userId === entry.userId);
          if (existing >= 0) {
            const updated = [...list];
            updated[existing] = entry;
            return updated;
          }
          return [...list, entry];
        });
        this.showWalkinForm.set(false);
        this.walkinSearch.set('');
        this.walkinResults.set([]);
        this.addingWalkin.set(false);
        this.snackBar.open(`${member.fullName} added as walk-in`, 'OK', { duration: 3000 });
      },
      error: () => {
        this.addingWalkin.set(false);
        this.snackBar.open('Failed to add walk-in', 'OK', { duration: 3000 });
      },
    });
  }

}
