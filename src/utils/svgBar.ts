export interface SvgBarOptions {
  width?: number;
  height?: number;
  barHeight?: number;
  color?: string;
  trackColor?: string;
  trackOpacity?: number;
}

const VALID_VSCODE_COLOR_RE = /^(#[0-9a-fA-F]+|var\(--vscode(-[a-zA-Z0-9]+)+\))$/;

export function pickQuotaBarColor(
  percent: number,
  warningThreshold = 75,
  criticalThreshold = 90
): string {
  const clamped = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
  if (clamped >= criticalThreshold) {
    return '#f85149';
  }
  if (clamped >= warningThreshold) {
    return '#d29922';
  }
  return '#3fb950';
}

export function createSvgProgressBarDataUri(
  percent: number,
  options: SvgBarOptions = {}
): string {
  const width = Math.max(24, Math.round(options.width ?? 96));
  const height = Math.max(6, Math.round(options.height ?? 10));
  const barHeight = Math.max(
    4,
    Math.min(height, Math.round(options.barHeight ?? Math.max(6, height - 4)))
  );
  const y = Math.floor((height - barHeight) / 2);
  const radius = Math.floor(barHeight / 2);
  const clamped = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
  const fillWidth = clamped > 0 ? Math.max(barHeight, Math.round((clamped / 100) * width)) : 0;
  const clampedFillWidth = Math.min(width, fillWidth);
  const trackColor = options.trackColor ?? '#808080';
  const trackOpacity = options.trackOpacity ?? 0.28;
  const fillColor = options.color ?? '#3fb950';

  const fillRect =
    clampedFillWidth > 0
      ? `<rect x="0" y="${y}" width="${clampedFillWidth}" height="${barHeight}" rx="${radius}" fill="${fillColor}"/>`
      : '';

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect x="0" y="${y}" width="${width}" height="${barHeight}" rx="${radius}" fill="${trackColor}" fill-opacity="${trackOpacity}"/>` +
    `${fillRect}</svg>`;
  const base64 = Buffer.from(svg, 'utf8').toString('base64');
  return `data:image/svg+xml;base64,${base64}`;
}

export function renderSvgBarImgTag(
  percent: number,
  options: SvgBarOptions = {}
): string {
  const width = Math.max(24, Math.round(options.width ?? 96));
  const height = Math.max(6, Math.round(options.height ?? 10));
  const clamped = Number.isFinite(percent) ? Math.min(100, Math.max(0, Math.round(percent))) : 0;
  const uri = createSvgProgressBarDataUri(clamped, { ...options, width, height });
  return `<img src="${uri}" width="${width}" height="${height}" alt="${clamped}%" />`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderColoredText(
  text: string,
  color: string,
  bold = false
): string {
  const escaped = escapeHtml(text);
  const inner = bold ? `<strong>${escaped}</strong>` : escaped;
  if (!VALID_VSCODE_COLOR_RE.test(color)) {
    return inner;
  }
  return `<span style="color:${color};">${inner}</span>`;
}

export function escapeMarkdownInline(value: string): string {
  return value.replace(/[\\`*_{}[\]<>|]/g, (ch) => `\\${ch}`);
}

export function formatInlineCode(value: string): string {
  const sanitized = value
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, '');
  if (!sanitized) {
    return '';
  }

  let maxBackticks = 0;
  for (const match of sanitized.matchAll(/`+/g)) {
    if (match[0].length > maxBackticks) {
      maxBackticks = match[0].length;
    }
  }
  const fence = '`'.repeat(maxBackticks + 1);
  const needsPadding =
    sanitized.startsWith('`') ||
    sanitized.endsWith('`') ||
    (sanitized.startsWith(' ') && sanitized.endsWith(' ') && sanitized.trim().length > 0);
  return needsPadding ? `${fence} ${sanitized} ${fence}` : `${fence}${sanitized}${fence}`;
}
