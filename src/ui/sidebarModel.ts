import type { ExtensionConfig, QuotaView, QuotaWindow, ToolUsage } from '../types.js';
import {
  formatNumber,
  formatPercent,
  formatTokens,
  quotaViewPercent,
} from '../utils/format.js';
import { renderToolTooltipMarkdown } from './tooltipLayout.js';

export function getPeakQuota(tool: ToolUsage): QuotaWindow | undefined {
  if (tool.quotas.length === 0) {
    return undefined;
  }
  return [...tool.quotas].sort((a, b) => b.usedPercent - a.usedPercent)[0];
}

export function buildToolDescription(tool: ToolUsage, view: QuotaView = 'used'): string {
  const peak = getPeakQuota(tool);
  if (peak) {
    const extra =
      tool.tokens && tool.tokens.totalTokens > 0
        ? ` · ${formatTokens(tool.tokens.totalTokens)} tok`
        : tool.sessions
          ? ` · ${formatNumber(tool.sessions)} sess`
          : '';
    const label = view === 'remaining' ? ' remaining' : '';
    return `${formatPercent(quotaViewPercent(peak.usedPercent, view))}${label}${extra}`;
  }
  return tool.summary;
}

export function buildToolTooltipMarkdown(
  tool: ToolUsage,
  config: ExtensionConfig,
  now: Date = new Date()
): string {
  return renderToolTooltipMarkdown(tool, config, now);
}
