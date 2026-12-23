import { describe, expect, it } from 'vitest';
import {
  createSvgProgressBarDataUri,
  pickQuotaBarColor,
} from '../../src/utils/svgBar.js';

describe('svgBar utils', () => {
  it('generates a valid base64 SVG data URI with clamped width and rounded pill geometry', () => {
    const uri = createSvgProgressBarDataUri(34, { width: 100, height: 8, color: '#3fb950' });
    expect(uri.startsWith('data:image/svg+xml;base64,')).toBe(true);

    const decoded = Buffer.from(uri.replace('data:image/svg+xml;base64,', ''), 'base64').toString('utf8');
    expect(decoded).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="8"');
    expect(decoded).toContain('rx="4"');
    expect(decoded).toContain('width="34"');
    expect(decoded).toContain('fill="#3fb950"');
  });

  it('clamps out-of-range percentages safely between 0 and 100', () => {
    const zeroUri = createSvgProgressBarDataUri(-20, { width: 100, height: 8 });
    const zeroSvg = Buffer.from(zeroUri.split(',')[1], 'base64').toString('utf8');
    expect(zeroSvg).not.toContain('fill="#3fb950"');

    const fullUri = createSvgProgressBarDataUri(140, { width: 100, height: 8, color: '#f85149' });
    const fullSvg = Buffer.from(fullUri.split(',')[1], 'base64').toString('utf8');
    expect(fullSvg).toContain('width="100"');
  });

  it('picks green, amber, and red colors based on thresholds', () => {
    expect(pickQuotaBarColor(25, 75, 90)).toBe('#3fb950');
    expect(pickQuotaBarColor(75, 75, 90)).toBe('#d29922');
    expect(pickQuotaBarColor(95, 75, 90)).toBe('#f85149');
  });
});
