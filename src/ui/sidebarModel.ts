import type { ExtensionConfig, QuotaWindow, ToolUsage } from '../types.js';
import {
  formatNumber,
  formatPercent,
  formatRelativeReset,
  formatRelativeTime,
  formatTokens,
  quotaStatusEmoji,
} from '../utils/format.js';
import {
  escapeMarkdownInline,
  formatInlineCode,
  pickQuotaBarColor,
  renderSvgBarImgTag,
} from '../utils/svgBar.js';

export function getPeakQuota(tool: ToolUsage): QuotaWindow | undefined {
  if (tool.quotas.length === 0) {
    return undefined;
  }
  return [...tool.quotas].sort((a, b) => b.usedPercent - a.usedPercent)[0];
}

export function buildToolDescription(tool: ToolUsage): string {
  const peak = getPeakQuota(tool);
  if (peak) {
    const extra =
      tool.tokens && tool.tokens.totalTokens > 0
        ? ` · ${formatTokens(tool.tokens.totalTokens)} tok`
        : tool.sessions
          ? ` · ${formatNumber(tool.sessions)} sess`
          : '';
    return `${formatPercent(peak.usedPercent)}${extra}`;
  }
  return tool.summary;
}

export function buildToolTooltipMarkdown(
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
    titleParts.push(`· _Active ${formatRelativeTime(tool.lastActiveAt, now)}_`);
  }
  blocks.push(titleParts.join(' '));

  if (tool.quotas.length > 0) {
    const rows = [
      '| Window | Usage | Used | Resets |',
      '| :--- | :---: | ---: | :--- |',
    ];
    for (const q of tool.quotas) {
      const dot = quotaStatusEmoji(
        q.usedPercent,
        config.warningThresholdPercent,
        config.criticalThresholdPercent
      );
      const color = pickQuotaBarColor(
        q.usedPercent,
        config.warningThresholdPercent,
        config.criticalThresholdPercent
      );
      const barImg = renderSvgBarImgTag(q.usedPercent, { width: 96, height: 8, color });
      const pct = formatPercent(q.usedPercent);
      const reset = formatRelativeReset(q.resetsAt, now) || '—';
      rows.push(
        `| ${dot} ${escapeMarkdownInline(q.label)} | ${barImg} | **${pct}** | ${reset} |`
      );
    }
    blocks.push(rows.join('\n'));
  }

  const statLines: string[] = [];
  if (tool.tokens) {
    const breakdown = [
      tool.tokens.inputTokens !== undefined ? `In ${formatTokens(tool.tokens.inputTokens)}` : '',
      tool.tokens.outputTokens !== undefined ? `Out ${formatTokens(tool.tokens.outputTokens)}` : '',
      tool.tokens.cachedInputTokens ? `Cached ${formatTokens(tool.tokens.cachedInputTokens)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    statLines.push(
      `**Tokens:** ${formatTokens(tool.tokens.totalTokens)}${breakdown ? ` (${breakdown})` : ''}`
    );
  }
  if (tool.sessions !== undefined) {
    statLines.push(`**Sessions:** ${formatNumber(tool.sessions)}`);
  }
  if (tool.messages !== undefined) {
    statLines.push(`**Messages:** ${formatNumber(tool.messages)}`);
  }
  for (const extra of tool.extraMetrics) {
    statLines.push(
      `**${escapeMarkdownInline(extra.label)}:** ${escapeMarkdownInline(extra.value)}`
    );
  }
  if (statLines.length > 0) {
    blocks.push(statLines.join('  \n'));
  } else if (tool.quotas.length === 0) {
    blocks.push(`_${escapeMarkdownInline(tool.summary)}_`);
  }

  if (tool.models.length > 0) {
    const total =
      tool.tokens?.totalTokens ??
      tool.models.reduce((sum, m) => sum + m.totalTokens, 0);
    const modelRows = [
      '| Model | Share | Tokens |',
      '| :--- | :---: | ---: |',
    ];
    for (const model of tool.models.slice(0, 5)) {
      const share = total > 0 ? Math.min(100, Math.round((model.totalTokens / total) * 100)) : 0;
      const barImg = renderSvgBarImgTag(share, {
        width: 72,
        height: 6,
        color: '#3794ff',
      });
      modelRows.push(
        `| ${formatInlineCode(model.model)} | ${barImg} | ${formatTokens(model.totalTokens)} (${share}%) |`
      );
    }
    blocks.push(modelRows.join('\n'));
  }

  if (tool.dataSources.length > 0) {
    const formatted = tool.dataSources.map((src) => formatInlineCode(src)).join(', ');
    blocks.push(`_Sources:_ ${formatted}`);
  }

  if (tool.error) {
    blocks.push(`**Error:** ${escapeMarkdownInline(tool.error)}`);
  }

  blocks.push(
    '[$(graph) Open Dashboard](command:aiStatus.openDashboard) · [$(refresh) Refresh](command:aiStatus.refresh)'
  );

  return blocks.join('\n\n---\n\n');
}
