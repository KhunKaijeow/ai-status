import * as vscode from 'vscode';
import type { QuotaView, ToolUsage, UsageSnapshot } from '../types.js';
import {
  formatNumber,
  formatPercent,
  formatRelativeReset,
  formatRelativeTime,
  formatTokens,
  quotaViewPercent,
} from '../utils/format.js';

interface AiStatusQuickPickItem extends vscode.QuickPickItem {
  action?: 'dashboard' | 'refresh' | 'tool';
  tool?: ToolUsage;
}

function statusIcon(tool: ToolUsage): string {
  if (tool.status === 'error') {
    return '$(error)';
  }
  if (!tool.detected) {
    return '$(circle-slash)';
  }
  if (tool.quotas.some((q) => q.usedPercent >= 90)) {
    return '$(flame)';
  }
  if (tool.quotas.some((q) => q.usedPercent >= 75)) {
    return '$(warning)';
  }
  return tool.status === 'ok' ? '$(check)' : '$(circle-outline)';
}

function buildToolDetailLine(tool: ToolUsage, now: Date, view: QuotaView): string {
  const parts: string[] = [];
  for (const q of tool.quotas.slice(0, 3)) {
    const reset = formatRelativeReset(q.resetsAt, now);
    const percent = formatPercent(quotaViewPercent(q.usedPercent, view));
    parts.push(`${q.label}: ${percent} ${view}${reset ? ` (${reset})` : ''}`);
  }
  if (tool.models.length > 0 && parts.length < 2) {
    parts.push(`Top model: ${tool.models[0].model}`);
  }
  if (tool.lastActiveAt) {
    parts.push(`Active ${formatRelativeTime(tool.lastActiveAt, now)}`);
  }
  return parts.join(' · ');
}

