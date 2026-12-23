import type { ExtensionConfig, ProviderId, ToolUsage, UsageSnapshot } from '../types.js';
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
  pickQuotaBarColor,
  renderSvgBarImgTag,
} from '../utils/svgBar.js';
import { buildToolTooltipMarkdown, getPeakQuota } from './sidebarModel.js';

export type StatusBarSeverity = 'normal' | 'warning' | 'critical';

export interface StatusBarItemModel {
  id: string;
  name: string;
  text: string;
  severity: StatusBarSeverity;
  tooltipMarkdown: string;
  command: string;
  priority: number;
}

const SHORT_NAMES: Record<ProviderId, string> = {
  codex: 'Codex',
  claude: 'Claude',
  antigravity: 'Agy',
  copilot: 'Copilot',
  gemini: 'Gemini',
  orca: 'Orca',
  cursor: 'Cursor',
  opencode: 'OpenCode',
};

function computeSeverity(percent: number, config: ExtensionConfig): StatusBarSeverity {
  if (percent >= config.criticalThresholdPercent) {
    return 'critical';
  }
  if (percent >= config.warningThresholdPercent) {
    return 'warning';
  }
  return 'normal';
}

function severityIcon(severity: StatusBarSeverity): string {
  if (severity === 'critical') {
    return '$(error)';
  }
  if (severity === 'warning') {
    return '$(warning)';
  }
  return '$(pulse)';
}

function buildSummaryTooltip(
  detectedTools: ToolUsage[],
  snapshot: UsageSnapshot,
  config: ExtensionConfig,
  now: Date
): string {
  const rows = [
    '| Tool | Usage | Details |',
    '| :--- | :---: | :--- |',
  ];

  for (const tool of detectedTools) {
    const peak = getPeakQuota(tool);
    let usageCell: string;
    let detailCell: string;

    if (peak) {
      const dot = quotaStatusEmoji(
        peak.usedPercent,
        config.warningThresholdPercent,
        config.criticalThresholdPercent
      );
      const color = pickQuotaBarColor(
        peak.usedPercent,
        config.warningThresholdPercent,
        config.criticalThresholdPercent
      );
      const barImg = renderSvgBarImgTag(peak.usedPercent, { width: 72, height: 7, color });
      const reset = formatRelativeReset(peak.resetsAt, now);
      usageCell = `${dot} ${barImg} **${formatPercent(peak.usedPercent)}**`;
      const parts = [
        tool.tokens && tool.tokens.totalTokens > 0 ? `${formatTokens(tool.tokens.totalTokens)} tok` : '',
        reset ? `resets ${reset}` : '',
      ].filter(Boolean);
      detailCell = parts.join(' · ') || escapeMarkdownInline(peak.label);
    } else {
      usageCell = tool.status === 'ok' ? '● Active' : '○ Idle';
      const parts: string[] = [];
      if (tool.tokens && tool.tokens.totalTokens > 0) {
        parts.push(`${formatTokens(tool.tokens.totalTokens)} tok`);
      }
      if (tool.sessions && tool.sessions > 0) {
        parts.push(`${formatNumber(tool.sessions)} sess`);
      }
      detailCell = parts.length > 0 ? parts.join(' · ') : escapeMarkdownInline(tool.summary);
    }

    rows.push(`| **${escapeMarkdownInline(tool.name)}** | ${usageCell} | ${detailCell} |`);
  }

  const header = `### $(dashboard) AI Status · ${detectedTools.length} Local Tool${detectedTools.length === 1 ? '' : 's'}`;
  const footer = `[$(graph) Open Dashboard](command:aiStatus.openDashboard) · [$(refresh) Refresh](command:aiStatus.refresh) · _Updated ${formatRelativeTime(snapshot.collectedAt, now)}_`;

  return [header, rows.join('\n'), footer].join('\n\n---\n\n');
}

export function buildStatusBarItems(
  snapshot: UsageSnapshot,
  config: ExtensionConfig,
  now: Date = new Date()
): StatusBarItemModel[] {
  const detectedTools = snapshot.tools.filter((t) => t.detected);
  if (detectedTools.length === 0) {
    return [
      {
        id: 'summary',
        name: 'AI Status',
        text: '$(dashboard) AI: No AI tools',
        severity: 'normal',
        tooltipMarkdown:
          '### $(dashboard) AI Status\n\nNo supported local AI tools detected.\n\n---\n\n[$(refresh) Refresh](command:aiStatus.refresh)',
        command: 'aiStatus.showQuickPick',
        priority: 100,
      },
    ];
  }

  let globalPeak = 0;
  const quotaTools: ToolUsage[] = [];
  for (const tool of detectedTools) {
    const peak = getPeakQuota(tool);
    if (peak) {
      quotaTools.push(tool);
      if (peak.usedPercent > globalPeak) {
        globalPeak = peak.usedPercent;
      }
    }
  }

  const maxToolItems = config.statusBarMode === 'detailed' ? 4 : 3;
  const items: StatusBarItemModel[] = [];

  // Summary item sits on the left of the AI Status cluster (highest priority).
  items.push({
    id: 'summary',
    name: 'AI Status Summary',
    text: `$(dashboard) AI (${detectedTools.length})`,
    severity: computeSeverity(globalPeak, config),
    tooltipMarkdown: buildSummaryTooltip(detectedTools, snapshot, config, now),
    command: 'aiStatus.showQuickPick',
    priority: 110,
  });

  // Per-tool items sit cleanly next to it; hovering any tool shows THAT tool's full details!
  quotaTools.slice(0, maxToolItems).forEach((tool, idx) => {
    const peak = getPeakQuota(tool)!;
    const severity = computeSeverity(peak.usedPercent, config);
    const tokenSuffix =
      config.statusBarMode === 'detailed' && tool.tokens && tool.tokens.totalTokens > 0
        ? ` · ${formatTokens(tool.tokens.totalTokens)}`
        : '';

    items.push({
      id: `tool:${tool.id}`,
      name: `AI Status: ${tool.name}`,
      text: `${severityIcon(severity)} ${SHORT_NAMES[tool.id]} ${formatPercent(peak.usedPercent)}${tokenSuffix}`,
      severity,
      tooltipMarkdown: buildToolTooltipMarkdown(tool, config, now),
      command: 'aiStatus.openDashboard',
      priority: 109 - idx,
    });
  });

  return items;
}
