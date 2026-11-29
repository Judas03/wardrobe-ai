import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StylingIllustration } from '../../src/features/outfits/StylingIllustration.js';
import { STYLING_CHOICES, stylingCopy } from '../../src/ai/stylingGuide.js';
import { garment, ids } from '../contracts/fixtures.js';

it('renders distinct accessible schematics only for corresponding supported instructions', () => {
  const results = STYLING_CHOICES.filter(choice => stylingCopy[choice].visual).map(choice => {
    const markup = renderToStaticMarkup(<StylingIllustration choice={choice} />);
    expect(markup).toContain('role="img"'); expect(markup).toContain('Generic illustration:');
    expect(markup).toContain(`data-styling-choice="${choice}"`);
    expect(markup).not.toMatch(/<image|https?:|data:image/);
    expect(markup).toContain('Starting point'); expect(markup).toContain('Try this');
    return [...markup.matchAll(/<path d="([^"]+)"/g)].map(match => match[1]).join('|');
  });
  expect(new Set(results).size).toBe(5);
  for (const choice of ['CHECK_MOVEMENT', 'SIMPLE_ACCESSORY'] as const) expect(renderToStaticMarkup(<StylingIllustration choice={choice} />)).toBe('');
});

it('uses only reviewed color/label cues while keeping full-length trouser schematics and clear tuck changes', () => {
  const top = { ...garment(ids.top, 'TOP'), label: 'White graphic t-shirt', tags: { ...garment(ids.top, 'TOP').tags, colors: ['white'] } };
  const bottom = { ...garment(ids.bottom, 'BOTTOM'), label: 'Black trousers', tags: { ...garment(ids.bottom, 'BOTTOM').tags, colors: ['black'] } };
  const markup = renderToStaticMarkup(<StylingIllustration choice="FRONT_TUCK" garment={top} selected={[top,bottom]} />);
  expect(markup).toContain('#f7f5ef'); expect(markup).toContain('#3d3b43');
  expect(markup).toContain('Center front tucked'); expect(markup).toContain('L169 294');
});
