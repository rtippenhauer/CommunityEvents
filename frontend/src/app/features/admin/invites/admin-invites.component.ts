import {
  Component,
  inject,
  OnInit,
  signal,
  computed,
  ChangeDetectionStrategy,
} from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatTableModule } from '@angular/material/table';
import { MatChipsModule } from '@angular/material/chips';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatDividerModule } from '@angular/material/divider';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTooltipModule } from '@angular/material/tooltip';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Clipboard } from '@angular/cdk/clipboard';

import { CityService } from '../../../core/services/city.service';

const HIDDEN_INVITES_KEY = 'db_hidden_invites';

interface Invite {
  id: number;
  token: string;
  type: string;
  inviteFlavor: 'member' | 'non_validated' | null;
  boundToEmail: string | null;
  expiresAt: string;
  isRevoked: boolean;
  useCount: number;
  maxUses: number | null;
  redeemedAt: string | null;
  createdAt: string;
}

@Component({
  selector: 'app-admin-invites',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    FormsModule,
    DatePipe,
    MatCardModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    MatTableModule,
    MatChipsModule,
    MatIconModule,
    MatSnackBarModule,
    MatDividerModule,
    MatSlideToggleModule,
    MatTooltipModule,
  ],
  template: `
    <div class="admin-invites">
      <h2>Invite Management</h2>

      <!-- Create Invite Form -->
      <mat-card class="create-card">
        <mat-card-header>
          <mat-card-title>Generate Invite Link</mat-card-title>
        </mat-card-header>
        <mat-card-content>
          <form [formGroup]="form" (ngSubmit)="create()" class="create-form">
            <mat-form-field appearance="outline">
              <mat-label>Type</mat-label>
              <mat-select formControlName="type">
                <mat-option value="member">Member (single-use, 48h, tied to email)</mat-option>
                <mat-option value="admin">Admin (multi-use, up to 30 days)</mat-option>
                <mat-option value="campaign_facebook">
                  Campaign / Facebook (multi-use, up to 30 days)
                </mat-option>
              </mat-select>
            </mat-form-field>

            @if (form.value.type === 'member') {
              <!-- Name before email, matching the guest fields on an event.
                   The two screens asked for the same pair in opposite orders. -->
              <mat-form-field appearance="outline">
                <mat-label>Invitee Name (optional)</mat-label>
                <input matInput formControlName="boundToName" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Invitee Email</mat-label>
                <input matInput formControlName="boundToEmail" type="email" />
                <mat-hint>This link will only work for this email address</mat-hint>
              </mat-form-field>
            }

            <!--
              A city picker, where this was a Facebook group picker (v2-24).
              The campaign type survives because it is attribution -- it sets
              users.invite_source -- while the group it named pointed into a
              table built for automated group posting that Meta's API blocks.
              Optional: a campaign that is not about one city names none.
            -->
            @if (form.value.type === 'campaign_facebook' && cityService.enabled()) {
              <mat-form-field appearance="outline">
                <mat-label>City (optional)</mat-label>
                <mat-select formControlName="cityId">
                  <mat-option [value]="null">Every city</mat-option>
                  @for (city of cityService.cities(); track city.id) {
                    <mat-option [value]="city.id">{{ city.name }}</mat-option>
                  }
                </mat-select>
                <mat-hint>Files members who join through this link under a city</mat-hint>
              </mat-form-field>
            }

            @if (form.value.type !== 'member') {
              <div class="limits-row">
                <mat-form-field appearance="outline" class="limit-field">
                  <mat-label>Expiry (days)</mat-label>
                  <input
                    matInput
                    type="number"
                    formControlName="expiryDays"
                    min="1"
                    max="365"
                    [disabled]="!!form.value.noExpiry"
                  />
                  <mat-hint>{{
                    form.value.noExpiry ? 'No expiry (2099)' : '1–365, default 30'
                  }}</mat-hint>
                </mat-form-field>
                <mat-form-field appearance="outline" class="limit-field">
                  <mat-label>Max uses</mat-label>
                  <input matInput type="number" formControlName="maxUses" min="2" />
                  <mat-hint>Leave blank for unlimited</mat-hint>
                </mat-form-field>
              </div>
              <mat-checkbox formControlName="noExpiry">No expiry</mat-checkbox>
            }

            <mat-card-actions>
              <button mat-raised-button color="primary" type="submit" [disabled]="form.invalid">
                <mat-icon>add_link</mat-icon>
                Generate Link
              </button>
            </mat-card-actions>
          </form>
        </mat-card-content>
      </mat-card>

      @if (newInviteUrl()) {
        <mat-card class="new-link-card">
          <mat-card-content class="new-link-content">
            <mat-icon color="primary">check_circle</mat-icon>
            <span class="new-link-url">{{ newInviteUrl() }}</span>
            <button mat-icon-button (click)="copyLink()" aria-label="Copy link">
              <mat-icon>content_copy</mat-icon>
            </button>
          </mat-card-content>
        </mat-card>
      }

      <mat-divider />

      <!-- Invites Table -->
      <mat-card class="table-card">
        <mat-card-header>
          <mat-card-title>All Invites</mat-card-title>
          <div class="filter-toggles">
            <label class="toggle-label">
              <mat-slide-toggle [(ngModel)]="showExpired" (change)="applyFilters()">
                Show expired
              </mat-slide-toggle>
            </label>
            <label class="toggle-label">
              <mat-slide-toggle [(ngModel)]="showRevoked" (change)="applyFilters()">
                Show revoked
              </mat-slide-toggle>
            </label>
            <label class="toggle-label">
              <mat-slide-toggle [(ngModel)]="showHidden" (change)="applyFilters()">
                Show hidden
              </mat-slide-toggle>
            </label>
          </div>
        </mat-card-header>
        <mat-card-content>
          <!-- Scrolls inside the card rather than overflowing it. At phone
               width the six columns need about 580px, and without this the
               actions column simply fell off the end: Copy, Hide, Revoke and
               (v2-64) Send again all sat at the same off-screen coordinates,
               unreachable. Pre-existing — all four are affected equally — but
               an action nobody can reach is not an action, so it is fixed here
               rather than left for the one button that is new. -->
          <div class="table-scroll">
            <table mat-table [dataSource]="filteredInvites()" class="invites-table">
            <ng-container matColumnDef="type">
              <th mat-header-cell *matHeaderCellDef>Type</th>
              <td mat-cell *matCellDef="let row" data-label="Type">
                <div class="type-cell">
                  <mat-chip>{{ row.type }}</mat-chip>
                  @if (row.inviteFlavor) {
                    <mat-chip
                      class="flavor-chip"
                      [class.flavor-member]="row.inviteFlavor === 'member'"
                      [class.flavor-nv]="row.inviteFlavor === 'non_validated'"
                    >
                      {{ row.inviteFlavor === 'non_validated' ? 'Non-Validated' : 'Member' }}
                    </mat-chip>
                  }
                  @if (isHidden(row.id)) {
                    <mat-icon class="hidden-icon" matTooltip="Hidden">visibility_off</mat-icon>
                  }
                </div>
              </td>
            </ng-container>

            <ng-container matColumnDef="boundToEmail">
              <th mat-header-cell *matHeaderCellDef>Bound To</th>
              <td mat-cell *matCellDef="let row" data-label="Bound to">{{ row.boundToEmail ?? '—' }}</td>
            </ng-container>

            <ng-container matColumnDef="uses">
              <th mat-header-cell *matHeaderCellDef>Uses</th>
              <td mat-cell *matCellDef="let row" data-label="Uses">{{ row.useCount }} / {{ row.maxUses ?? '∞' }}</td>
            </ng-container>

            <ng-container matColumnDef="expires">
              <th mat-header-cell *matHeaderCellDef>Expires</th>
              <td mat-cell *matCellDef="let row" data-label="Expires">{{ row.expiresAt | date: 'shortDate' }}</td>
            </ng-container>

            <ng-container matColumnDef="status">
              <th mat-header-cell *matHeaderCellDef>Status</th>
              <td mat-cell *matCellDef="let row" data-label="Status">
                @if (row.isRevoked) {
                  <mat-chip color="warn">Revoked</mat-chip>
                } @else if (row.redeemedAt && row.maxUses === 1) {
                  <mat-chip color="accent">Used</mat-chip>
                } @else if (isExpired(row)) {
                  <mat-chip>Expired</mat-chip>
                } @else {
                  <mat-chip color="primary">Active</mat-chip>
                }
              </td>
            </ng-container>

            <ng-container matColumnDef="actions">
              <th mat-header-cell *matHeaderCellDef class="actions-cell"></th>
              <td mat-cell *matCellDef="let row" class="actions-cell">
                <button
                  mat-icon-button
                  (click)="copyToken(row.token)"
                  aria-label="Copy invite link"
                  title="Copy link"
                >
                  <mat-icon>content_copy</mat-icon>
                </button>
                <button
                  mat-icon-button
                  (click)="toggleHide(row.id)"
                  [attr.aria-label]="isHidden(row.id) ? 'Unhide' : 'Hide link'"
                  [title]="isHidden(row.id) ? 'Unhide' : 'Hide (protect from accidental revoke)'"
                >
                  <mat-icon>{{ isHidden(row.id) ? 'visibility' : 'visibility_off' }}</mat-icon>
                </button>
                <!-- Re-send, on the same token (v2-64). Offered only for an
                     emailed invitation that is still live: a link invite has no
                     address, and an expired one needs a new invitation rather
                     than a second copy of a dead link. Before this existed the
                     only way to get an invitation out after a failed send was
                     to revoke it — the button beside this one — and ask
                     somebody to create the whole thing again. -->
                @if (canResend(row)) {
                  <button
                    mat-icon-button
                    (click)="resend(row)"
                    [disabled]="resendingId() === row.id"
                    aria-label="Send this invitation again"
                    title="Send again (same link, same expiry)"
                  >
                    <mat-icon>forward_to_inbox</mat-icon>
                  </button>
                }
                <!-- A spent invitation offered a Revoke button that cancelled
                     nothing, because the member had already joined. All it did
                     was relabel the row "Revoked", which reads as though their
                     access had been withdrawn.

                     "Spent" is not simply redeemedAt: a link invitation may
                     allow several uses, and one redeemed twice out of ten is
                     still worth revoking. Same test as the "Used" chip above. -->
                @if (!row.isRevoked && !isSpent(row) && !isExpired(row) && !isHidden(row.id)) {
                  <button
                    mat-icon-button
                    color="warn"
                    (click)="revoke(row.id)"
                    aria-label="Revoke invite"
                    title="Revoke"
                  >
                    <mat-icon>block</mat-icon>
                  </button>
                }
              </td>
            </ng-container>

            <tr mat-header-row *matHeaderRowDef="columns"></tr>
            <tr
              mat-row
              *matRowDef="let row; columns: columns"
              [class.row-hidden]="isHidden(row.id)"
              [class.row-inactive]="row.isRevoked || isExpired(row)"
            ></tr>
            </table>
          </div>
          @if (filteredInvites().length === 0) {
            <p class="empty-state">No invites match the current filters.</p>
          }
        </mat-card-content>
      </mat-card>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [
    `
      .admin-invites {
        max-width: 960px;
        margin: 0 auto;
        display: flex;
        flex-direction: column;
        gap: 24px;
        padding: 24px 16px;
      }
      .create-form {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding-top: 8px;
      }
      .limits-row {
        display: flex;
        gap: 12px;
        .limit-field {
          flex: 1;
        }
      }
      .new-link-card {
        background: #e8f5e9;
      }
      .new-link-content {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
      }
      .new-link-url {
        font-family: monospace;
        font-size: 0.85rem;
        word-break: break-all;
        flex: 1;
      }
      mat-card-header {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 12px;
      }
      .filter-toggles {
        display: flex;
        gap: 20px;
        flex-wrap: wrap;
        margin-left: auto;
        align-items: center;
      }
      .toggle-label {
        display: flex;
        align-items: center;
        font-size: 0.85rem;
      }
      .table-scroll {
        overflow-x: auto;
        /* Momentum scrolling on iOS, and a scrollbar that does not sit on top
           of the last row on platforms that reserve space for one. */
        -webkit-overflow-scrolling: touch;
      }
      .invites-table {
        width: 100%;
        /* Below this the columns compress until the action buttons stack
           instead of the row scrolling, which is the state that hid them. */
        min-width: 700px;
      }
      /* Four 40px icon buttons on one line. Left to itself the column took the
         width of one of them and stacked the rest four rows deep, which is
         what a narrow viewport did to this column before the fourth button
         existed as well. */
      .actions-cell {
        width: 180px;
        min-width: 180px;
        white-space: nowrap;
      }
      .type-cell {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .flavor-chip {
        font-size: 0.72rem !important;
        min-height: 20px !important;
        height: 20px !important;
        padding: 0 8px !important;
        &.flavor-member {
          background: #e3f2fd !important;
          color: #1565c0 !important;
        }
        &.flavor-nv {
          background: #fff3e0 !important;
          color: #e65100 !important;
        }
      }
      .hidden-icon {
        font-size: 16px;
        width: 16px;
        height: 16px;
        color: #bbb;
      }
      .row-hidden td {
        opacity: 0.5;
      }
      .row-inactive td {
        color: #aaa;
      }
      .empty-state {
        text-align: center;
        color: #999;
        padding: 24px;
      }
      /* Placed last on purpose. A media query adds no specificity, so
         these rules only win by coming after the base ones -- sitting
         above them, the block below was overridden by the very
         min-width: 700px it exists to undo, and the table stayed 700px
         wide inside a 390px viewport. */
      /* Below 700px the table stops being a table.
         .....................................................................
         It is held at min-width: 700px inside a horizontally scrolling box, so
         on a 390px phone a little over half of it is visible and the rest is
         reached by swiping sideways -- which is how the Status column came to
         be off-screen with the row's own chip cut in half at the left edge.

         Each row becomes a card and each cell a labelled line, the label
         coming from the data-label attribute on the cell so the header row can
         be hidden without the values losing their meaning. Nothing is dropped:
         every column the desktop table shows is still here, stacked. */
      @media (max-width: 700px) {
        .table-scroll {
          overflow-x: visible;
        }
        .invites-table {
          min-width: 0;
          background: transparent;
        }
        /* The header ROW, not <thead>.
           .................................................................
           <thead> is declared in the CDK table's own template, so it carries
           that component's styling attribute and never matches a selector
           scoped to this one -- the rule that targeted it did nothing at all.
           <tr mat-header-row> is declared here, so it does match.

           It has to go, not merely be hidden: a table-row still takes part in
           table layout and sets the column widths, which is what kept the
           table wide enough to run off the side of the phone even with
           min-width cleared. Taking it out of flow blockifies it and removes
           it from that calculation.

           Not display: none, which would drop the column names from the
           accessibility tree as well as the screen. */
        .invites-table tr.mat-mdc-header-row {
          position: absolute;
          width: 1px;
          height: 1px;
          overflow: hidden;
          clip-path: inset(50%);
          white-space: nowrap;
        }
        .invites-table tr.mat-mdc-row {
          display: block;
          height: auto;
          border: 1px solid var(--ce-rule);
          border-radius: 8px;
          padding: 10px 12px;
          margin-bottom: 10px;
          background: var(--ce-surface);
        }
        .invites-table td.mat-mdc-cell {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          width: auto;
          border-bottom: none;
          padding: 5px 0;
          min-height: 0;
        }
        .invites-table td.mat-mdc-cell::before {
          content: attr(data-label);
          flex: 0 0 auto;
          font-size: 0.75rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--ce-text-muted);
        }
        /* An address is one unbroken word and would otherwise push its own row
           wider than the card. */
        .invites-table td.mat-mdc-cell[data-label='Bound to'] {
          display: block;
          overflow-wrap: anywhere;
        }
        .invites-table td.mat-mdc-cell[data-label='Bound to']::before {
          display: block;
          margin-bottom: 2px;
        }
        /* The actions have no label, so they get the full width and sit at the
           end of the card rather than opposite an empty space. */
        .invites-table td.actions-cell {
          justify-content: flex-end;
          padding-top: 8px;
        }
        .invites-table td.actions-cell::before {
          content: none;
        }
      }

    `,
  ],
})
export class AdminInvitesComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly snackBar = inject(MatSnackBar);
  private readonly clipboard = inject(Clipboard);
  readonly cityService = inject(CityService);

  readonly invites = signal<Invite[]>([]);
  readonly newInviteUrl = signal<string | null>(null);
  /** The row whose re-send is in flight, so only its button is disabled. */
  readonly resendingId = signal<number | null>(null);
  readonly columns = ['type', 'boundToEmail', 'uses', 'expires', 'status', 'actions'];

  showExpired = false;
  showRevoked = false;
  showHidden = false;

  private hiddenIds = new Set<number>(this.loadHiddenIds());

  readonly filteredInvites = computed(() => {
    return this.invites().filter((inv) => {
      if (this.isHidden(inv.id) && !this.showHidden) return false;
      if (inv.isRevoked && !this.showRevoked) return false;
      if (this.isExpired(inv) && !this.showExpired) return false;
      return true;
    });
  });

  readonly form = this.fb.group({
    type: ['member' as 'member' | 'admin' | 'campaign_facebook', Validators.required],
    boundToEmail: [''],
    boundToName: [''],
    cityId: [null as number | null],
    expiryDays: [null as number | null],
    maxUses: [null as number | null],
    noExpiry: [false],
  });

  ngOnInit(): void {
    this.loadInvites();
  }

  loadInvites(): void {
    this.http.get<Invite[]>('/api/v1/invites').subscribe((invites) => this.invites.set(invites));
  }

  applyFilters(): void {
    // triggers re-render via signal read in filteredInvites computed
    this.invites.update((v) => [...v]);
  }

  create(): void {
    const { type, boundToEmail, boundToName, cityId, expiryDays, maxUses, noExpiry } =
      this.form.getRawValue();
    const body: Record<string, unknown> = { type };
    if (type === 'member') {
      body['boundToEmail'] = boundToEmail;
      if (boundToName) body['boundToName'] = boundToName;
    }
    if (type === 'campaign_facebook' && cityId) {
      body['cityId'] = cityId;
    }
    if (type !== 'member') {
      if (noExpiry) body['noExpiry'] = true;
      else if (expiryDays) body['expiryDays'] = expiryDays;
      if (maxUses) body['maxUses'] = maxUses;
    }
    this.http.post<Invite>('/api/v1/invites', body).subscribe({
      next: (invite) => {
        const base = window.location.origin;
        this.newInviteUrl.set(`${base}/login?token=${invite.token}`);
        this.loadInvites();
        this.form.reset({ type: 'member' });
      },
      error: (err) => {
        const msg = err?.error?.message ?? 'Failed to create invite';
        this.snackBar.open(msg, 'OK', { duration: 4000 });
      },
    });
  }

  /**
   * Whether this row can be re-sent (v2-64).
   *
   * The same conditions the API enforces, so the button is absent rather than
   * present-and-refused. An emailed member invitation only: a link invite has
   * nobody to send it to, and it is shared by whoever holds it.
   */
  canResend(row: Invite): boolean {
    return (
      row.type === 'member' &&
      !!row.boundToEmail &&
      !row.isRevoked &&
      !row.redeemedAt &&
      !this.isExpired(row)
    );
  }

  resend(row: Invite): void {
    this.resendingId.set(row.id);
    this.http.post(`/api/v1/invites/${row.id}/resend`, {}).subscribe({
      next: () => {
        // Says what it did and what it did not do. The recipient's existing
        // link still works and the expiry has not moved, which is the thing an
        // admin would otherwise have to guess at.
        this.snackBar.open(
          `Invitation re-sent to ${row.boundToEmail} — same link, same expiry`,
          'OK',
          { duration: 4000 },
        );
        this.resendingId.set(null);
        this.loadInvites();
      },
      error: (err: { error?: { message?: string } }) => {
        this.snackBar.open(err?.error?.message ?? 'Could not re-send the invitation', 'OK', {
          duration: 5000,
        });
        this.resendingId.set(null);
      },
    });
  }

  revoke(id: number): void {
    this.http.patch(`/api/v1/invites/${id}/revoke`, {}).subscribe({
      next: () => {
        this.snackBar.open('Invite revoked', 'OK', { duration: 3000 });
        this.loadInvites();
        this.newInviteUrl.set(null);
      },
    });
  }

  toggleHide(id: number): void {
    if (this.hiddenIds.has(id)) {
      this.hiddenIds.delete(id);
    } else {
      this.hiddenIds.add(id);
    }
    this.saveHiddenIds();
    this.applyFilters();
  }

  isHidden(id: number): boolean {
    return this.hiddenIds.has(id);
  }

  copyLink(): void {
    const url = this.newInviteUrl();
    if (url) {
      this.clipboard.copy(url);
      this.snackBar.open('Link copied', 'OK', { duration: 2000 });
    }
  }

  copyToken(token: string): void {
    const url = `${window.location.origin}/login?token=${token}`;
    this.clipboard.copy(url);
    this.snackBar.open('Link copied', 'OK', { duration: 2000 });
  }

  /** Nothing left to revoke -- mirrors the "Used" chip and the API's own test. */
  isSpent(row: { redeemedAt: string | null; maxUses: number | null }): boolean {
    return Boolean(row.redeemedAt) && row.maxUses === 1;
  }

  isExpired(invite: Invite): boolean {
    return new Date(invite.expiresAt) < new Date();
  }

  private loadHiddenIds(): number[] {
    try {
      return JSON.parse(localStorage.getItem(HIDDEN_INVITES_KEY) ?? '[]');
    } catch {
      return [];
    }
  }

  private saveHiddenIds(): void {
    localStorage.setItem(HIDDEN_INVITES_KEY, JSON.stringify([...this.hiddenIds]));
  }
}
