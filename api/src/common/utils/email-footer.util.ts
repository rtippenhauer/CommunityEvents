import type { EmailPalette } from './color.util';

/**
 * The sign-off at the bottom of every transactional email: an optional
 * community graphic, the brand line, and an optional one-off note.
 *
 * **Extracted because this markup existed eight times** -- seven hand-copied
 * copies across the event templates in `events.service` and one in
 * `EmailService.wrapHtmlBody` -- and `brand_email_footer_url` (v2-55) would
 * otherwise have been an eighth near-identical edit. They had already drifted:
 * the invite template's brand line carries `margin:0 0 6px` where every other
 * copy carries `margin:0`, because only that one has a second line under it.
 * That difference is now the `note` argument rather than a separate copy.
 *
 * Pure, and deliberately in `common/utils` beside `emailPalette`: it reads no
 * config and touches no Prisma, so the caller stays responsible for resolving
 * the graphic inside the right tenant context. Resolving it here would put a
 * config read behind a string builder, which is exactly how the dispatcher cron
 * ends up rendering one community's footer onto another's mail.
 *
 * Returns whole `<tr>` rows, to be dropped in before the card's closing
 * `</table>`. Returns an empty string when there is nothing to say -- a
 * community with no tagline, no graphic and no note gets no empty bar.
 */
export function emailFooterRows(opts: {
  brandName: string;
  tagline?: string | null;
  /** Absolute URL of the community's footer graphic, or empty for none. */
  footerImageUrl?: string | null;
  /** A line specific to one template, under the brand line. */
  note?: string | null;
  colors: EmailPalette;
}): string {
  const { brandName, colors } = opts;
  const tagline = (opts.tagline ?? '').trim();
  const image = (opts.footerImageUrl ?? '').trim();
  const note = (opts.note ?? '').trim();

  if (!tagline && !image && !note) return '';

  // `display:block` kills the few pixels of baseline gap mail clients leave
  // under an inline image, which otherwise shows as a stripe of card white
  // between the graphic and the bar below it. The `width` ATTRIBUTE is what
  // Outlook obeys -- it ignores `max-width` -- while `width:100%` is what lets
  // every other client scale the graphic down on a phone. `alt` is empty on
  // purpose: the brand name follows immediately as real text, so announcing the
  // image as well would read the community's name twice.
  const imageRow = image
    ? `  <tr><td style="padding:0;background:${colors.surfaceAlt};border-top:1px solid ${colors.rule};font-size:0;line-height:0">
    <img src="${image}" alt="" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0" />
  </td></tr>\n`
    : '';

  const lines: string[] = [];
  if (tagline) {
    lines.push(
      `<p style="margin:0${note ? ' 0 6px' : ''};font-size:0.78rem;color:#999">${brandName} — ${tagline}</p>`,
    );
  }
  if (note) {
    lines.push(`<p style="margin:0;font-size:0.72rem;color:#bbb">${note}</p>`);
  }

  // No second `border-top` when the graphic already drew one, or the two rows
  // show a double hairline.
  const textRow = lines.length
    ? `  <tr><td style="padding:16px 36px;background:${colors.surfaceAlt};${
        image ? '' : `border-top:1px solid ${colors.rule};`
      }text-align:center">
    ${lines.join('\n    ')}
  </td></tr>\n`
    : '';

  return `${imageRow}${textRow}`;
}
