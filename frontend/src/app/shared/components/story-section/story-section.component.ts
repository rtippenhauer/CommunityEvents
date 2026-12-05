import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  computed,
  input,
  signal,
} from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { inject } from '@angular/core';
import { normalizeNbsp } from '../../utils/normalize-nbsp';
import { hasContent } from '../../utils/has-content';

/**
 * The "Our Story" band: an optional image beside a community's own
 * `about_story_html` (v2-60).
 *
 * Extracted from `HomeComponent`, which owned it alone until the root
 * tenant's landing page needed the same band. Two copies would have been two
 * treatments the moment either changed, and the landing page is not the last
 * page that will want it — so this is one component both pages mount, and the
 * shape a CMS block takes when REQ-CMS-01.3 arrives: content in, nothing
 * fetched here.
 *
 * It renders nothing at all when there is neither an image nor visible copy,
 * so a community that has filled in neither gets no empty band.
 */
@Component({
  selector: 'app-story-section',
  standalone: true,
  template: `
    @if (imageUrl() || hasVisibleCopy()) {
      <section class="story-section" id="story">
        <div class="story-inner" [class.no-story-image]="!imageUrl()">
          @if (imageUrl(); as storyImg) {
            <button
              type="button"
              class="story-map"
              [attr.aria-label]="'Enlarge ' + imageAlt()"
              (click)="showLightbox.set(true)"
            >
              <img [src]="storyImg" [alt]="imageAlt()" class="map-img" />
            </button>

            @if (showLightbox()) {
              <div class="map-lightbox" (click)="onBackdropClick($event)">
                <button
                  class="lightbox-close"
                  (click)="$event.stopPropagation(); showLightbox.set(false)"
                >
                  ✕
                </button>
                <img [src]="storyImg" [alt]="imageAlt()" />
              </div>
            }
          }
          <div class="story-copy" [innerHTML]="safeHtml()"></div>
        </div>
      </section>
    }
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [
    `
      /* A custom element defaults to display:inline, which collapses the
         band's block layout and resolves its negative margins against an
         inline box — the section renders off-centre. HomeComponent never hit
         this because the markup was a direct block child of its template. */
      :host {
        display: block;
      }

      /* OUR STORY — negative margins break out of app-content padding */
      .story-section {
        background: var(--ce-chrome);
        padding: 5rem 2rem;
        margin: 0 -16px;

        @media (min-width: 768px) {
          margin: 0 -24px;
        }
      }

      .story-inner {
        max-width: 1100px;
        margin: 0 auto;
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 4rem;
        align-items: center;
      }

      /* No story image uploaded → story copy spans the full width. */
      .story-inner.no-story-image {
        grid-template-columns: 1fr;
        max-width: 720px;
      }

      .story-map {
        display: block;
        width: 100%;
        padding: 0;
        border: 0;
        background: none;
        font: inherit;
        text-align: center;
        cursor: zoom-in;

        .map-img {
          transition: opacity 0.15s;
        }
        &:hover .map-img {
          opacity: 0.88;
        }
      }

      .map-img {
        width: 100%;
        border-radius: 10px;
        box-shadow: 0 8px 36px rgba(0, 0, 0, 0.35);
      }

      .story-copy {
        /* Base colour for admin-entered story HTML sitting on the dark story
           band. The seeded copy carries .story-* classes (styled below); a
           community's plain <p>/<h*> from the rich-text editor inherits these
           instead of defaulting to unreadable dark text. */
        color: var(--ce-on-chrome-muted);
        line-height: 1.8;

        ::ng-deep {
          h1,
          h2,
          h3,
          h4,
          strong,
          b {
            color: var(--ce-surface);
          }
          a {
            color: var(--ce-accent-on-chrome, var(--ce-primary));
          }
        }

        ::ng-deep .section-label {
          color: var(--ce-accent-on-chrome, var(--ce-primary));
        }

        ::ng-deep .story-headline {
          font-family: var(--ce-font-display);
          font-size: 2rem;
          font-weight: 600;
          color: var(--ce-surface);
          line-height: 1.2;
          margin: 0.5rem 0 1.25rem;
        }

        ::ng-deep .story-p {
          font-size: 0.93rem;
          color: var(--ce-on-chrome-muted);
          line-height: 1.8;
          margin: 0 0 1rem;
        }

        ::ng-deep .story-quote {
          border-left: 3px solid var(--ce-accent-on-chrome, var(--ce-primary));
          padding: 0.65rem 1.1rem;
          font-style: italic;
          font-size: 0.92rem;
          color: var(--ce-surface);
          background: rgba(255, 255, 255, 0.04);
          border-radius: 0 4px 4px 0;
          margin: 1.25rem 0 1.5rem;
        }

        ::ng-deep .story-milestones {
          display: flex;
          flex-direction: column;
          gap: 0.6rem;
        }

        ::ng-deep .milestone {
          display: flex;
          gap: 1rem;
          font-size: 0.85rem;
          align-items: baseline;
        }

        ::ng-deep .ms-date {
          color: var(--ce-accent-on-chrome, var(--ce-primary));
          font-weight: 600;
          white-space: nowrap;
          width: 105px;
          flex-shrink: 0;
        }

        ::ng-deep .ms-text {
          color: var(--ce-on-chrome-muted);
          line-height: 1.4;
        }
      }

      /* MAP LIGHTBOX */
      .map-lightbox {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.88);
        z-index: 9999;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 2rem;
        cursor: zoom-out;

        img {
          max-width: 90vw;
          max-height: 90vh;
          border-radius: 8px;
          box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
          cursor: default;
        }
      }

      .lightbox-close {
        position: absolute;
        top: 1.5rem;
        right: 1.5rem;
        background: rgba(255, 255, 255, 0.1);
        border: 1px solid rgba(255, 255, 255, 0.35);
        color: white;
        width: 38px;
        height: 38px;
        border-radius: 50%;
        cursor: pointer;
        font-size: 1.1rem;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background 0.2s;
        &:hover {
          background: rgba(255, 255, 255, 0.22);
        }
      }

      @media (max-width: 768px) {
        .story-section {
          padding: 3rem 1.25rem;
        }
        .story-inner {
          grid-template-columns: 1fr;
          gap: 2rem;
        }
      }
    `,
  ],
})
export class StorySectionComponent {
  private readonly sanitizer = inject(DomSanitizer);

  /** The community's story markup, as stored in `about_story_html`. */
  readonly storyHtml = input<string>('');

  /** Optional image beside the copy; blank means the copy spans full width. */
  readonly imageUrl = input<string>('');

  /** Alt text for that image — the caller knows whose story this is. */
  readonly imageAlt = input<string>('Our story');

  readonly showLightbox = signal(false);

  /**
   * Escape closes the lightbox. Bound on the host rather than the backdrop
   * because the backdrop is not focusable, so a `(keydown.escape)` on it would
   * never fire — a keyboard user who opened the image would be stuck in it.
   */
  @HostListener('document:keydown.escape')
  closeLightbox(): void {
    this.showLightbox.set(false);
  }

  /**
   * Close only when the backdrop itself was clicked. Checking the target
   * rather than hanging a `stopPropagation` handler on the image keeps the
   * image a plain `<img>` — an interaction handler on it would claim it is
   * interactive, which it is not.
   */
  onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.showLightbox.set(false);
  }

  readonly hasVisibleCopy = computed(() => hasContent(this.storyHtml()));

  readonly safeHtml = computed<SafeHtml>(() =>
    this.sanitizer.bypassSecurityTrustHtml(normalizeNbsp(this.storyHtml())),
  );
}
