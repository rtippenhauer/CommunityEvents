import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { AdminCity, CitiesAdminService } from '../../../core/services/cities-admin.service';
import {
  CommunityTimeService,
  type ExistingEventsMode,
} from '../../../core/services/community-time.service';
import { MatDialog } from '@angular/material/dialog';
import {
  TimeZoneShiftDialogComponent,
  type TimeZoneShiftDialogData,
} from '../shared/timezone-shift-dialog.component';

export interface CityFormDialogData {
  city?: AdminCity;
  /** The community's own zone, so the picker can name what "inherit" means. */
  communityTimezone?: string;
}

/**
 * Add or edit a city.
 *
 * **The subdomain field is gone** (v2-24). A city is a row, not a hostname —
 * and the hint under that field composed its example host out of
 * `brandConfig.baseDomain()`, which is the community's **mail** domain, to
 * build what was meant to be a web address. Those are the two things CLAUDE.md
 * says must never be derived from each other, so the field took a wrong value
 * and presented it confidently.
 *
 * **Active is gone too**, and not because it stopped existing: retiring a city
 * moves rows off it and needs somewhere to put them, which is a conversation
 * rather than a toggle. It has its own dialog.
 */
@Component({
  selector: 'app-city-form-dialog',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.city ? 'Edit' : 'Add' }} city</h2>

    <mat-dialog-content>
      <form [formGroup]="form" class="city-form">
        <mat-form-field appearance="outline">
          <mat-label>Name</mat-label>
          <input matInput formControlName="name" />
          <mat-hint>Unique within this community</mat-hint>
          <mat-error>Name is required</mat-error>
        </mat-form-field>

        @if (data.city) {
          <mat-form-field appearance="outline">
            <mat-label>Time zone</mat-label>
            <mat-select formControlName="timezone">
              <mat-option value="">{{ inheritLabel() }}</mat-option>
              @for (zone of zoneOptions; track zone) {
                <mat-option [value]="zone">{{ zone }}</mat-option>
              }
            </mat-select>
            <mat-hint>
              Only set this if this city is in a different zone from the rest of the community. If
              any events are already scheduled here, you'll be asked what should happen to them.
            </mat-hint>
          </mat-form-field>
        }
      </form>
    </mat-dialog-content>

    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Cancel</button>
      <button mat-raised-button color="primary" (click)="save()" [disabled]="form.invalid || saving">
        @if (saving) {
          <mat-spinner diameter="20" />
        } @else {
          Save
        }
      </button>
    </mat-dialog-actions>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [
    `
      .city-form {
        display: flex;
        flex-direction: column;
        gap: 8px;
        width: 100%;
        min-width: 280px;
        padding-top: 8px;
      }
      mat-form-field {
        width: 100%;
      }
      @media (max-width: 480px) {
        .city-form {
          min-width: 0;
        }
      }
    `,
  ],
})
export class CityFormDialogComponent {
  readonly data = inject<CityFormDialogData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject(MatDialogRef<CityFormDialogComponent>);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly citiesAdminService = inject(CitiesAdminService);
  private readonly communityTimeService = inject(CommunityTimeService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);

  saving = false;

  /** Read once; the browser's zone table does not change while a dialog is open. */
  readonly zoneOptions = this.communityTimeService.availableZones();

  /** What inheriting actually resolves to, rather than a bare "same as". */
  inheritLabel(): string {
    const community = this.data.communityTimezone;
    return community
      ? `Same as the community — ${this.communityTimeService.describeZone(community)}`
      : 'Same as the community';
  }

  readonly form = this.fb.group({
    name: [this.data.city?.name ?? '', [Validators.required, Validators.maxLength(100)]],
    // '' is "inherit the community's zone" in the picker and becomes an
    // explicit null on the wire -- the API distinguishes "clear it" from
    // "leave it alone", and an omitted field means the latter.
    timezone: [this.data.city?.timezone ?? ''],
  });

  save(): void {
    if (this.form.invalid) return;
    const { timezone } = this.form.getRawValue();
    const city = this.data.city;
    const next = timezone === '' ? null : timezone;
    const movingZone = !!city && next !== (city.timezone ?? null);

    // The zone is only asked about when it actually moved: renaming a city
    // should not interrogate an admin about dinners.
    if (!movingZone) {
      this.commit(undefined);
      return;
    }

    this.saving = true;
    this.citiesAdminService.timezoneImpact(city!.id, next).subscribe({
      next: (impact) => {
        if (impact.affected === 0) {
          this.commit(undefined);
          return;
        }
        this.saving = false;
        this.dialog
          .open(TimeZoneShiftDialogComponent, {
            data: { scopeLabel: city!.name, impact } satisfies TimeZoneShiftDialogData,
            width: '560px',
            maxWidth: '95vw',
          })
          .afterClosed()
          .subscribe((mode?: ExistingEventsMode | null) => {
            if (mode) this.commit(mode);
          });
      },
      error: () => {
        this.saving = false;
        this.snackBar.open('Could not check the time zone change', 'OK', { duration: 5000 });
      },
    });
  }

  private commit(existingEvents: ExistingEventsMode | undefined): void {
    this.saving = true;
    const { name, timezone } = this.form.getRawValue();

    const req$ = this.data.city
      ? this.citiesAdminService.update(this.data.city.id, {
          name,
          timezone: timezone === '' ? null : timezone,
          ...(existingEvents ? { existingEvents } : {}),
        })
      : // A new city inherits the community's zone; the override is set by
        // editing it, so there is one screen that can produce one.
        this.citiesAdminService.create({ name });

    req$.subscribe({
      next: (city) => {
        this.saving = false;
        this.dialogRef.close(city);
      },
      error: (err: HttpErrorResponse) => {
        this.saving = false;
        const msg = err?.error?.message ?? 'Save failed';
        this.snackBar.open(typeof msg === 'string' ? msg : JSON.stringify(msg), 'OK', {
          duration: 5000,
        });
      },
    });
  }
}
