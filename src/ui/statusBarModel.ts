import type { ExtensionConfig, ProviderId, QuotaView, QuotaWindow, ToolUsage, UsageSnapshot } from '../types.js';
import { formatPercent, formatTokens, formatWindowLabel, quotaViewPercent } from '../utils/format.js';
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

const GROUP_NAMES: Record<ProviderId, string> = {
  codex: 'ChatGPT (Codex)',
  claude: 'Claude',
  antigravity: 'Antigravity',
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

// VS Code status bar text supports glyphs and theme icons.
function renderUsageBar(usedPercent: number, view: QuotaView): string {
  const percent = quotaViewPercent(usedPercent, view);
  const segments = 5;
  const filled = percent <= 0 ? 0 : percent >= 100 ? segments
    : Math.max(1, Math.min(segments - 1, Math.round(percent * segments / 100)));
  return '▰'.repeat(filled) + '▱'.repeat(segments - filled);
}

function getQuotaPeriod(quota: QuotaWindow): '5h' | 'weekly' | undefined {
  if (quota.windowMinutes !== undefined) {
    if (quota.windowMinutes === 300) return '5h';
    if (quota.windowMinutes === 10080) return 'weekly';
    return undefined;
  }
  if (/\b5h\b/i.test(quota.label)) return '5h';
  if (/\bweekly\b/i.test(quota.label)) return 'weekly';
  return undefined;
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
  let otherPeak: { tool: ToolUsage; percent: number } | undefined;
  let totalTokens = 0;
  const usageLabels: string[] = [];
  const usageAriaLabels: string[] = [];
  const view = config.quotaView;
  const describePercent = (usedPercent: number) => `${formatPercent(quotaViewPercent(usedPercent, view))} ${view}`;
  const showGroups = config.showFiveHourUsage || config.showWeeklyUsage;

  for (const tool of detectedTools) {
    let fiveHourPeak: number | undefined;
    let weeklyPeak: number | undefined;
    let otherToolQuota: QuotaWindow | undefined;
    for (const quota of tool.quotas) {
      const percent = quota.usedPercent;
      if (!Number.isFinite(percent)) continue;
      globalPeak = Math.max(globalPeak, percent);
      const period = getQuotaPeriod(quota);
      if (period === '5h') {
        fiveHourPeak = Math.max(fiveHourPeak ?? 0, percent);
      } else if (period === 'weekly') {
        weeklyPeak = Math.max(weeklyPeak ?? 0, percent);
      } else {
        if (!otherToolQuota || percent > otherToolQuota.usedPercent) {
          otherToolQuota = quota;
        }
        if (!otherPeak || percent > otherPeak.percent) {
          otherPeak = { tool, percent };
        }
      }
    }

    const periods: string[] = [];
    const ariaPeriods: string[] = [];
    if (config.showFiveHourUsage && fiveHourPeak !== undefined) {
      periods.push(`5h ${renderUsageBar(fiveHourPeak, view)}`);
      ariaPeriods.push(`5-hour quota ${describePercent(fiveHourPeak)}`);
    }
    if (config.showWeeklyUsage && weeklyPeak !== undefined) {
      periods.push(`Weekly ${renderUsageBar(weeklyPeak, view)}`);
      ariaPeriods.push(`weekly quota ${describePercent(weeklyPeak)}`);
    }
    if (showGroups && fiveHourPeak === undefined && weeklyPeak === undefined && otherToolQuota) {
      const period = otherToolQuota.windowMinutes === 43200
        ? 'Monthly'
        : formatWindowLabel(otherToolQuota.windowMinutes) || 'Quota';
      periods.push(`${period} ${renderUsageBar(otherToolQuota.usedPercent, view)}`);
      ariaPeriods.push(`${period} ${describePercent(otherToolQuota.usedPercent)}`);
    }
    if (periods.length > 0) {
      usageLabels.push(`${GROUP_NAMES[tool.id]} ${periods.join(' / ')}`);
      usageAriaLabels.push(`${GROUP_NAMES[tool.id]}: ${ariaPeriods.join(', ')}`);
    }
    if (tool.tokens && tool.tokens.totalTokens > 0) {
      totalTokens += tool.tokens.totalTokens;
    }
  }

  const severity = computeSeverity(globalPeak, config);
  const icon = summaryIcon(severity);
  const baseLabel = `${icon} AI (${detectedTools.length})`;
  const quotaLabel = view === 'remaining' ? `${baseLabel} Left` : baseLabel;

  let text = baseLabel;
  if (usageLabels.length > 0) {
    text = [quotaLabel, ...usageLabels].join(' │ ');
  } else if (otherPeak && (
    config.statusBarMode === 'detailed' || computeSeverity(otherPeak.percent, config) !== 'normal'
  )) {
    const name = GROUP_NAMES[otherPeak.tool.id];
    text = `${quotaLabel} │ ${name} ${renderUsageBar(otherPeak.percent, view)}`;
    usageAriaLabels.push(`${name}: ${describePercent(otherPeak.percent)}`);
  } else if (config.statusBarMode === 'detailed' && totalTokens > 0) {
    text = `${baseLabel} · ${formatTokens(totalTokens)}`;
  }

  return {
    id: 'summary',
    name: 'AI Status',
    text,
    ariaLabel: [`AI Status: ${detectedTools.length} local tool${detectedTools.length === 1 ? '' : 's'} detected`, ...usageAriaLabels].join('. '),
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
