import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { LandingComponent } from './landing.component';
import { BrandConfigService } from '../../core/services/brand-config.service';
import { AppConfigService } from '../../core/services/app-config.service';
import { of } from 'rxjs';

describe('LandingComponent', () => {
  let fixture: ComponentFixture<LandingComponent>;

  function setup(
    brandName = 'CommunityEvents',
    appUrl = 'https://communityeventsproject.com',
    story = '',
    storyImage = '',
  ) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [LandingComponent],
      providers: [
        provideRouter([]),
        {
          provide: BrandConfigService,
          useValue: {
            brand: signal({ name: brandName }),
            appUrl: () => appUrl,
            storyImageUrl: () => storyImage,
          },
        },
        {
          provide: AppConfigService,
          useValue: { getValue: () => of(story) },
        },
      ],
    });
    fixture = TestBed.createComponent(LandingComponent);
    fixture.detectChanges();
  }

  it('renders the marketing copy', () => {
    setup();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Group events that actually happen.');
    expect(text).toContain('What a community gets');
  });

  // The name is the operator's, read from branding, not a compiled-in
  // "CommunityEvents" — a deployment that renamed itself would otherwise be
  // contradicted by its own front door.
  it('wears the root tenant configured name', () => {
    setup('Dayton Community Events');
    expect(fixture.nativeElement.textContent).toContain('Dayton Community Events');
  });

  // Both CTAs send the visitor to the in-app demo request page (v2-14). They
  // used to be external links to a fixed `demo.` host; demos have generated
  // hosts now and none of them exists until somebody asks for one.
  it('points every call to action at the demo request page', () => {
    setup();
    const links: HTMLAnchorElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('a[href]'),
    );
    const ctas = links.filter((link) => link.classList.contains('cta'));

    expect(ctas.length).toBe(2);
    for (const cta of ctas) {
      expect(cta.getAttribute('href')).toBe('/demo');
    }
  });

  // The page must not promise anything the demo does not do. It is deleted
  // within the week, and saying so on the front door rather than only after
  // signup is the difference between a warning and an excuse.
  it('says on the front door that a demo is temporary', () => {
    setup();
    expect(fixture.nativeElement.textContent).toContain('yours for a week');
  });
  // v2-60. The compiled-in origin copy is the answer for a deployment whose
  // operator has not written a story yet — a fresh install must not show a
  // gap where the section is.
  it('falls back to the compiled-in origin copy when no story is configured', () => {
    setup();
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Where this came from');
    expect(fixture.nativeElement.querySelector('app-story-section')).toBeNull();
  });

  // ...and gives way to the operator's own words once there are any, so the
  // front door and the member home page tell the same story rather than two.
  it('renders the configured story in place of the compiled-in copy', () => {
    setup(
      'CommunityEvents',
      'https://communityeventsproject.com',
      '<p>It was never about dinner.</p>',
    );
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('It was never about dinner.');
    expect(text).not.toContain('Where this came from');
  });

  // An image on its own is a story too: an operator who uploaded one and
  // wrote nothing should still see it rather than silently nothing.
  it('shows the story band when only an image is configured', () => {
    setup('CommunityEvents', 'https://communityeventsproject.com', '', '/uploads/story.png');
    expect(fixture.nativeElement.querySelector('.map-img')).not.toBeNull();
  });
});
