export interface SvgBarOptions {
  width?: number;
  height?: number;
  color?: string;
  trackColor?: string;
}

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
  const height = Math.max(4, Math.round(options.height ?? 8));
  const radius = Math.floor(height / 2);
  const clamped = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
  const fillWidth = clamped > 0 ? Math.max(height, Math.round((clamped / 100) * width)) : 0;
  const clampedFillWidth = Math.min(width, fillWidth);
  const trackColor = options.trackColor ?? 'rgba(128,128,128,0.28)';
  const fillColor = options.color ?? '#3fb950';

  const fillRect =
    clampedFillWidth > 0
      ? `<rect width="${clampedFillWidth}" height="${height}" rx="${radius}" fill="${fillColor}"/>`
      : '';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" rx="${radius}" fill="${trackColor}"/>${fillRect}</svg>`;
  const base64 = Buffer.from(svg, 'utf8').toString('base64');
  return `data:image/svg+xml;base64,${base64}`;
}

export function renderSvgBarImgTag(
  percent: number,
  options: SvgBarOptions = {}
): string {
  const width = Math.max(24, Math.round(options.width ?? 96));
  const height = Math.max(4, Math.round(options.height ?? 8));
  const clamped = Number.isFinite(percent) ? Math.min(100, Math.max(0, Math.round(percent))) : 0;
  const uri = createSvgProgressBarDataUri(clamped, { ...options, width, height });
  return `<img src="${uri}" width="${width}" height="${height}" alt="${clamped}%" />`;
}

export function escapeMarkdownInline(value: string): string {
  return value.replace(/[\\`*_{}[\]<>|]/g, (ch) => `\\${ch}`);
}

export function formatInlineCode(value: string): string {
  return `\`${value.replace(/`/g, '')}\``;
}
