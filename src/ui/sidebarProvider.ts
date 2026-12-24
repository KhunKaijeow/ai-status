import * as vscode from 'vscode';
import type { ExtensionConfig, ToolUsage, UsageSnapshot } from '../types.js';
import {
  buildToolDescription,
  buildToolTooltipMarkdown,
  getPeakQuota,
} from './sidebarModel.js';

type NodeKind =
  | { kind: 'tool'; tool: ToolUsage }
  | { kind: 'status'; label: string; icon: string }
  | { kind: 'notice'; label: string; tooltip: string };

const DEFAULT_CONFIG: ExtensionConfig = {
  refreshIntervalSeconds: 60,
  statusBarMode: 'compact',
  quotaView: 'used',
  showFiveHourUsage: true,
  showWeeklyUsage: true,
  enabledProviders: [],
  warningThresholdPercent: 75,
  criticalThresholdPercent: 90,
  showUndetectedProviders: false,
};

function makeMarkdownTooltip(content: string): vscode.MarkdownString {
  const md = new vscode.MarkdownString(content);
  md.supportThemeIcons = true;
  md.supportHtml = true;
  md.isTrusted = { enabledCommands: ['aiStatus.openDashboard', 'aiStatus.refresh'] };
  return md;
}

function resolveQuotaColor(percent: number, config: ExtensionConfig): string {
  if (percent >= config.criticalThresholdPercent) {
    return 'charts.red';
  }
  if (percent >= config.warningThresholdPercent) {
    return 'charts.orange';
  }
  return 'charts.green';
}

export class AiStatusTreeProvider implements vscode.TreeDataProvider<NodeKind> {
  private readonly emitter = new vscode.EventEmitter<NodeKind | undefined | void>();
  readonly onDidChangeTreeData = this.emitter.event;

  private snapshot: UsageSnapshot | undefined;
  private config: ExtensionConfig = DEFAULT_CONFIG;

  update(snapshot: UsageSnapshot, config: ExtensionConfig): void {
    this.snapshot = snapshot;
    this.config = config;
    this.emitter.fire();
  }

  getTreeItem(element: NodeKind): vscode.TreeItem {
    if (element.kind === 'status') {
      const statusItem = new vscode.TreeItem(element.label, vscode.TreeItemCollapsibleState.None);
      statusItem.iconPath = new vscode.ThemeIcon(element.icon);
      return statusItem;
    }
    if (element.kind === 'notice') {
      const noticeItem = new vscode.TreeItem(element.label, vscode.TreeItemCollapsibleState.None);
      noticeItem.iconPath = new vscode.ThemeIcon('info', new vscode.ThemeColor('charts.orange'));
      noticeItem.description = 'Partial stats';
      noticeItem.tooltip = element.tooltip;
      return noticeItem;
    }

    const { tool } = element;
    // Flat hover-first items: hovering immediately shows full details without expanding nodes.
    const item = new vscode.TreeItem(tool.name, vscode.TreeItemCollapsibleState.None);
    item.description = buildToolDescription(tool, this.config.quotaView);
    item.tooltip = makeMarkdownTooltip(buildToolTooltipMarkdown(tool, this.config));
    item.command = {
      command: 'aiStatus.openDashboard',
      title: 'Open AI Status Dashboard',
    };

    const peak = getPeakQuota(tool);
    if (tool.status === 'error') {
      item.iconPath = new vscode.ThemeIcon('error', new vscode.ThemeColor('charts.red'));
    } else if (!tool.detected) {
      item.iconPath = new vscode.ThemeIcon('circle-slash');
    } else if (peak) {
      item.iconPath = new vscode.ThemeIcon(
        'pulse',
        new vscode.ThemeColor(resolveQuotaColor(peak.usedPercent, this.config))
      );
    } else if (tool.status === 'ok') {
      item.iconPath = new vscode.ThemeIcon('pass', new vscode.ThemeColor('charts.blue'));
    } else {
      item.iconPath = new vscode.ThemeIcon('circle-outline');
    }

    return item;
  }

  getChildren(element?: NodeKind): NodeKind[] {
    if (element) {
      return [];
    }
    if (!this.snapshot) {
      return [{ kind: 'status', label: 'Loading local AI usage...', icon: 'sync' }];
    }

    const tools = this.config.showUndetectedProviders
      ? this.snapshot.tools
      : this.snapshot.tools.filter((t) => t.detected);

    if (tools.length === 0) {
      return [{ kind: 'status', label: 'No local AI tools detected', icon: 'info' }];
    }

    const items: NodeKind[] = tools.map((tool) => ({ kind: 'tool', tool }));
    if (this.snapshot.warnings && this.snapshot.warnings.length > 0) {
      items.push({
        kind: 'notice',
        label: 'SQLite notice',
        tooltip: this.snapshot.warnings.join('\n'),
      });
    }
    return items;
  }

  dispose(): void {
    this.emitter.dispose();
  }
}
