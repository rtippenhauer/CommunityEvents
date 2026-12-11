import { describe, expect, it } from 'vitest';
import { emailFooterRows } from './email-footer.util';
import { emailPalette } from './color.util';

const colors = emailPalette('#C9933A', '#FDFAF5');

describe('emailFooterRows', () => {
  it('renders the brand line when there is no graphic', () => {
    const html = emailFooterRows({ brandName: 'Dinner Bears', tagline: 'Good food.', colors });
    expect(html).toContain('Dinner Bears — Good food.');
    expect(html).not.toContain('<img');
  });

  it('renders the graphic above the brand line', () => {
    const html = emailFooterRows({
      brandName: 'Dinner Bears',
      tagline: 'Good food.',
      footerImageUrl: 'https://example.test/api/uploads/branding/1-2.png',
      colors,
    });
    expect(html.indexOf('<img')).toBeLessThan(html.indexOf('Dinner Bears — Good food.'));
    expect(html).toContain('src="https://example.test/api/uploads/branding/1-2.png"');
  });

  it('sizes the graphic for a mail client rather than a browser', () => {
    const html = emailFooterRows({
      brandName: 'B',
      footerImageUrl: 'https://example.test/f.png',
      colors,
    });
    // Outlook ignores max-width and obeys the attribute, so both must be there,
    // and display:block is what removes the baseline gap under the image.
    expect(html).toContain('width="600"');
    expect(html).toContain('max-width:600px');
    expect(html).toContain('display:block');
  });

  it('leaves the graphic out of the accessibility tree', () => {
    // The brand name follows as real text; announcing the image too reads the
    // community's name twice.
    const html = emailFooterRows({
      brandName: 'B',
      tagline: 't',
      footerImageUrl: 'https://example.test/f.png',
      colors,
    });
    expect(html).toContain('alt=""');
  });

  it('draws one hairline, not two, when the graphic is present', () => {
    const html = emailFooterRows({
      brandName: 'B',
      tagline: 't',
      footerImageUrl: 'https://example.test/f.png',
      colors,
    });
    expect(html.match(/border-top:1px solid/g)).toHaveLength(1);
  });

  it('renders nothing at all when there is nothing to say', () => {
    // A community with no tagline and no graphic gets no empty grey bar.
    expect(emailFooterRows({ brandName: 'B', colors })).toBe('');
    expect(emailFooterRows({ brandName: 'B', tagline: '   ', colors })).toBe('');
  });

  it('renders the graphic even when the community has no tagline', () => {
    const html = emailFooterRows({
      brandName: 'B',
      tagline: '',
      footerImageUrl: 'https://example.test/f.png',
      colors,
    });
    expect(html).toContain('<img');
    // Nothing to write, so no text row -- and no stray em dash.
    expect(html).not.toContain('—');
  });

  it('puts a template note under the brand line', () => {
    const html = emailFooterRows({
      brandName: 'B',
      tagline: 't',
      note: 'This link is yours.',
      colors,
    });
    expect(html).toContain('This link is yours.');
    // The brand line gains its bottom margin only when something follows it --
    // the one way the eight hand-copied footers had already drifted apart.
    expect(html).toContain('margin:0 0 6px');
  });

  it('keeps the brand line flush when nothing follows it', () => {
    const html = emailFooterRows({ brandName: 'B', tagline: 't', colors });
    expect(html).toContain('margin:0;font-size:0.78rem');
  });
});
