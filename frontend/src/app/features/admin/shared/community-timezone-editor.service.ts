import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { Observable, of, switchMap } from 'rxjs';
import {
  CommunityTimeService,
  type CommunityTimeZone,
  type ExistingEventsMode,
} from '../../../core/services/community-time.service';
import {
  TimeZoneShiftDialogComponent,
  type TimeZoneShiftDialogData,
} from './timezone-shift-dialog.component';

/**
 * Changing the community's zone, preview and confirmation included (v2-98).
 *
 * Shared because the zone is now editable from two screens — Site Settings,
 * where it sits with the rest of the community's configuration, and Admin →
 * Cities, where an admin reading a list of per-city overrides needs to see and
 * change the thing they all inherit from (Rob, 2026-12-13). Two copies of a
 * confirm-then-write flow is how one of them ends up skipping the confirm.
 *
 * Resolves to `null` when the admin cancels, so a caller can put its own
 * control back.
 */
@Injectable({ providedIn: 'root' })
export class CommunityTimeZoneEditor {
  private readonly dialog = inject(MatDialog);
  private readonly communityTime = inject(CommunityTimeService);

  change(timezone: string): Observable<CommunityTimeZone | null> {
    // The preview is fetched before the write, not after: once `keep_instant`
    // has left the stored moments alone there is no record of what the
    // wall-clocks were, so the choice cannot be revisited later.
    return this.communityTime.impact(timezone).pipe(
      switchMap((impact) => {
        if (impact.affected === 0) return this.communityTime.set(timezone);

        return this.dialog
          .open(TimeZoneShiftDialogComponent, {
            data: { scopeLabel: 'community', impact } satisfies TimeZoneShiftDialogData,
            width: '560px',
            maxWidth: '95vw',
          })
          .afterClosed()
          .pipe(
            switchMap((mode?: ExistingEventsMode | null) =>
              mode ? this.communityTime.set(timezone, mode) : of(null),
            ),
          );
      }),
    );
  }
}