async function showToolDetailsQuickPick(
  tool: ToolUsage,
  view: QuotaView,
  onOpenDashboard: () => void
): Promise<void> {
  const now = new Date();
  const items: Array<vscode.QuickPickItem & { openDashboard?: boolean }> = [];

  if (tool.quotas.length > 0) {
    items.push({ label: 'Quotas & Rate Limits', kind: vscode.QuickPickItemKind.Separator });
    for (const q of tool.quotas) {
      const reset = formatRelativeReset(q.resetsAt, now);
      const otherView = view === 'remaining' ? 'used' : 'remaining';
      items.push({
        label: `$(dashboard) ${q.label}`,
        description: `${formatPercent(quotaViewPercent(q.usedPercent, view))} ${view}`,
        detail: `${formatPercent(quotaViewPercent(q.usedPercent, otherView))} ${otherView}${reset ? ` · Resets ${reset}` : ''}`,
      });
    }
  }

  items.push({ label: 'Usage Summary', kind: vscode.QuickPickItemKind.Separator });
  if (tool.tokens) {
    items.push({
      label: '$(symbol-number) Observed Tokens',
      description: formatTokens(tool.tokens.totalTokens),
      detail: [
        tool.tokens.inputTokens !== undefined ? `In: ${formatTokens(tool.tokens.inputTokens)}` : '',
        tool.tokens.outputTokens !== undefined ? `Out: ${formatTokens(tool.tokens.outputTokens)}` : '',
        tool.tokens.cachedInputTokens ? `Cached: ${formatTokens(tool.tokens.cachedInputTokens)}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    });
  }
  if (tool.sessions !== undefined) {
    items.push({ label: '$(history) Sessions', description: formatNumber(tool.sessions) });
  }
  if (tool.messages !== undefined) {
    items.push({ label: '$(comment-discussion) Messages', description: formatNumber(tool.messages) });
  }
  for (const extra of tool.extraMetrics) {
    items.push({ label: `$(info) ${extra.label}`, description: extra.value });
  }

  if (tool.models.length > 0) {
    const totalTokens =
      tool.tokens?.totalTokens ?? tool.models.reduce((sum, m) => sum + m.totalTokens, 0);
    items.push({ label: 'Models', kind: vscode.QuickPickItemKind.Separator });
    for (const m of tool.models.slice(0, 6)) {
      const share = totalTokens > 0 ? Math.min(100, Math.round((m.totalTokens / totalTokens) * 100)) : 0;
      items.push({
        label: `$(sparkle) ${m.model}`,
        description:
          totalTokens > 0
            ? `${formatTokens(m.totalTokens)} tok (${share}%)`
            : `${formatTokens(m.totalTokens)} tokens`,
        detail: [
          m.sessions ? `${formatNumber(m.sessions)} sessions` : '',
          m.requests ? `${formatNumber(m.requests)} requests` : '',
        ]
          .filter(Boolean)
          .join(' · '),
      });
    }
  }

  if (tool.dataSources.length > 0) {
    items.push({ label: 'Local Sources', kind: vscode.QuickPickItemKind.Separator });
    for (const src of tool.dataSources) {
      items.push({ label: `$(file) ${src}` });
    }
  }

  items.push({ label: 'Actions', kind: vscode.QuickPickItemKind.Separator });
  items.push({
    label: '$(graph) Open Full AI Status Dashboard',
    openDashboard: true,
  });

  const picked = await vscode.window.showQuickPick(items, {
    title: `AI Status — ${tool.name}`,
    placeHolder: tool.quotas.length && view === 'remaining' ? 'Quota and local usage details' : tool.summary,
  });

  if (picked?.openDashboard) {
    onOpenDashboard();
  }
}

export async function showUsageQuickPick(
  snapshot: UsageSnapshot,
  view: QuotaView,
  actions: {
    onOpenDashboard: () => void;
    onRefresh: () => Promise<void>;
  }
): Promise<void> {
  const now = new Date();
  const detected = snapshot.tools.filter((t) => t.detected);
  const quotaTools = detected.filter((t) => t.quotas.length > 0);
  const localOnlyTools = detected.filter((t) => t.quotas.length === 0);

  const items: AiStatusQuickPickItem[] = [
    {
      label: '$(graph) Open Detailed Dashboard',
      description: 'Webview panel with visual bars & hover breakdowns',
      action: 'dashboard',
    },
    {
      label: '$(refresh) Rescan Local Tools',
      description: `Updated ${formatRelativeTime(snapshot.collectedAt, now)}`,
      action: 'refresh',
    },
  ];

  if (snapshot.warnings && snapshot.warnings.length > 0) {
    items.push({
      label: '$(info) SQLite Notice',
      description: 'Partial stats',
      detail: snapshot.warnings.join(' '),
    });
  }

  if (quotaTools.length > 0) {
    items.push({
      label: `Quota-Tracked AI Tools (${quotaTools.length})`,
      kind: vscode.QuickPickItemKind.Separator,
    });
    for (const tool of quotaTools) {
      items.push({
        label: `${statusIcon(tool)} ${tool.name}`,
        description: view === 'remaining' ? undefined : tool.summary,
        detail: buildToolDetailLine(tool, now, view) || undefined,
        action: 'tool',
        tool,
      });
    }
  }

  if (localOnlyTools.length > 0) {
    items.push({
      label: `Local Activity & Token Tools (${localOnlyTools.length})`,
      kind: vscode.QuickPickItemKind.Separator,
    });
    for (const tool of localOnlyTools) {
      items.push({
        label: `${statusIcon(tool)} ${tool.name}`,
        description: tool.summary,
        detail: buildToolDetailLine(tool, now, view) || undefined,
        action: 'tool',
        tool,
      });
    }
  }

  if (detected.length === 0) {
    items.push({
      label: '$(info) No supported local AI tools detected',
      description: 'Checked Codex, Claude Code, Antigravity, Copilot, Gemini, Orca, Cursor, OpenCode',
    });
  }

  const picked = await vscode.window.showQuickPick(items, {
    title: 'AI Status',
    placeHolder: 'Select an AI tool to inspect details or open the dashboard',
    matchOnDescription: true,
    matchOnDetail: true,
  });

  if (!picked) {
    return;
  }

  if (picked.action === 'dashboard') {
    actions.onOpenDashboard();
  } else if (picked.action === 'refresh') {
    await actions.onRefresh();
  } else if (picked.action === 'tool' && picked.tool) {
    await showToolDetailsQuickPick(picked.tool, view, actions.onOpenDashboard);
  }
}
