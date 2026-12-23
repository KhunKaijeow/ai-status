import type { ExtensionConfig, ProviderId, ToolUsage, UsageSnapshot } from '../types.js';
import { formatPercent, formatTokens } from '../utils/format.js';
import { getPeakQuota } from './sidebarModel.js';
import { renderSummaryTooltipMarkdown } from './tooltipLayout.js';

export type StatusBarSeverity = 'normal' | 'warning' | 'critical';

export interface StatusBarItemModel {
  id: string;
  name: string;
  text: string;
  ariaLabel: string;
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

function summaryIcon(severity: StatusBarSeverity): string {
  if (severity === 'critical') {
    return '$(error)';
  }
  if (severity === 'warning') {
    return '$(warning)';
  }
  return '$(dashboard)';
}

export function buildStatusBarItem(
  snapshot: UsageSnapshot,
  config: ExtensionConfig,
  now: Date = new Date()
): StatusBarItemModel {
  const detectedTools = snapshot.tools.filter((t) => t.detected);
  if (detectedTools.length === 0) {
    return {
      id: 'summary',
      name: 'AI Status',
      text: '$(dashboard) AI: No AI tools',
      ariaLabel: 'AI Status: No supported local AI tools detected',
      severity: 'normal',
      tooltipMarkdown:
        '### $(dashboard) AI Status\n\nNo supported local AI tools detected.\n\n---\n\n[$(refresh) Refresh](command:aiStatus.refresh)',
      command: 'aiStatus.openDashboard',
      priority: 110,
    };
  }

  let globalPeak = 0;
  let peakTool: ToolUsage | undefined;
  let totalTokens = 0;

  for (const tool of detectedTools) {
    const peak = getPeakQuota(tool);
    if (peak && (!peakTool || peak.usedPercent > globalPeak)) {
      globalPeak = peak.usedPercent;
      peakTool = tool;
    }
    if (tool.tokens && tool.tokens.totalTokens > 0) {
      totalTokens += tool.tokens.totalTokens;
    }
  }

  const severity = computeSeverity(globalPeak, config);
  const icon = summaryIcon(severity);
  const baseLabel = `${icon} AI (${detectedTools.length})`;

  let text = baseLabel;
  if (severity !== 'normal') {
    text = `${baseLabel} · ${formatPercent(globalPeak)}`;
  } else if (config.statusBarMode === 'detailed') {
    if (peakTool) {
      text = `${baseLabel} · ${SHORT_NAMES[peakTool.id]} ${formatPercent(globalPeak)}`;
    } else if (totalTokens > 0) {
      text = `${baseLabel} · ${formatTokens(totalTokens)}`;
    }
  }

  return {
    id: 'summary',
    name: 'AI Status',
    text,
    ariaLabel: `AI Status: ${detectedTools.length} local tool${detectedTools.length === 1 ? '' : 's'} detected`,
    severity,
    tooltipMarkdown: renderSummaryTooltipMarkdown(detectedTools, snapshot, config, now),
    command: 'aiStatus.openDashboard',
    priority: 110,
  };
}

export function buildStatusBarItems(
  snapshot: UsageSnapshot,
  config: ExtensionConfig,
  now: Date = new Date()
): StatusBarItemModel[] {
  return [buildStatusBarItem(snapshot, config, now)];
}
