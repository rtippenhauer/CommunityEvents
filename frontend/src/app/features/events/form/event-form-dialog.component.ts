import { Component, inject, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { forkJoin } from 'rxjs';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatNativeDateModule } from '@angular/material/core';
import { MatSelectModule } from '@angular/material/select';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { EventsService, Event, EventStatus } from '../../../core/services/events.service';
import { AppConfigService } from '../../../core/services/app-config.service';
import { BrandConfigService } from '../../../core/services/brand-config.service';
import { preselectCityId } from '../../../core/utils/city-preselect.util';

export interface EventFormDialogData {
  event?: Event;
  preset?: {
    cityId?: number;
    locationId?: number;
    title?: string;
    eventDate?: string;
    eventTime?: string;
  };
}

// Fallback used only for the form's initial synchronous value, before the
// configured weekday/time (app_config event_cadence_weekday/_time) loads —
// see EventFormDialogComponent.ngOnInit, which re-patches once it arrives.
const DEFAULT_CADENCE_WEEKDAY = 2; // Tuesday
const DEFAULT_CADENCE_TIME = '18:30';

function nextWeekdayDate(weekday: number): Date {
  const today = new Date();
  const daysUntil = (weekday - today.getDay() + 7) % 7 || 7;
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() + daysUntil);
}

