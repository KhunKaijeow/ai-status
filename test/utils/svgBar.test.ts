import { describe, expect, it } from 'vitest';
import {
  createSvgProgressBarDataUri,
  escapeHtml,
  formatInlineCode,
  pickQuotaBarColor,
  renderColoredText,
  renderSvgBarImgTag,
} from '../../src/utils/svgBar.js';

describe('svgBar utils', () => {
  it('generates a valid SVG 1.1 base64 data URI with optically centered rounded pill geometry', () => {
    const uri = createSvgProgressBarDataUri(34, { width: 100, height: 10, color: '#3fb950' });
    expect(uri.startsWith('data:image/svg+xml;base64,')).toBe(true);

    const decoded = Buffer.from(uri.replace('data:image/svg+xml;base64,', ''), 'base64').toString('utf8');
    expect(decoded).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="10" viewBox="0 0 100 10">');
    expect(decoded).toContain('fill="#808080" fill-opacity="0.28"');
    expect(decoded).not.toContain('rgba(');
    expect(decoded).toContain('y="2"');
    expect(decoded).toContain('height="6"');
    expect(decoded).toContain('rx="3"');
    expect(decoded).toContain('width="34"');
    expect(decoded).toContain('fill="#3fb950"');
  });

  it('clamps out-of-range percentages safely between 0 and 100', () => {
    const zeroUri = createSvgProgressBarDataUri(-20, { width: 100, height: 10 });
    const zeroSvg = Buffer.from(zeroUri.split(',')[1], 'base64').toString('utf8');
    expect(zeroSvg).not.toContain('fill="#3fb950"');

    const fullUri = createSvgProgressBarDataUri(140, { width: 100, height: 10, color: '#f85149' });
    const fullSvg = Buffer.from(fullUri.split(',')[1], 'base64').toString('utf8');
    expect(fullSvg).toContain('width="100"');
  });

  it('picks green, amber, and red colors based on thresholds', () => {
    expect(pickQuotaBarColor(25, 75, 90)).toBe('#3fb950');
    expect(pickQuotaBarColor(75, 75, 90)).toBe('#d29922');
    expect(pickQuotaBarColor(95, 75, 90)).toBe('#f85149');
  });

  it('renders VS Code sanitizer-compliant inline colored spans and HTML escaping', () => {
    const span = renderColoredText('14%', '#3fb950', true);
    expect(span).toBe('<span style="color:#3fb950;"><strong>14%</strong></span>');
    // Verify strict VS Code DOMPurify style regex (no spaces after colon, trailing semicolon)
    const styleMatch = span.match(/style="([^"]+)"/);
    expect(styleMatch?.[1]).toMatch(
      /^(color\:(#[0-9a-fA-F]+|var\(--vscode(-[a-zA-Z0-9]+)+\));)?$/
    );

    const muted = renderColoredText('in 4h', 'var(--vscode-descriptionForeground)');
    expect(muted).toBe('<span style="color:var(--vscode-descriptionForeground);">in 4h</span>');
    expect(escapeHtml(`a < b & "c" > 'd'`)).toBe('a &lt; b &amp; &quot;c&quot; &gt; &#39;d&#39;');

    const img = renderSvgBarImgTag(40, { width: 88, height: 10, color: '#3fb950' });
    expect(img).toContain('width="88" height="10"');
    expect(img).not.toContain('style=');
  });

  it('hardens formatInlineCode with CommonMark multi-backtick fencing and control-char neutralization', () => {
    expect(formatInlineCode('~/.codex/state_5.sqlite')).toBe('`~/.codex/state_5.sqlite`');
    expect(formatInlineCode('foo`bar')).toBe('``foo`bar``');
    expect(formatInlineCode('`wrapped`')).toBe('`` `wrapped` ``');
    expect(formatInlineCode('a``b')).toBe('```a``b```');
    expect(formatInlineCode('line1\n[evil](command:aiStatus.refresh)\r\nline2')).toBe(
      '`line1 [evil](command:aiStatus.refresh) line2`'
    );
    expect(formatInlineCode(' leading ')).toBe('`  leading  `');
    expect(formatInlineCode('')).toBe('');
  });
});
