import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { FormControl, ReactiveFormsModule } from '@angular/forms';

export interface ConfirmDialogData {
  title: string;
  message: string;
  confirmLabel?: string;
  confirmColor?: 'primary' | 'warn' | 'accent';
  /**
   * Hides Cancel, leaving a single acknowledging button.
   *
   * For telling somebody something rather than asking them. A refusal they can
   * do nothing about should not offer a choice between two buttons that both
   * close the dialog -- and a snackbar is too easy to miss for something that
   * stopped an action, which is what prompted this (Rob, 2026-10-03).
   */
  acknowledgeOnly?: boolean;
  /**
   * Label for the dismissing button, when "Cancel" would be ambiguous.
   *
   * On a dialog that cancels an event, "Cancel" can be read as either "cancel
   * the event" or "never mind" -- so name the button for what it does ("Keep
   * the event") rather than for the fact that it closes the dialog.
   */
  dismissLabel?: string;
  /**
   * Adds an optional free-text field, collected only if the action is
   * confirmed.
   *
   * The dialog then closes with `{ value }` on confirm and `undefined` on
   * dismiss, so an empty answer stays distinguishable from a refusal.
   * `window.prompt` cannot express that difference -- it returns `null` for
   * Cancel and `''` for OK-with-nothing-typed -- and collapsing the two
   * cancelled a live event that its organiser was trying not to cancel
   * (Rob, 2026-12-11).
   */
  input?: { label: string; placeholder?: string };
}

/** What `afterClosed()` carries when `input` was configured. */
export interface ConfirmDialogResult {
  value: string;
}

@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  imports: [
    MatDialogModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    ReactiveFormsModule,
  ],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <mat-dialog-content>
      <p>{{ data.message }}</p>
      @if (data.input) {
        <mat-form-field appearance="outline" class="reason-field">
          <mat-label>{{ data.input.label }}</mat-label>
          <textarea
            matInput
            rows="2"
            [formControl]="reason"
            [placeholder]="data.input.placeholder ?? ''"
          ></textarea>
        </mat-form-field>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      @if (!data.acknowledgeOnly) {
        <button mat-button mat-dialog-close>{{ data.dismissLabel ?? 'Cancel' }}</button>
      }
      <button mat-raised-button [color]="data.confirmColor ?? 'primary'" (click)="confirm()">
        {{ data.confirmLabel ?? (data.acknowledgeOnly ? 'OK' : 'Confirm') }}
      </button>
    </mat-dialog-actions>
  `,
  styles: [
    `
      .reason-field {
        width: 100%;
        margin-top: 8px;
      }
    `,
  ],
})
export class ConfirmDialogComponent {
  readonly data = inject<ConfirmDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject(MatDialogRef<ConfirmDialogComponent>);

  readonly reason = new FormControl('', { nonNullable: true });

  confirm(): void {
    // Only the input form closes with an object: every existing caller still
    // receives `true`, which is what their `if (!result) return` reads.
    this.ref.close(this.data.input ? { value: this.reason.value } : true);
  }
}
