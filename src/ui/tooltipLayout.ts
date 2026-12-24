import type { ExtensionConfig, QuotaWindow, ToolUsage, UsageSnapshot } from '../types.js';
import {
  formatNumber,
  formatPercent,
  formatRelativeReset,
  formatRelativeTime,
  formatTokens,
} from '../utils/format.js';
import {
  escapeHtml,
  escapeMarkdownInline,
  formatInlineCode,
  pickQuotaBarColor,
  renderColoredText,
  renderSvgBarImgTag,
} from '../utils/svgBar.js';

const MUTED = 'var(--vscode-descriptionForeground)';
const ACCENT_BLUE = '#3794ff';
const ACTIVE_GREEN = '#3fb950';
const COL_GAP = '<td>&nbsp;&nbsp;</td>';
const HDR_GAP = '<th>&nbsp;&nbsp;</th>';
const ACTION_FOOTER =
  '[$(graph) Open Dashboard](command:aiStatus.openDashboard) &nbsp;·&nbsp; [$(refresh) Rescan Local Tools](command:aiStatus.refresh)';

function muted(text: string): string {
  return renderColoredText(text, MUTED);
}

function renderSpacedRow(cells: Array<{ html: string; align?: 'left' | 'center' | 'right' }>): string {
  const parts = cells.map(({ html, align }) =>
    align ? `<td align="${align}">${html}</td>` : `<td>${html}</td>`
  );
  return `<tr>${parts.join(COL_GAP)}</tr>`;
}

function renderSpacedHeader(
  headers: Array<{ label: string; align?: 'left' | 'center' | 'right' }>
): string {
  const parts = headers.map(({ label, align }) => {
    const content = muted(label);
    return align ? `<th align="${align}">${content}</th>` : `<th>${content}</th>`;
  });
  return `<thead><tr>${parts.join(HDR_GAP)}</tr></thead>`;
}

function renderQuotaRow(
  quota: QuotaWindow,
  config: ExtensionConfig,
  now: Date,
  barWidth: number
): string {
  const color = pickQuotaBarColor(
    quota.usedPercent,
    config.warningThresholdPercent,
    config.criticalThresholdPercent
  );
  const dot = renderColoredText('●', color);
  const barImg = renderSvgBarImgTag(quota.usedPercent, {
    width: barWidth,
    height: 10,
    barHeight: 6,
    color,
  });
  const pct = renderColoredText(formatPercent(quota.usedPercent), color, true);
  const reset = formatRelativeReset(quota.resetsAt, now);
  const resetHtml = reset ? muted(reset) : muted('—');

  return renderSpacedRow([
    { html: `${dot}&nbsp;${escapeHtml(quota.label)}`, align: 'left' },
    { html: barImg, align: 'center' },
    { html: pct, align: 'right' },
    { html: resetHtml, align: 'left' },
  ]);
}

function formatToolInlineMeta(tool: ToolUsage): string {
  const parts: string[] = [];
  if (tool.tokens && tool.tokens.totalTokens > 0) {
    parts.push(`${formatTokens(tool.tokens.totalTokens)} tok`);
  }
  if (tool.sessions && tool.sessions > 0) {
    parts.push(`${formatNumber(tool.sessions)} sess`);
  }
  if (tool.messages && tool.messages > 0 && parts.length < 2) {
    parts.push(`${formatNumber(tool.messages)} msgs`);
  }
  return parts.join(' · ');
}

function getPeakQuotaWindow(tool: ToolUsage): QuotaWindow | undefined {
  if (tool.quotas.length === 0) {
    return undefined;
  }
  return [...tool.quotas].sort((a, b) => b.usedPercent - a.usedPercent)[0];
}

export function renderSummaryTooltipMarkdown(
  detectedTools: ToolUsage[],
  snapshot: UsageSnapshot,
  config: ExtensionConfig,
  now: Date
): string {
  const countLabel = `${detectedTools.length} tool${detectedTools.length === 1 ? '' : 's'}`;
  const updatedLabel = `Updated ${formatRelativeTime(snapshot.collectedAt, now)}`;
  const header = `### $(dashboard) AI Status &nbsp;${muted(`· ${countLabel} · ${updatedLabel}`)}`;

  const tableHeader = renderSpacedHeader([
    { label: 'AI Tool', align: 'left' },
    { label: 'Usage', align: 'left' },
    { label: 'Summary', align: 'left' },
  ]);

  const rows = detectedTools
    .map((tool) => {
      const peak = getPeakQuotaWindow(tool);
      let usageHtml: string;
      let summaryText: string;

      if (peak) {
        const color = pickQuotaBarColor(
          peak.usedPercent,
          config.warningThresholdPercent,
          config.criticalThresholdPercent
        );
        const dot = renderColoredText('●', color);
        const barImg = renderSvgBarImgTag(peak.usedPercent, {
          width: 72,
          height: 10,
          barHeight: 6,
          color,
        });
        const pct = renderColoredText(formatPercent(peak.usedPercent), color, true);
        usageHtml = `${dot}&nbsp;${barImg}&nbsp;${pct}`;

        const reset = formatRelativeReset(peak.resetsAt, now);
        const parts = [
          tool.tokens && tool.tokens.totalTokens > 0
            ? `${formatTokens(tool.tokens.totalTokens)} tok`
            : '',
          reset || '',
        ].filter(Boolean);
        summaryText = parts.join(' · ') || peak.label;
      } else {
        usageHtml =
          tool.status === 'ok'
            ? `${renderColoredText('●', ACTIVE_GREEN)}&nbsp;Active`
            : tool.status === 'error'
              ? `${renderColoredText('●', '#f85149')}&nbsp;Error`
              : `${muted('○')}&nbsp;${muted('Idle')}`;
        summaryText = formatToolInlineMeta(tool) || tool.summary;
      }

      return renderSpacedRow([
        { html: `<strong>${escapeHtml(tool.name)}</strong>`, align: 'left' },
        { html: usageHtml, align: 'left' },
        { html: muted(summaryText), align: 'left' },
      ]);
    })
    .join('');

  const footer = `${ACTION_FOOTER} &nbsp;${muted('· Click item for Dashboard')}`;
  const blocks = [header, `<table>${tableHeader}<tbody>${rows}</tbody></table>`];
  if (snapshot.warnings && snapshot.warnings.length > 0) {
    const warningLines = snapshot.warnings
      .map((warning) => `${renderColoredText('Note:', '#d29922', true)}&nbsp;${muted(warning)}`)
      .join('<br/>');
    blocks.push(warningLines);
  }
  blocks.push(footer);
  return blocks.join('\n\n---\n\n');
}

