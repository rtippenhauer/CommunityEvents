import { normalizeNbsp } from './normalize-nbsp';

/**
 * Does this rich-text HTML have anything a reader would actually see?
 *
 * The rich-text editor stores `"<p><br></p>"` (not `""`) when a block is
 * cleared, so an emptiness test that only checks for `""` leaves an empty
 * band on the page. Treat any markup with no visible text and no media as
 * empty — that is what lets clearing a block in the editor actually hide the
 * section it drives.
 *
 * Parses rather than regex-stripping tags: `DOMParser` reads visible text via
 * `textContent` without executing scripts or loading resources, and avoids the
 * incomplete-sanitization pitfalls of single-pass tag removal.
 */
export function hasContent(html: string): boolean {
  if (!html) return false;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (doc.querySelector('img, iframe, video')) return true;
  return normalizeNbsp(doc.body.textContent ?? '').trim().length > 0;
}
