import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatIconModule } from '@angular/material/icon';
import { CommunityTimeService } from '../../../core/services/community-time.service';

/**
 * The zone picker (v2-98).
 *
 * **Filters on "contains", not "starts with"** (Rob, 2026-12-13). A bare
 * `mat-select` over 419 IANA names only has its built-in type-ahead, which
 * jumps to the next option *beginning* with what you typed — so "New" walks
 * through `Africa/Ndjamena` and never reaches `America/New_York`, because the
 * part anybody knows the name of is on the far side of the slash. Nobody
 * searches for a zone by its continent.
 *
 * Matching ignores the separators for the same reason: `New York` and
 * `new_york` both find `America/New_York`, since which of `/` and `_` sits
 * where is an encoding detail and not something to be typed exactly.
 */
@Component({
  selector: 'app-timezone-select',
  standalone: true,
  imports: [MatFormFieldModule, MatSelectModule, MatIconModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <mat-form-field appearance="outline" class="full-width" subscriptSizing="dynamic">
      <mat-label>{{ label() }}</mat-label>
      <mat-select
        [value]="value() ?? ''"
        [disabled]="disabled()"
        (selectionChange)="changed.emit($event.value)"
        (openedChange)="onOpenedChange($event)"
        panelClass="timezone-select-panel"
      >
        <div class="zone-filter">
          <mat-icon aria-hidden="true">search</mat-icon>
          <input
            #filterInput
            type="text"
            autocomplete="off"
            [attr.aria-label]="'Search time zones'"
            placeholder="Search — try a city, like New York"
            (input)="onFilter($event)"
            (keydown)="onFilterKeydown($event)"
            (click)="$event.stopPropagation()"
          />
        </div>

        @if (inheritLabel(); as inherit) {
          <mat-option value="">{{ inherit }}</mat-option>
        }
        @for (zone of visibleZones(); track zone) {
          <mat-option [value]="zone">{{ zone }}</mat-option>
        }
        @if (visibleZones().length === 0) {
          <div class="zone-empty">No zone matches that.</div>
        }
      </mat-select>
      @if (hint(); as h) {
        <mat-hint>{{ h }}</mat-hint>
      }
    </mat-form-field>
  `,
  styles: [
    `
      .full-width {
        width: 100%;
      }
      .zone-filter {
        position: sticky;
        top: 0;
        z-index: 1;
        display: flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.5rem 0.75rem;
        background: var(--ce-surface, #fff);
        border-bottom: 1px solid var(--ce-border);
      }
      .zone-filter input {
        flex: 1;
        border: 0;
        outline: 0;
        background: transparent;
        font: inherit;
        color: inherit;
        min-width: 0;
      }
      .zone-empty {
        padding: 0.75rem;
        opacity: 0.7;
        font-size: 0.875rem;
      }
    `,
  ],
})
export class TimeZoneSelectComponent {
  private readonly communityTime = inject(CommunityTimeService);

  readonly value = input<string | null>(null);
  readonly label = input('Time zone');
  readonly hint = input<string>('');
  /** When set, offers an empty option meaning "inherit", with this wording. */
  readonly inheritLabel = input<string | null>(null);
  readonly disabled = input(false);
  /** The chosen zone, or `''` for the inherit option. */
  readonly changed = output<string>();

  private readonly filterInput = viewChild<ElementRef<HTMLInputElement>>('filterInput');
  private readonly filter = signal('');
  private readonly zones = this.communityTime.availableZones();

  readonly visibleZones = computed(() => {
    const query = normalize(this.filter());
    if (!query) return this.zones;

    const matched = this.zones.filter((zone) => normalize(zone).includes(query));
    // The selected option has to stay in the list or `mat-select` has nothing
    // to render its own value from, and the field goes blank mid-search.
    const current = this.value();
    if (current && !matched.includes(current)) return [current, ...matched];
    return matched;
  });

  onOpenedChange(opened: boolean): void {
    this.filter.set('');
    if (!opened) return;
    // Focused after the panel has actually rendered; `mat-select` moves focus
    // to the active option on open and would take it straight back.
    setTimeout(() => {
      const input = this.filterInput()?.nativeElement;
      if (input) {
        input.value = '';
        input.focus();
      }
    });
  }

  onFilter(event: Event): void {
    this.filter.set((event.target as HTMLInputElement).value);
  }

  /**
   * Keeps typing in the box out of `mat-select`'s own type-ahead, which would
   * otherwise read every letter as a jump-to-option and move the selection
   * while the search is still being typed. Navigation keys are let through so
   * the list can still be driven from the keyboard.
   */
  onFilterKeydown(event: KeyboardEvent): void {
    const navigation = ['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'Tab'];
    if (!navigation.includes(event.key)) event.stopPropagation();
  }
}

/** Case-folded, with the separators that nobody types flattened to spaces. */
function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/[_/]+/g, ' ');
}