export function renderToolTooltipMarkdown(
  tool: ToolUsage,
  config: ExtensionConfig,
  now: Date = new Date()
): string {
  const blocks: string[] = [];

  const titleParts = [`### **${escapeMarkdownInline(tool.name)}**`];
  if (tool.plan) {
    titleParts.push(formatInlineCode(tool.plan));
  }
  if (tool.lastActiveAt) {
    titleParts.push(muted(`· Active ${formatRelativeTime(tool.lastActiveAt, now)}`));
  }
  blocks.push(titleParts.join(' '));

  if (tool.quotas.length > 0) {
    const header = renderSpacedHeader([
      { label: 'Window', align: 'left' },
      { label: 'Usage', align: 'center' },
      { label: 'Used', align: 'right' },
      { label: 'Resets', align: 'left' },
    ]);
    const body = tool.quotas
      .map((q) => renderQuotaRow(q, config, now, 96))
      .join('');
    blocks.push(`<table>${header}<tbody>${body}</tbody></table>`);
  }

  const metricRows: string[] = [];
  if (tool.tokens) {
    const breakdown = [
      tool.tokens.inputTokens !== undefined ? `In ${formatTokens(tool.tokens.inputTokens)}` : '',
      tool.tokens.outputTokens !== undefined ? `Out ${formatTokens(tool.tokens.outputTokens)}` : '',
      tool.tokens.cachedInputTokens ? `Cached ${formatTokens(tool.tokens.cachedInputTokens)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const tokenVal = `<strong>${escapeHtml(formatTokens(tool.tokens.totalTokens))}</strong>${
      breakdown ? `&nbsp;${muted(`(${breakdown})`)}` : ''
    }`;
    metricRows.push(
      renderSpacedRow([
        { html: muted('Tokens'), align: 'left' },
        { html: tokenVal, align: 'left' },
      ])
    );
  }
  if (tool.sessions !== undefined) {
    metricRows.push(
      renderSpacedRow([
        { html: muted('Sessions'), align: 'left' },
        { html: `<strong>${escapeHtml(formatNumber(tool.sessions))}</strong>`, align: 'left' },
      ])
    );
  }
  if (tool.messages !== undefined) {
    metricRows.push(
      renderSpacedRow([
        { html: muted('Messages'), align: 'left' },
        { html: `<strong>${escapeHtml(formatNumber(tool.messages))}</strong>`, align: 'left' },
      ])
    );
  }
  for (const extra of tool.extraMetrics) {
    metricRows.push(
      renderSpacedRow([
        { html: muted(extra.label), align: 'left' },
        { html: escapeHtml(extra.value), align: 'left' },
      ])
    );
  }

  if (metricRows.length > 0) {
    blocks.push(`<table><tbody>${metricRows.join('')}</tbody></table>`);
  } else if (tool.quotas.length === 0) {
    blocks.push(`_${escapeMarkdownInline(tool.summary)}_`);
  }

  if (tool.models.length > 0) {
    const total =
      tool.tokens?.totalTokens ??
      tool.models.reduce((sum, m) => sum + m.totalTokens, 0);
    const header = renderSpacedHeader([
      { label: 'Model', align: 'left' },
      { label: 'Share', align: 'center' },
      { label: 'Tokens', align: 'right' },
    ]);
    const rows = tool.models
      .slice(0, 5)
      .map((model) => {
        const share = total > 0 ? Math.min(100, Math.round((model.totalTokens / total) * 100)) : 0;
        const barImg = renderSvgBarImgTag(share, {
          width: 76,
          height: 10,
          barHeight: 6,
          color: ACCENT_BLUE,
        });
        const tokText = `${escapeHtml(formatTokens(model.totalTokens))}&nbsp;${muted(`(${share}%)`)}`;
        return renderSpacedRow([
          { html: `<code>${escapeHtml(model.model)}</code>`, align: 'left' },
          { html: barImg, align: 'center' },
          { html: tokText, align: 'right' },
        ]);
      })
      .join('');
    blocks.push(`<table>${header}<tbody>${rows}</tbody></table>`);
  }

  if (tool.dataSources.length > 0) {
    const formatted = tool.dataSources.map((src) => formatInlineCode(src)).join(', ');
    blocks.push(`${muted('Sources:')} ${formatted}`);
  }

  if (tool.warning) {
    blocks.push(`${renderColoredText('Note:', '#d29922', true)} ${muted(tool.warning)}`);
  }

  if (tool.error) {
    blocks.push(`${renderColoredText('Error:', '#f85149', true)} ${escapeMarkdownInline(tool.error)}`);
  }

  blocks.push(ACTION_FOOTER);

  return blocks.join('\n\n---\n\n');
}
