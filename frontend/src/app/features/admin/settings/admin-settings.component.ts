import { Component, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import { DemoService } from '../../../core/services/demo.service';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import {
  TimeZoneShiftDialogComponent,
  type TimeZoneShiftDialogData,
} from '../shared/timezone-shift-dialog.component';
import { AppConfigService, BrandImageSlot } from '../../../core/services/app-config.service';
import { BrandConfigService } from '../../../core/services/brand-config.service';
import { AvatarsService, Avatar } from '../../../core/services/avatars.service';
import { stripLogoBackground } from '../../../shared/utils/strip-logo-background';
import { buildImagePrompt } from './image-prompt';
import {
  CommunityTimeService,
  CommunityTimeZone,
  type ExistingEventsMode,
} from '../../../core/services/community-time.service';

const WEEKDAYS = [
  { value: '0', label: 'Sunday' },
  { value: '1', label: 'Monday' },
  { value: '2', label: 'Tuesday' },
  { value: '3', label: 'Wednesday' },
  { value: '4', label: 'Thursday' },
  { value: '5', label: 'Friday' },
  { value: '6', label: 'Saturday' },
];

@Component({
  selector: 'app-admin-settings',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    RouterLink,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatSlideToggleModule,
    MatSnackBarModule,
    MatDialogModule,
  ],
  template: `
    <div class="settings-admin-container">
      <h2 class="page-title">Site Settings</h2>

      <!-- Demo communities only (v2-14). The owner's counterpart to the expiry
           sweep: without it, somebody finished with their demo has no way to
           say so, their data sits for the rest of the week, and their slot
           stays spent against the per-IP cap so they cannot start a fresh
           one. -->
      @if (brandConfigService.isDemo()) {
        <mat-card class="demo-card">
          <mat-card-header>
            <mat-card-title>This demo community</mat-card-title>
          </mat-card-header>
          <mat-card-content>
            <p>
              It is deleted automatically
              @if (demoExpiresLabel(); as expires) {
                on <strong>{{ expires }}</strong>.
              } @else {
                within a week.
              }
              Deleting it now removes everything in it immediately and frees the slot so you can
              start another.
            </p>
            <button mat-stroked-button class="demo-delete" (click)="deleteDemo()" [disabled]="deletingDemo()">
              @if (deletingDemo()) {
                <mat-spinner diameter="18" />
              } @else {
                Delete this demo now
              }
            </button>
          </mat-card-content>
        </mat-card>
      }

      @if (loading()) {
        <div class="center"><mat-spinner /></div>
      } @else {
        <mat-card>
          <mat-card-header>
            <mat-card-title>Branding</mat-card-title>
          </mat-card-header>
          <mat-card-content>
            <form [formGroup]="form">
              <mat-form-field appearance="outline" class="full-width" subscriptSizing="dynamic">
                <mat-label>App name</mat-label>
                <input matInput formControlName="brandName" />
                <mat-hint>
                  Shown in the nav, footer and browser tab title, and in every email this
                  community sends.
                </mat-hint>
              </mat-form-field>

              <mat-form-field appearance="outline" class="full-width" subscriptSizing="dynamic">
                <mat-label>Tagline</mat-label>
                <input matInput formControlName="brandTagline" />
                <mat-hint>Shown on the login page and in the footer.</mat-hint>
              </mat-form-field>

              <div class="appearance-link">
                <div>
                  <strong>Colours</strong>
                  <p>
                    Palettes, per-colour fine-tuning and a live preview now live on their own
                    screen, with readability checked as you go.
                  </p>
                </div>
                <a mat-stroked-button routerLink="/admin/appearance">
                  <mat-icon>palette</mat-icon>
                  Appearance
                </a>
              </div>
            </form>

            <div class="brand-images">
              <h3 class="images-title">Images</h3>

              <div class="image-row">
                <div class="image-preview logo-preview">
                  <img [src]="brandConfigService.logoSrc()" alt="Logo preview" />
                </div>
                <div class="image-controls">
                  <div class="image-label">Logo <span>— nav bar &amp; footer wordmark</span></div>
                  <div class="image-actions">
                    <button
                      mat-stroked-button
                      type="button"
                      (click)="logoInput.click()"
                      [disabled]="uploadingSlot() === 'logo'"
                    >
                      <mat-icon>upload</mat-icon>
                      {{ uploadingSlot() === 'logo' ? 'Uploading…' : 'Upload' }}
                    </button>
                    @if (brandConfigService.brand().logoUrl) {
                      <button
                        mat-button
                        type="button"
                        (click)="resetImage('logo')"
                        [disabled]="uploadingSlot() === 'logo'"
                      >
                        Reset
                      </button>
                    }
                    <input
                      #logoInput
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      hidden
                      (change)="onImageSelected('logo', $event)"
                    />
                  </div>
                </div>
              </div>

              <div class="image-row">
                <div class="image-preview splash-preview">
                  <img [src]="brandConfigService.splashSrc()" alt="Splash preview" />
                </div>
                <div class="image-controls">
                  <div class="image-label">Splash <span>— login page hero image</span></div>
                  <div class="image-actions">
                    <button
                      mat-stroked-button
                      type="button"
                      (click)="splashInput.click()"
                      [disabled]="uploadingSlot() === 'splash'"
                    >
                      <mat-icon>upload</mat-icon>
                      {{ uploadingSlot() === 'splash' ? 'Uploading…' : 'Upload' }}
                    </button>
                    @if (brandConfigService.brand().splashUrl) {
                      <button
                        mat-button
                        type="button"
                        (click)="resetImage('splash')"
                        [disabled]="uploadingSlot() === 'splash'"
                      >
                        Reset
                      </button>
                    }
                    <input
                      #splashInput
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      hidden
                      (change)="onImageSelected('splash', $event)"
                    />
                  </div>
                </div>
              </div>

              <div class="image-row">
                <div class="image-preview icon-preview">
                  <img [src]="brandConfigService.iconSrc()" alt="Icon preview" />
                </div>
                <div class="image-controls">
                  <div class="image-label">Icon <span>— favicon &amp; small app marks</span></div>
                  <div class="image-actions">
                    <button
                      mat-stroked-button
                      type="button"
                      (click)="iconInput.click()"
                      [disabled]="uploadingSlot() === 'icon'"
                    >
                      <mat-icon>upload</mat-icon>
                      {{ uploadingSlot() === 'icon' ? 'Uploading…' : 'Upload' }}
                    </button>
                    @if (brandConfigService.brand().iconUrl) {
                      <button
                        mat-button
                        type="button"
                        (click)="resetImage('icon')"
                        [disabled]="uploadingSlot() === 'icon'"
                      >
                        Reset
                      </button>
                    }
                    <input
                      #iconInput
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      hidden
                      (change)="onImageSelected('icon', $event)"
                    />
                  </div>
                </div>
              </div>

              <div class="image-row">
                <div class="image-preview splash-preview">
                  @if (brandConfigService.brand().errorUrl) {
                    <img [src]="brandConfigService.brand().errorUrl" alt="Error backdrop preview" />
                  } @else {
                    <span class="no-image-hint">Brand colours</span>
                  }
                </div>
                <div class="image-controls">
                  <div class="image-label">
                    Error Page Backdrop
                    <span>— behind every error page (your brand colours if none)</span>
                  </div>
                  <div class="image-actions">
                    <button
                      mat-stroked-button
                      type="button"
                      (click)="errorInput.click()"
                      [disabled]="uploadingSlot() === 'error'"
                    >
                      <mat-icon>upload</mat-icon>
                      {{ uploadingSlot() === 'error' ? 'Uploading…' : 'Upload' }}
                    </button>
                    @if (brandConfigService.brand().errorUrl) {
                      <button
                        mat-button
                        type="button"
                        (click)="resetImage('error')"
                        [disabled]="uploadingSlot() === 'error'"
                      >
                        Remove
                      </button>
                    }
                    <input
                      #errorInput
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      hidden
                      (change)="onImageSelected('error', $event)"
                    />
                  </div>
                </div>
              </div>

              <div class="image-row">
                <div class="image-preview splash-preview">
                  @if (brandConfigService.brand().storyUrl) {
                    <img [src]="brandConfigService.brand().storyUrl" alt="Story image preview" />
                  } @else {
                    <span class="no-image-hint">None</span>
                  }
                </div>
                <div class="image-controls">
                  <div class="image-label">
                    Story Brand Image <span>— home page "Our Story" section (hidden if none)</span>
                  </div>
                  <div class="image-actions">
                    <button
                      mat-stroked-button
                      type="button"
                      (click)="storyInput.click()"
                      [disabled]="uploadingSlot() === 'story'"
                    >
                      <mat-icon>upload</mat-icon>
                      {{ uploadingSlot() === 'story' ? 'Uploading…' : 'Upload' }}
                    </button>
                    @if (brandConfigService.brand().storyUrl) {
                      <button
                        mat-button
                        type="button"
                        (click)="resetImage('story')"
                        [disabled]="uploadingSlot() === 'story'"
                      >
                        Remove
                      </button>
                    }
                    <input
                      #storyInput
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      hidden
                      (change)="onImageSelected('story', $event)"
                    />
                  </div>
                </div>
              </div>

              <div class="image-row">
                <div class="image-preview splash-preview">
                  @if (brandConfigService.brand().heroUrl) {
                    <img [src]="brandConfigService.brand().heroUrl" alt="Hero image preview" />
                  } @else {
                    <span class="no-image-hint">None</span>
                  }
                </div>
                <div class="image-controls">
                  <div class="image-label">
                    Hero Background
                    <span>— behind the home page welcome (plain background if none)</span>
                  </div>
                  <div class="image-actions">
                    <button
                      mat-stroked-button
                      type="button"
                      (click)="heroInput.click()"
                      [disabled]="uploadingSlot() === 'hero'"
                    >
                      <mat-icon>upload</mat-icon>
                      {{ uploadingSlot() === 'hero' ? 'Uploading…' : 'Upload' }}
                    </button>
                    @if (brandConfigService.brand().heroUrl) {
                      <button
                        mat-button
                        type="button"
                        (click)="resetImage('hero')"
                        [disabled]="uploadingSlot() === 'hero'"
                      >
                        Remove
                      </button>
                    }
                    <input
                      #heroInput
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      hidden
                      (change)="onImageSelected('hero', $event)"
                    />
                  </div>
                  <p class="image-note">
                    A wide photograph works best. Your page colours are laid over it so the text
                    stays readable, so a busy or very bright image is fine.
                  </p>
                </div>
              </div>

              <div class="image-row">
                <div class="image-preview footer-preview">
                  @if (emailFooterUrl()) {
                    <img [src]="emailFooterUrl()" alt="Email footer preview" />
                  } @else {
                    <span class="no-image-hint">None</span>
                  }
                </div>
                <div class="image-controls">
                  <div class="image-label">
                    Email Footer
                    <span>— the band at the bottom of every email we send</span>
                  </div>
                  <div class="image-actions">
                    <button
                      mat-stroked-button
                      type="button"
                      (click)="emailFooterInput.click()"
                      [disabled]="uploadingSlot() === 'emailFooter'"
                    >
                      <mat-icon>upload</mat-icon>
                      {{ uploadingSlot() === 'emailFooter' ? 'Uploading…' : 'Upload' }}
                    </button>
                    @if (emailFooterUrl()) {
                      <button
                        mat-button
                        type="button"
                        (click)="resetImage('emailFooter')"
                        [disabled]="uploadingSlot() === 'emailFooter'"
                      >
                        Remove
                      </button>
                    }
                    <input
                      #emailFooterInput
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      hidden
                      (change)="onImageSelected('emailFooter', $event)"
                    />
                  </div>
                  <p class="image-note">
                    A wide banner, around 1200 pixels across. It is sent at 600 pixels wide and
                    scales down on a phone, so anything wider than it is tall works. Mail clients
                    will not load it until the reader allows images, so keep anything that has to
                    be read out of the graphic — nothing here replaces the text above it.
                  </p>
                </div>
              </div>

              <div class="image-prompt">
                <button mat-button type="button" (click)="promptOpen.set(!promptOpen())">
                  <mat-icon>{{ promptOpen() ? 'expand_less' : 'expand_more' }}</mat-icon>
                  Don't have these? Ask an assistant to make them
                </button>
                @if (promptOpen()) {
                  <p class="muted">
                    Copy this into ChatGPT or Claude. It already names your community, your
                    tagline and your three brand colours, so the set comes back matching what
                    you have. Download each image and upload it above.
                  </p>
                  <pre class="prompt">{{ imagePrompt() }}</pre>
                  <button mat-stroked-button type="button" (click)="copyImagePrompt()">
                    <mat-icon>content_copy</mat-icon>
                    Copy prompt
                  </button>
                }
              </div>

              <p class="cadence-hint">
                Uploads apply immediately (max 5&nbsp;MB; PNG, JPEG, WebP, or GIF). The installed-PWA
                icon comes from a static manifest and still needs a file swap + rebuild to change.
              </p>
            </div>
          </mat-card-content>
        </mat-card>

        <mat-card>
          <mat-card-header>
            <mat-card-title>Avatars</mat-card-title>
          </mat-card-header>
          <mat-card-content>
            <p class="cadence-hint">
              Preset profile pictures members can choose from. Upload your own set (max 5&nbsp;MB;
              PNG, JPEG, WebP, or GIF). Removing one doesn't affect members who already picked it
              until they choose another.
            </p>
            <div class="avatar-admin-grid">
              @for (avatar of avatars(); track avatar.id) {
                <div class="avatar-admin-tile">
                  <img [src]="avatar.path" [alt]="avatar.label" />
                  <button
                    mat-icon-button
                    class="avatar-delete"
                    type="button"
                    [attr.aria-label]="'Remove ' + avatar.label"
                    (click)="deleteAvatar(avatar)"
                  >
                    <mat-icon>close</mat-icon>
                  </button>
                </div>
              } @empty {
                <p class="avatar-empty">
                  No avatars yet — upload some for members to choose from.
                </p>
              }
            </div>
            <button
              mat-stroked-button
              type="button"
              (click)="avatarInput.click()"
              [disabled]="uploadingAvatar()"
            >
              <mat-icon>upload</mat-icon>
              {{ uploadingAvatar() ? 'Uploading…' : 'Add avatar' }}
            </button>
            <input
              #avatarInput
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              hidden
              (change)="onAvatarSelected($event)"
            />
          </mat-card-content>
        </mat-card>

        <mat-card>
          <mat-card-header>
            <mat-card-title>Location Privacy</mat-card-title>
          </mat-card-header>
          <mat-card-content>
            <form [formGroup]="form">
              <mat-form-field appearance="outline" class="full-width" subscriptSizing="dynamic">
                <mat-label>Default for new locations</mat-label>
                <mat-select formControlName="locationPrivacyDefault">
                  <mat-option value="public">Public — address always visible</mat-option>
                  <mat-option value="private">Private — hidden until RSVP</mat-option>
                </mat-select>
                <mat-hint>
                  Applies only when a location is created — each location's privacy can still be
                  overridden individually from its edit form.
                </mat-hint>
              </mat-form-field>
            </form>
          </mat-card-content>
        </mat-card>

        <mat-card>
          <mat-card-header>
            <mat-card-title>New Event Default</mat-card-title>
          </mat-card-header>
          <mat-card-content>
            <form [formGroup]="form" class="cadence-form">
              <mat-form-field appearance="outline" subscriptSizing="dynamic">
                <mat-label>Day of week</mat-label>
                <mat-select formControlName="eventCadenceWeekday">
                  @for (day of weekdays; track day.value) {
                    <mat-option [value]="day.value">{{ day.label }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline" subscriptSizing="dynamic">
                <mat-label>Time</mat-label>
                <input matInput type="time" formControlName="eventCadenceTime" />
              </mat-form-field>
            </form>
            <p class="cadence-hint">
              New events default to the next occurrence of this day/time. Only a fixed weekly
              cadence is supported today — a monthly ("2nd Saturday") pattern isn't built yet.
            </p>
          </mat-card-content>
        </mat-card>

        <mat-card>
          <mat-card-header>
            <mat-card-title>Time Zone</mat-card-title>
          </mat-card-header>
          <mat-card-content>
            <mat-form-field appearance="outline" class="full-width" subscriptSizing="dynamic">
              <mat-label>Community time zone</mat-label>
              <mat-select
                [formControl]="zoneControl"
                (selectionChange)="saveTimeZone($event.value)"
              >
                @for (zone of zoneOptions; track zone) {
                  <mat-option [value]="zone">{{ zone }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <p class="cadence-hint">
              @if (communityZone(); as z) {
                Event times are entered and shown in this zone
                @if (z.label) {
                  (currently <strong>{{ z.label }}</strong>)
                }
                — not in each member's own, so a member travelling still sees the
                {{ brandConfigService.dinnerSingular().toLowerCase() }}'s local time.
              }
            </p>
            <p class="cadence-hint">
              If any {{ brandConfigService.dinnerPlural().toLowerCase() }} are already scheduled,
              changing this asks what should happen to them: keep the times as typed, or keep the
              exact moments and let the shown times change. Events that have already started are
              never touched.
            </p>
            <p class="cadence-hint">
              A city can override this under <strong>Admin → Cities</strong>, for a community
              spanning more than one zone.
            </p>
          </mat-card-content>
        </mat-card>

        <mat-card>
          <mat-card-header>
            <mat-card-title>Home Page</mat-card-title>
          </mat-card-header>
          <mat-card-content>
            <form [formGroup]="form">
              <mat-slide-toggle formControlName="showStats" color="primary">
                Show the stats bar (members / {{ brandConfigService.dinnerPluralLower() }} /
                {{ brandConfigService.locationPluralLower() }})
              </mat-slide-toggle>
            </form>
            <p class="cadence-hint">
              Turn off to hide the counts strip on the home page. Edit the hero text and "Our
              Story" copy under <strong>Admin → Content &amp; Legal</strong>.
            </p>
          </mat-card-content>
        </mat-card>

        <mat-card>
          <mat-card-header>
            <mat-card-title>Terminology</mat-card-title>
          </mat-card-header>
          <mat-card-content>
            <p class="cadence-hint terms-intro">
              Rename the core concepts to fit your group. Enter the words as they should appear in
              headings and buttons — they're lowercased automatically where they appear mid-sentence.
            </p>
            <form [formGroup]="form">
              <div class="term-row">
                <mat-form-field appearance="outline" subscriptSizing="dynamic">
                  <mat-label>Venue (singular)</mat-label>
                  <input matInput formControlName="termLocationSingular" placeholder="Location" />
                </mat-form-field>
                <mat-form-field appearance="outline" subscriptSizing="dynamic">
                  <mat-label>Venue (plural)</mat-label>
                  <input matInput formControlName="termLocationPlural" placeholder="Locations" />
                </mat-form-field>
              </div>
              <div class="term-row">
                <mat-form-field appearance="outline" subscriptSizing="dynamic">
                  <mat-label>Gathering (singular)</mat-label>
                  <input matInput formControlName="termDinnerSingular" placeholder="Event" />
                </mat-form-field>
                <mat-form-field appearance="outline" subscriptSizing="dynamic">
                  <mat-label>Gathering (plural)</mat-label>
                  <input matInput formControlName="termDinnerPlural" placeholder="Events" />
                </mat-form-field>
              </div>
              <mat-form-field appearance="outline" class="full-width" subscriptSizing="dynamic">
                <mat-label>Points label</mat-label>
                <input matInput formControlName="termPoints" placeholder="Points" />
                <mat-hint>Appears as "{{ form.controls.termPoints.value }} Leaderboard", etc.</mat-hint>
              </mat-form-field>
            </form>
          </mat-card-content>
        </mat-card>

        <mat-card>
          <mat-card-header>
            <mat-card-title>Contact Addresses</mat-card-title>
          </mat-card-header>
          <mat-card-content>
            <p class="cadence-hint terms-intro">
              The addresses this community puts on the mail and calendar entries it sends. Leave
              any of them blank to use the deployment default — nothing breaks if you never
              touch this page.
            </p>
            <form [formGroup]="form">
              <mat-form-field appearance="outline" class="full-width" subscriptSizing="dynamic">
                <mat-label>Mail domain</mat-label>
                <input matInput formControlName="mailDomain" placeholder="example.com" />
                <mat-hint>
                  Set this only if your community receives mail on its own domain. It is not
                  assumed from your web address: a subdomain usually has no mail records, so
                  anything sent there would bounce silently.
                </mat-hint>
              </mat-form-field>
              <mat-form-field appearance="outline" class="full-width" subscriptSizing="dynamic">
                <mat-label>Support / reply-to address</mat-label>
                <input matInput formControlName="contactSupportEmail" type="email" />
                <mat-hint>Shown to members on calendar entries. Blank derives hello&#64;your mail domain.</mat-hint>
                <mat-error>Enter a valid email address</mat-error>
              </mat-form-field>
              <mat-form-field appearance="outline" class="full-width" subscriptSizing="dynamic">
                <mat-label>Calendar feed organizer</mat-label>
                <input matInput formControlName="contactCalendarEmail" type="email" />
                <mat-hint>Blank derives calendar&#64;your mail domain.</mat-hint>
                <mat-error>Enter a valid email address</mat-error>
              </mat-form-field>
              <mat-form-field appearance="outline" class="full-width" subscriptSizing="dynamic">
                <mat-label>Event invite organizer</mat-label>
                <input matInput formControlName="contactEventEmail" type="email" />
                <mat-hint>Blank derives noreply&#64;your mail domain.</mat-hint>
                <mat-error>Enter a valid email address</mat-error>
              </mat-form-field>
            </form>
          </mat-card-content>
        </mat-card>

        <mat-card>
          <mat-card-header>
            <mat-card-title>Features</mat-card-title>
          </mat-card-header>
          <mat-card-content>
            <p class="cadence-hint terms-intro">
              Turn features off to hide them for this site. A disabled feature's nav item disappears
              and its page shows a "not available" notice — the change applies immediately.
            </p>
            <form [formGroup]="form" class="feature-toggles">
              <mat-slide-toggle formControlName="featureRatings" color="primary">
                Ratings <span class="toggle-sub">— Rate Visits, the rating queue, and venue ratings</span>
              </mat-slide-toggle>
              <mat-slide-toggle
                formControlName="featureRatingsResidences"
                color="primary"
                [disabled]="!form.controls.featureRatings.value"
              >
                Ratings on residences
                <span class="toggle-sub">— allow rating {{ brandConfigService.locationPluralLower() }} marked as a residence</span>
              </mat-slide-toggle>
              <mat-slide-toggle formControlName="featureLeaderboard" color="primary">
                Leaderboard <span class="toggle-sub">— the {{ brandConfigService.points() }} ranking page</span>
              </mat-slide-toggle>
              <mat-slide-toggle formControlName="featureMerch" color="primary">
                Merch <span class="toggle-sub">— the merch store page</span>
              </mat-slide-toggle>
              <mat-slide-toggle formControlName="featureMembers" color="primary">
                Members directory <span class="toggle-sub">— the browsable member list</span>
              </mat-slide-toggle>
              <mat-slide-toggle formControlName="featureRequireMembership" color="primary">
                Require membership fee
                <span class="toggle-sub"
                  >— members get one free {{ brandConfigService.dinnerSingularLower() }}, then need an
                  active membership to RSVP Going. Set membership status per member on the Members
                  page.</span
                >
              </mat-slide-toggle>
            </form>
          </mat-card-content>
        </mat-card>

        <button
          mat-raised-button
          color="primary"
          (click)="save()"
          [disabled]="saving() || form.invalid"
        >
          <mat-icon>save</mat-icon> {{ saving() ? 'Saving…' : 'Save' }}
        </button>
      }
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [
    `
      .settings-admin-container {
        max-width: 640px;
        margin: 0 auto;
        padding: 16px;
        display: flex;
        flex-direction: column;
        gap: 20px;
      }
      .page-title {
        margin: 0;
        color: var(--ce-chrome);
      }
      .full-width {
        width: 100%;
        margin-bottom: 12px;
      }
      .appearance-link {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        padding: 14px;
        border: 1px solid var(--ce-surface-variant);
        border-radius: 10px;
        margin-bottom: 8px;

        p {
          margin: 4px 0 0;
          color: var(--ce-text-muted);
          font-size: 0.85rem;
          max-width: 46ch;
        }
      }
      .avatar-admin-grid {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        margin: 8px 0 16px;
      }
      .avatar-admin-tile {
        position: relative;
        width: 64px;
        height: 64px;
        img {
          width: 64px;
          height: 64px;
          border-radius: 50%;
          object-fit: cover;
          border: 2px solid #ddd;
        }
      }
      .avatar-admin-tile .avatar-delete {
        position: absolute;
        top: -8px;
        right: -8px;
        width: 24px;
        height: 24px;
        line-height: 24px;
        background: #fff;
        border: 1px solid #ddd;
        border-radius: 50%;
        mat-icon {
          font-size: 16px;
          width: 16px;
          height: 16px;
          line-height: 16px;
        }
      }
      .avatar-empty {
        color: var(--ce-chrome-soft);
        font-size: 0.9rem;
        margin: 4px 0;
      }
      .no-image-hint {
        color: #999;
        font-size: 0.8rem;
      }
      .cadence-form {
        display: flex;
        gap: 16px;
        flex-wrap: wrap;
        mat-form-field {
          flex: 1;
          min-width: 160px;
        }
      }
      .cadence-hint {
        margin: 8px 0 0;
        font-size: 0.78rem;
        color: #888;
      }
      .terms-intro {
        margin: 0 0 20px;
      }
      .feature-toggles {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
      .toggle-sub {
        font-weight: 400;
        color: #999;
        font-size: 0.82rem;
      }
      .term-row {
        display: flex;
        gap: 16px;
        flex-wrap: wrap;
        margin-bottom: 16px;
        mat-form-field {
          flex: 1;
          min-width: 200px;
        }
      }
      .brand-images {
        margin-top: 20px;
        padding-top: 16px;
        border-top: 1px solid rgba(0, 0, 0, 0.08);
      }
      .images-title {
        margin: 0 0 12px;
        font-size: 0.95rem;
        font-weight: 600;
        color: var(--ce-chrome);
      }
      .image-row {
        display: flex;
        align-items: center;
        gap: 16px;
        padding: 10px 0;
        &:not(:last-of-type) {
          border-bottom: 1px solid rgba(0, 0, 0, 0.05);
        }
      }
      .image-preview {
        flex: 0 0 auto;
        display: flex;
        align-items: center;
        justify-content: center;
        background:
          repeating-conic-gradient(#eee 0% 25%, #fff 0% 50%) 50% / 16px 16px;
        border: 1px solid #ddd;
        border-radius: 6px;
        overflow: hidden;
        img {
          display: block;
          object-fit: contain;
        }
      }
      .logo-preview {
        width: 120px;
        height: 48px;
        img {
          max-width: 112px;
          max-height: 40px;
        }
      }
      .splash-preview {
        width: 120px;
        height: 68px;
        img {
          max-width: 100%;
          max-height: 100%;
        }
      }
      /* Wide and short, roughly the 3:1 of a footer banner, so the preview
         shows the shape the email will render rather than letterboxing it. */
      .footer-preview {
        width: 120px;
        height: 40px;
        img {
          max-width: 100%;
          max-height: 100%;
        }
      }
      .icon-preview {
        width: 56px;
        height: 56px;
        img {
          max-width: 48px;
          max-height: 48px;
        }
      }
      .image-controls {
        flex: 1;
        min-width: 0;
      }
      .image-label {
        font-weight: 500;
        color: var(--ce-text);
        margin-bottom: 6px;
        span {
          font-weight: 400;
          color: #999;
          font-size: 0.82rem;
        }
      }
      .image-actions {
        display: flex;
        align-items: center;
        gap: 4px;
        flex-wrap: wrap;
      }
      /*
       * Belongs inside .image-controls, never as a sibling of it. The row is a
       * row-direction flex container and .image-controls carries min-width: 0,
       * so a third item squeezed the label to one word per line and overlapped
       * the note across it (Rob, on stage, 2026-11-03).
       */
      .image-note {
        margin: 6px 0 0;
        font-size: 0.82rem;
        line-height: 1.4;
        color: var(--ce-text-muted);
      }
      .image-prompt {
        margin-top: 12px;
        .muted {
          margin: 4px 0 10px;
          font-size: 0.85rem;
          line-height: 1.5;
          color: var(--ce-text-muted);
        }
      }
      .prompt {
        background: var(--ce-surface-variant);
        border-radius: 8px;
        padding: 12px;
        font-size: 0.75rem;
        line-height: 1.5;
        white-space: pre-wrap;
        word-break: break-word;
        max-height: 260px;
        overflow-y: auto;
        margin: 0 0 12px;
        color: var(--ce-text);
      }
      .center {
        display: flex;
        justify-content: center;
        padding: 48px;
      }
    `,
  ],
})
export class AdminSettingsComponent implements OnInit {
  private readonly appConfigService = inject(AppConfigService);
  readonly brandConfigService = inject(BrandConfigService);
  private readonly avatarsService = inject(AvatarsService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly demoService = inject(DemoService);
  private readonly communityTimeService = inject(CommunityTimeService);
  private readonly dialog = inject(MatDialog);

  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly deletingDemo = signal(false);
  readonly uploadingSlot = signal<BrandImageSlot | null>(null);
  readonly avatars = signal<Avatar[]>([]);
  readonly uploadingAvatar = signal(false);
  readonly weekdays = WEEKDAYS;
  /**
   * This community's email footer graphic, as a stored path or '' for none.
   *
   * Held here rather than on `brandConfigService.brand()` like the other image
   * slots: no page renders this one, so putting it on the public branding
   * payload would ship an extra field to every unauthenticated visitor to
   * drive one preview on one admin screen. Kept in step by hand on upload and
   * reset, which is why both handlers special-case the slot.
   */
  readonly emailFooterUrl = signal('');

  readonly promptOpen = signal(false);

  /**
   * The copyable prompt for generating this community's brand images.
   *
   * Computed rather than a constant because it interpolates the community's
   * live name, tagline and seed colours -- an admin who changes a colour and
   * copies the prompt should get the colour they can see on this screen.
   */
  readonly imagePrompt = computed(() => {
    const brand = this.brandConfigService.brand();
    return buildImagePrompt({
      name: brand.name,
      tagline: brand.tagline,
      colorPrimary: brand.colorPrimary,
      colorAccent: brand.colorAccent,
      colorBackground: brand.colorBackground,
      dinnerPluralLower: this.brandConfigService.dinnerPluralLower(),
    });
  });

  /** Mirrors admin-appearance's copyPrompt, including why a failure is spoken. */
  async copyImagePrompt(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.imagePrompt());
      this.snackBar.open('Prompt copied', 'OK', { duration: 2500 });
    } catch {
      // Clipboard access is refused in plenty of ordinary situations (an
      // insecure origin, a permissions policy). The prompt is on screen and
      // selectable, so say that rather than failing silently.
      this.snackBar.open('Could not copy — select the text and copy it manually', 'OK', {
        duration: 5000,
      });
    }
  }

  /** The date this demo goes, for the card above. See BrandConfigService. */
  readonly demoExpiresLabel = computed<string | null>(() => {
    const iso = this.brandConfigService.demoExpiresAt();
    if (!iso) return null;
    const when = new Date(iso);
    if (Number.isNaN(when.getTime())) return null;
    return when.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  });

  /**
   * Deletes this demo and sends the visitor back to the marketing site.
   *
   * Navigating away is not optional tidying: the community serving this page
   * has just ceased to exist, so every subsequent request from it would 404
   * with TENANT_NOT_FOUND. The root tenant's host is the only place left to go.
   */
  deleteDemo(): void {
    if (!confirm('Delete this demo and everything in it? This cannot be undone.')) return;
    this.deletingDemo.set(true);
    this.demoService.deleteOwnDemo().subscribe({
      next: () => {
        window.location.href = this.brandConfigService.appUrl() || '/';
      },
      error: () => {
        this.deletingDemo.set(false);
        this.snackBar.open('Could not delete this demo. Please try again.', 'Dismiss', {
          duration: 6000,
        });
      },
    });
  }

  /** The community's stored zone, or null until the first load returns. */
  readonly communityZone = signal<CommunityTimeZone | null>(null);
  readonly savingZone = signal(false);
  /**
   * The picker's own value, so that cancelling the confirmation dialog can put
   * it back. A one-way `[value]` could not: the control already holds the new
   * zone, so re-binding the old string it never saw is a no-op and the select
   * goes on showing a zone that was never saved.
   */
  readonly zoneControl = new FormControl<string | null>(null);
  /** Read once: the browser's zone table does not change while the page is open. */
  readonly zoneOptions = this.communityTimeService.availableZones();

  readonly form = this.fb.group({
    // Must match SITE_SETTING_DEFAULTS.brand_name on the API. When these
    // disagree, the form shows one name while the app uses another -- and
    // saving writes the form's, so the screen for fixing branding is the screen
    // that reintroduces it.
    brandName: this.fb.control('CommunityEvents'),
    brandTagline: this.fb.control('Good food. Great company.'),
    locationPrivacyDefault: this.fb.control<'public' | 'private'>('public'),
    eventCadenceWeekday: this.fb.control('2'),
    eventCadenceTime: this.fb.control('18:30'),
    showStats: this.fb.control(true),
    termLocationSingular: this.fb.control('Location', [Validators.required]),
    termLocationPlural: this.fb.control('Locations', [Validators.required]),
    termDinnerSingular: this.fb.control('Event', [Validators.required]),
    termDinnerPlural: this.fb.control('Events', [Validators.required]),
    termPoints: this.fb.control('Points', [Validators.required]),
    // Contact identity. Optional on purpose: blank inherits the deployment
    // default, which is what every community gets until it says otherwise.
    mailDomain: this.fb.control(''),
    contactSupportEmail: this.fb.control('', [Validators.email]),
    contactCalendarEmail: this.fb.control('', [Validators.email]),
    contactEventEmail: this.fb.control('', [Validators.email]),
    featureRatings: this.fb.control(true),
    featureRatingsResidences: this.fb.control(true),
    featureLeaderboard: this.fb.control(true),
    featureMerch: this.fb.control(true),
    featureMembers: this.fb.control(true),
    featureRequireMembership: this.fb.control(false),
  });

  ngOnInit(): void {
    // Its own request: the zone is a `tenants` column, not an `app_config`
    // row, so it does not arrive with the site settings.
    this.communityTimeService.get().subscribe({
      next: (zone) => {
        this.communityZone.set(zone);
        this.zoneControl.setValue(zone.timezone, { emitEvent: false });
      },
      error: () => this.snackBar.open('Could not load the time zone', 'Dismiss', { duration: 4000 }),
    });

    this.appConfigService.getSiteSettings().subscribe({
      next: (settings) => {
        const byKey = new Map(settings.map((s) => [s.configKey, s.configValue]));
        this.form.patchValue({
          brandName: byKey.get('brand_name') ?? 'CommunityEvents',
          brandTagline: byKey.get('brand_tagline') ?? 'Good food. Great company.',
          locationPrivacyDefault:
            (byKey.get('location_privacy_default') as 'public' | 'private' | undefined) ?? 'public',
          eventCadenceWeekday: byKey.get('event_cadence_weekday') ?? '2',
          eventCadenceTime: byKey.get('event_cadence_time') ?? '18:30',
          showStats: byKey.get('home_show_stats') !== 'false',
          termLocationSingular: byKey.get('term_location_singular') || 'Location',
          termLocationPlural: byKey.get('term_location_plural') || 'Locations',
          termDinnerSingular: byKey.get('term_dinner_singular') || 'Event',
          termDinnerPlural: byKey.get('term_dinner_plural') || 'Events',
          termPoints: byKey.get('term_points') || 'Points',
          // No `||` default here -- blank is a meaningful value (inherit),
          // not a missing one.
          mailDomain: byKey.get('mail_domain') ?? '',
          contactSupportEmail: byKey.get('contact_support_email') ?? '',
          contactCalendarEmail: byKey.get('contact_calendar_email') ?? '',
          contactEventEmail: byKey.get('contact_event_email') ?? '',
          featureRatings: byKey.get('feature_ratings') !== 'false',
          featureRatingsResidences: byKey.get('feature_ratings_residences') !== 'false',
          featureLeaderboard: byKey.get('feature_leaderboard') !== 'false',
          featureMerch: byKey.get('feature_merch') !== 'false',
          featureMembers: byKey.get('feature_members') !== 'false',
          featureRequireMembership: byKey.get('feature_require_membership') === 'true',
        });
        this.emailFooterUrl.set(byKey.get('brand_email_footer_url') ?? '');
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
    this.loadAvatars();
  }

  private loadAvatars(): void {
    this.avatarsService.listAdmin().subscribe({
      next: (list) => this.avatars.set(list),
      error: () => {},
    });
  }

  onImageSelected(slot: BrandImageSlot, event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.uploadingSlot.set(slot);
    // The logo sits on the dark nav/footer, so strip a solid background box to
    // transparent before uploading (no-op fallback if it can't be processed).
    // Other slots (splash/icon/story/hero) render on light surfaces, or under a
    // scrim in the community's own surface colour — upload as-is.
    const prepared: Promise<File> =
      slot === 'logo' ? stripLogoBackground(file) : Promise.resolve(file);
    void prepared.then((uploadFile) => {
      this.appConfigService.uploadBrandImage(slot, uploadFile).subscribe({
        next: (res) => {
          input.value = ''; // let the same file be re-selected later
          if (slot === 'emailFooter') this.emailFooterUrl.set(res.value);
          // Re-fetch /config/branding so the preview and the whole running app
          // pick up the new image without a reload.
          void this.brandConfigService.refresh().finally(() => this.uploadingSlot.set(null));
          this.snackBar.open('Image updated', 'OK', { duration: 3000 });
        },
        // Show what the server said, not a generic failure. The API answers a
        // rejected upload with a 400 naming the reason -- wrong file type,
        // too large -- and each one has a different thing to do about it.
        // Discarding that left "Failed to upload image" as the only symptom
        // of three unrelated problems. The fallback covers a request that
        // never reached the app at all, where there is no message to show.
        error: (err: unknown) => {
          this.uploadingSlot.set(null);
          const message =
            (err as { error?: { message?: string } } | null)?.error?.message ??
            'Failed to upload image';
          this.snackBar.open(message, 'OK', { duration: 8000 });
        },
      });
    });
  }

  onAvatarSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    // Default the label to the filename (sans extension); admins can't rename
    // in-UI yet, so a sensible auto-label keeps the picker tooltips meaningful.
    const label = file.name.replace(/\.[^.]+$/, '').slice(0, 100) || 'Avatar';
    this.uploadingAvatar.set(true);
    this.avatarsService.upload(file, label).subscribe({
      next: (avatar) => {
        input.value = '';
        this.avatars.update((list) => [...list, avatar]);
        this.uploadingAvatar.set(false);
        this.snackBar.open('Avatar added', 'OK', { duration: 3000 });
      },
      error: () => {
        this.uploadingAvatar.set(false);
        this.snackBar.open('Failed to add avatar', 'OK', { duration: 4000 });
      },
    });
  }

  deleteAvatar(avatar: Avatar): void {
    this.avatarsService.remove(avatar.id).subscribe({
      next: () => {
        this.avatars.update((list) => list.filter((a) => a.id !== avatar.id));
        this.snackBar.open('Avatar removed', 'OK', { duration: 3000 });
      },
      error: () => this.snackBar.open('Failed to remove avatar', 'OK', { duration: 4000 }),
    });
  }

  resetImage(slot: BrandImageSlot): void {
    this.uploadingSlot.set(slot);
    this.appConfigService.resetBrandImage(slot).subscribe({
      next: () => {
        if (slot === 'emailFooter') this.emailFooterUrl.set('');
        void this.brandConfigService.refresh().finally(() => this.uploadingSlot.set(null));
        this.snackBar.open('Reverted to default', 'OK', { duration: 3000 });
      },
      error: () => {
        this.uploadingSlot.set(null);
        this.snackBar.open('Failed to reset image', 'OK', { duration: 4000 });
      },
    });
  }

  save(): void {
    if (this.form.invalid) return;
    this.saving.set(true);
    const val = this.form.getRawValue();
    this.appConfigService
      .updateValues([
        { key: 'brand_name', value: val.brandName },
        { key: 'brand_tagline', value: val.brandTagline },
        { key: 'location_privacy_default', value: val.locationPrivacyDefault },
        { key: 'event_cadence_weekday', value: val.eventCadenceWeekday },
        { key: 'event_cadence_time', value: val.eventCadenceTime },
        { key: 'home_show_stats', value: val.showStats ? 'true' : 'false' },
        { key: 'term_location_singular', value: val.termLocationSingular.trim() },
        { key: 'term_location_plural', value: val.termLocationPlural.trim() },
        { key: 'term_dinner_singular', value: val.termDinnerSingular.trim() },
        { key: 'term_dinner_plural', value: val.termDinnerPlural.trim() },
        { key: 'term_points', value: val.termPoints.trim() },
        { key: 'mail_domain', value: val.mailDomain.trim() },
        { key: 'contact_support_email', value: val.contactSupportEmail.trim() },
        { key: 'contact_calendar_email', value: val.contactCalendarEmail.trim() },
        { key: 'contact_event_email', value: val.contactEventEmail.trim() },
        { key: 'feature_ratings', value: val.featureRatings ? 'true' : 'false' },
        { key: 'feature_ratings_residences', value: val.featureRatingsResidences ? 'true' : 'false' },
        { key: 'feature_leaderboard', value: val.featureLeaderboard ? 'true' : 'false' },
        { key: 'feature_merch', value: val.featureMerch ? 'true' : 'false' },
        { key: 'feature_members', value: val.featureMembers ? 'true' : 'false' },
        { key: 'feature_require_membership', value: val.featureRequireMembership ? 'true' : 'false' },
      ])
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.snackBar.open('Settings saved', 'OK', { duration: 3000 });
          void this.brandConfigService.init();
        },
        error: () => {
          this.saving.set(false);
          this.snackBar.open('Failed to save settings', 'OK', { duration: 3000 });
        },
      });
  }

  /**
   * Saves immediately on change rather than waiting for the page's Save
   * button, because this field writes a different table from every other
   * control on the screen and sharing that button would make one click
   * succeed for half the form and fail for the rest.
   */
  saveTimeZone(timezone: string): void {
    const previous = this.communityZone()?.timezone ?? null;
    if (!timezone || timezone === previous) return;
    this.savingZone.set(true);
    this.zoneControl.disable({ emitEvent: false });

    // Asked before saving, not after: once the stored moments have been left
    // alone there is no record of what the wall-clocks used to be, so the
    // choice cannot be revisited by changing the zone back.
    this.communityTimeService.impact(timezone).subscribe({
      next: (impact) => {
        if (impact.affected === 0) {
          this.commitTimeZone(timezone, undefined, previous);
          return;
        }
        this.dialog
          .open(TimeZoneShiftDialogComponent, {
            data: { scopeLabel: 'community', impact } satisfies TimeZoneShiftDialogData,
            width: '560px',
            maxWidth: '95vw',
          })
          .afterClosed()
          .subscribe((mode?: ExistingEventsMode | null) => {
            if (!mode) {
              // Cancelled: the select is showing a zone nothing saved.
              this.savingZone.set(false);
              this.zoneControl.enable({ emitEvent: false });
              this.zoneControl.setValue(previous, { emitEvent: false });
              return;
            }
            this.commitTimeZone(timezone, mode, previous);
          });
      },
      error: () => {
        this.savingZone.set(false);
        this.zoneControl.enable({ emitEvent: false });
        this.snackBar.open('Could not check the time zone change', 'Dismiss', { duration: 4000 });
      },
    });
  }

  private commitTimeZone(
    timezone: string,
    mode: ExistingEventsMode | undefined,
    previous: string | null,
  ): void {
    this.savingZone.set(true);
    this.communityTimeService.set(timezone, mode).subscribe({
      next: (zone) => {
        this.communityZone.set(zone);
        this.zoneControl.setValue(zone.timezone, { emitEvent: false });
        this.zoneControl.enable({ emitEvent: false });
        this.savingZone.set(false);
        const moved = mode === 'keep_clock' ? ', events kept at their times' : '';
        this.snackBar.open(`Time zone set to ${zone.timezone}${moved}`, 'Dismiss', {
          duration: 4000,
        });
      },
      error: () => {
        this.savingZone.set(false);
        this.zoneControl.enable({ emitEvent: false });
        this.zoneControl.setValue(previous, { emitEvent: false });
        this.snackBar.open('Could not save the time zone', 'Dismiss', { duration: 4000 });
      },
    });
  }

}