function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function toDateString(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

interface City {
  id: number;
  name: string;
  /**
   * Absent for the active cities; false for the one entry `?include=` adds —
   * the row's own current city, kept in the list after it has been retired so
   * the select has something to show rather than rendering blank.
   */
  isActive?: boolean;
  /** True on the community's default city, absent on every other. */
  isDefault?: boolean | null;
}
interface Location {
  id: number;
  name: string;
  cityId: number;
}

@Component({
  selector: 'app-event-form-dialog',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatDatepickerModule,
    MatNativeDateModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatProgressSpinnerModule,
  ],
  template: `
    <h2 mat-dialog-title>{{ data.event ? 'Edit Event' : 'Create Event' }}</h2>

    <mat-dialog-content>
      <form [formGroup]="form" class="event-form">
        @if (brand.features().cities && cities().length > 1) {
          <mat-form-field appearance="outline">
            <mat-label>City</mat-label>
            <mat-select formControlName="cityId">
              @for (city of cities(); track city.id) {
                <mat-option [value]="city.id">{{ city.name }}{{ city.isActive === false ? ' (retired)' : '' }}</mat-option>
              }
            </mat-select>
            <mat-error>City is required</mat-error>
          </mat-form-field>
        }

        <mat-form-field appearance="outline">
          <mat-label>{{ brand.locationSingular() }}</mat-label>
          <mat-select formControlName="locationId">
            @for (r of filteredLocations(); track r.id) {
              <mat-option [value]="r.id">{{ r.name }}</mat-option>
            }
          </mat-select>
          <mat-error>{{ brand.locationSingular() }} is required</mat-error>
        </mat-form-field>

        <!--
          A city with no venues is a dead end that used to be silent: picking it
          empties the select (a venue belongs to a city), the required validator
          on locationId then refuses the save, and nothing on screen said why.
        -->
        @if (emptyCityName(); as cityName) {
          <p class="no-venues">
            No {{ brand.locationPluralLower() }} in {{ cityName }} yet — add one there before
            creating {{ brand.dinnerPluralLower() }} in this city.
          </p>
        }

        <mat-form-field appearance="outline">
          <mat-label>Event Title</mat-label>
          <input
            matInput
            formControlName="title"
            [placeholder]="'Downtown ' + brand.dinnerSingular() + ' — June 2026'"
          />
          <mat-error>Title is required</mat-error>
        </mat-form-field>

        <div class="date-time-row">
          <mat-form-field appearance="outline" class="date-field">
            <mat-label>Date</mat-label>
            <input matInput [matDatepicker]="datePicker" formControlName="eventDate" />
            <mat-datepicker-toggle matIconSuffix [for]="datePicker" />
            <mat-datepicker #datePicker />
            <mat-error>Date is required</mat-error>
          </mat-form-field>

          <mat-form-field appearance="outline" class="time-field">
            <mat-label>Time</mat-label>
            <input matInput type="time" formControlName="eventTime" />
            <mat-error>Time is required</mat-error>
          </mat-form-field>
        </div>

        <mat-form-field appearance="outline">
          <mat-label>Description</mat-label>
          <textarea
            matInput
            formControlName="description"
            rows="3"
            placeholder="Join us for a great evening…"
          ></textarea>
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Additional Info</mat-label>
          <textarea
            matInput
            formControlName="additionalInfo"
            rows="2"
            placeholder="Parking, dress code, special notes…"
          ></textarea>
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Status</mat-label>
          <mat-select formControlName="status">
            <mat-option value="draft">Draft</mat-option>
            <mat-option value="published">Published</mat-option>
          </mat-select>
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Facebook Post Text (optional)</mat-label>
          <textarea
            matInput
            formControlName="facebookShareText"
            rows="3"
            placeholder="Leave blank to auto-generate from event details…"
          ></textarea>
          <mat-hint>Pre-filled text for sharing to Facebook. Auto-generated if empty.</mat-hint>
        </mat-form-field>

        <label class="secret-toggle">
          <input type="checkbox" formControlName="isSecret" />
          Secret {{ brand.dinnerSingularLower() }} (attendees earn a surprise bonus achievement after
          the event)
        </label>
      </form>
    </mat-dialog-content>

    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>Cancel</button>
      <button mat-raised-button color="primary" [disabled]="saving()" (click)="save()">
        @if (saving()) {
          <mat-spinner diameter="18" />
        } @else {
          {{ data.event ? 'Save Changes' : 'Create Event' }}
        }
      </button>
    </mat-dialog-actions>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [
    `
      .event-form {
        display: flex;
        flex-direction: column;
        gap: 4px;
        width: min(480px, 100%);
        padding-top: 8px;
        mat-form-field {
          width: 100%;
        }
      }
      .no-venues {
        margin: -4px 0 10px;
        font-size: 0.85rem;
        line-height: 1.35;
        color: var(--ce-text-muted);
      }
      .date-time-row {
        display: flex;
        gap: 12px;
        .date-field {
          flex: 2;
        }
        .time-field {
          flex: 1;
        }
      }
      .secret-toggle {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 0.9rem;
        color: #555;
        padding: 4px 0;
        input[type='checkbox'] {
          width: 16px;
          height: 16px;
        }
      }
    `,
  ],
})
export class EventFormDialogComponent implements OnInit {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly eventsService = inject(EventsService);
  private readonly dialogRef = inject(MatDialogRef<EventFormDialogComponent>);
  private readonly snackBar = inject(MatSnackBar);
  private readonly http = inject(HttpClient);
  private readonly appConfigService = inject(AppConfigService);
  readonly brand = inject(BrandConfigService);
  readonly data = inject<EventFormDialogData>(MAT_DIALOG_DATA);

  readonly cities = signal<City[]>([]);
  readonly locations = signal<Location[]>([]);
  readonly filteredLocations = signal<Location[]>([]);
  readonly saving = signal(false);

  readonly form = this.fb.group({
    // No validator on the city (v2-24). It used to carry
    // `Validators.required + min(1)`, which is wrong in two situations this
    // item creates: a community with city filtering off has no city to pick,
    // and editing a past event whose city has since been retired left the
    // select empty and blocked a save that had nothing to do with cities.
    // The requirement belongs to the server, which is the only side that can
    // see the community's toggle; the load below re-applies it here when the
    // toggle is actually on.
    cityId: [0],
    locationId: [0, [Validators.required, Validators.min(1)]],
    title: ['', Validators.required],
    eventDate: [nextWeekdayDate(DEFAULT_CADENCE_WEEKDAY), Validators.required],
    eventTime: ['', Validators.required],
    description: [''],
    additionalInfo: [''],
    facebookShareText: [''],
    status: ['draft' as EventStatus],
    isSecret: [false],
  });

  ngOnInit(): void {
    // `include` keeps this event's own city in the list even when it has
    // since been retired, labelled rather than silently dropped.
    const include = this.data.event?.cityId ?? this.data.preset?.cityId;
    this.http
      .get<City[]>(`/api/v1/cities${include ? `?include=${include}` : ''}`)
      .subscribe((c) => {
      this.cities.set(c);
      if (this.brand.features().cities) {
        this.form.controls.cityId.addValidators([Validators.required, Validators.min(1)]);
        this.form.controls.cityId.updateValueAndValidity({ emitEvent: false });
      }
      // A new event opens on the community's default city — see preselectCityId
      // for which city that is and why. setValue emits, so the cityId
      // subscription below filters the venue list to match. The guard leaves an
      // already-set value alone: both edit mode and a preset patch cityId
      // synchronously below, before this async callback fires.
      if (!this.form.controls.cityId.value) {
        const preselect = preselectCityId(c);
        if (preselect) this.form.controls.cityId.setValue(preselect);
      }
    });

    this.http.get<Location[]>('/api/v1/locations').subscribe((r) => {
      this.locations.set(r);
      const cityId = this.form.controls.cityId.value;
      this.filterLocations(cityId);
    });

    this.form.controls.cityId.valueChanges.subscribe((id) => {
      this.filterLocations(id);
      this.form.controls.locationId.setValue(0);
    });

    this.form.controls.locationId.valueChanges.subscribe((id) => {
      if (!id) return;
      const location = this.locations().find((r) => r.id === id);
      if (!location) return;

      // Sync city if the selected location is in a different city (edit scenario)
      if (this.form.controls.cityId.value !== location.cityId) {
        this.form.controls.cityId.setValue(location.cityId, { emitEvent: false });
        this.filterLocations(location.cityId);
      }

      // Auto-fill title if blank or still matches the generated pattern. Accept
      // both the current configured "{term} at " prefix and the legacy
      // "Bear Dinner at " so existing DinnerBears events editing still updates.
      // The same two prefixes decide which titles a location rename rewrites:
      // `generatedTitlePrefixes` in api's event-location-snapshot.util.ts.
      // Change one list and the other has to follow.
      const dinnerTerm = this.brand.dinnerSingular();
      const currentTitle = this.form.controls.title.value;
      const generatedPrefixes = [`${dinnerTerm} at `, 'Bear Dinner at '];
      if (!currentTitle || generatedPrefixes.some((p) => currentTitle.startsWith(p))) {
        this.form.controls.title.setValue(`${dinnerTerm} at ${location.name}`);
      }
    });

    if (this.data.event) {
      const e = this.data.event;
      this.form.patchValue({
        // 0 rather than null: the control is seeded with 0 and the city is
        // nullable since v2-24 (an event in a community that does not use
        // cities has none).
        cityId: e.cityId ?? 0,
        locationId: e.locationId ?? 0,
        title: e.title,
        eventDate: parseLocalDate(e.eventDate),
        eventTime: e.eventTime.substring(0, 5),
        description: e.description ?? '',
        additionalInfo: e.additionalInfo ?? '',
        facebookShareText: e.facebookShareText ?? '',
        status: e.status === 'cancelled' ? 'published' : e.status,
        isSecret: e.isSecret ?? false,
      });
    } else if (this.data.preset) {
      const p = this.data.preset;
      this.form.patchValue({
        cityId: p.cityId ?? 0,
        locationId: p.locationId ?? 0,
        title: p.title ?? '',
      });
      if (p.cityId) this.filterLocations(p.cityId);
      if (p.eventDate && p.eventTime) {
        this.form.patchValue({
          eventDate: parseLocalDate(p.eventDate),
          eventTime: p.eventTime,
        });
      } else {
        this.applyCadenceDefault(p.eventDate ? parseLocalDate(p.eventDate) : undefined, p.eventTime);
      }
    } else {
      this.applyCadenceDefault();
    }
  }

  // Fills in eventDate/eventTime from this fork's configured recurring-event
  // day/time (app_config event_cadence_weekday/_time) — only next-<weekday>
  // is supported today, not a monthly ("2nd Saturday") pattern.
  private applyCadenceDefault(presetDate?: Date, presetTime?: string): void {
    forkJoin([
      this.appConfigService.getValue('event_cadence_weekday'),
      this.appConfigService.getValue('event_cadence_time'),
    ]).subscribe(([weekdayStr, time]) => {
      const weekday = parseInt(weekdayStr, 10);
      const resolvedWeekday = Number.isInteger(weekday) && weekday >= 0 && weekday <= 6
        ? weekday
        : DEFAULT_CADENCE_WEEKDAY;
      this.form.patchValue({
        eventDate: presetDate ?? nextWeekdayDate(resolvedWeekday),
        eventTime: presetTime ?? (time || DEFAULT_CADENCE_TIME),
      });
    });
  }

  /**
   * The chosen city's name when that city holds no venues, else null. Drives
   * the hint above the empty select -- without it the dialog simply refuses to
   * save and says nothing, which is how adding a city dead-ends.
   */
  emptyCityName(): string | null {
    const cityId = this.form.controls.cityId.value;
    if (!cityId || !this.brand.features().cities) return null;
    if (this.filteredLocations().length > 0) return null;
    return this.cities().find((c) => c.id === cityId)?.name ?? null;
  }

  private filterLocations(cityId: number): void {
    const all = this.locations();
    this.filteredLocations.set(cityId ? all.filter((r) => r.cityId === cityId) : all);
  }

  save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);

    const val = this.form.getRawValue();
    const payload = {
      // 0 is the form's "no city chosen" placeholder, not an id. With cities
      // off there is no field to choose from, so send null and let the API
      // decide whether that is allowed -- `@IsPositive()` rejects 0 outright.
      cityId: val.cityId || null,
      locationId: val.locationId,
      title: val.title.trim(),
      eventDate: toDateString(val.eventDate),
      eventTime: val.eventTime,
      description: val.description.trim() || null,
      additionalInfo: val.additionalInfo.trim() || null,
      facebookShareText: val.facebookShareText.trim() || null,
      status: val.status as EventStatus,
      isSecret: val.isSecret ?? false,
    };

    const op = this.data.event
      ? this.eventsService.update(this.data.event.id, payload)
      : this.eventsService.create(payload);

    op.subscribe({
      next: (evt) => {
        this.saving.set(false);
        this.dialogRef.close(evt);
      },
      error: () => {
        this.saving.set(false);
        this.snackBar.open('Failed to save event', 'OK', { duration: 3000 });
      },
    });
  }
}
