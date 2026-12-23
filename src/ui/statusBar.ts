import * as vscode from 'vscode';
import type { ExtensionConfig, UsageSnapshot } from '../types.js';
import { buildStatusBarItem, type StatusBarItemModel } from './statusBarModel.js';

const TRUSTED_TOOLTIP_OPTIONS = {
  enabledCommands: ['aiStatus.openDashboard', 'aiStatus.refresh'],
};

function createTooltipMarkdown(markdown: string): vscode.MarkdownString {
  const md = new vscode.MarkdownString(markdown);
  md.supportThemeIcons = true;
  md.supportHtml = true;
  md.isTrusted = TRUSTED_TOOLTIP_OPTIONS;
  return md;
}

export class StatusBarController implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;
  private lastTooltipMarkdown: string | undefined;

  constructor() {
    this.item = vscode.window.createStatusBarItem(
      'aiStatus.summary',
      vscode.StatusBarAlignment.Right,
      110
    );
    this.setLoading();
  }

  setLoading(): void {
    this.item.name = 'AI Status';
    this.item.text = '$(sync~spin) AI Status';
    this.item.accessibilityInformation = {
      label: 'AI Status: Inspecting local AI tools',
      role: 'button',
    };
    this.item.tooltip = 'Inspecting local AI tools...';
    this.lastTooltipMarkdown = undefined;
    this.item.command = 'aiStatus.openDashboard';
    this.item.backgroundColor = undefined;
    this.item.show();
  }

  update(snapshot: UsageSnapshot, config: ExtensionConfig): void {
    const model = buildStatusBarItem(snapshot, config);
    this.applyModel(model);
    this.item.show();
  }

  private applyModel(model: StatusBarItemModel): void {
    this.item.name = model.name;
    this.item.text = model.text;
    this.item.command = model.command;
    this.item.accessibilityInformation = {
      label: model.ariaLabel,
      role: 'button',
    };

    // Only replace item.tooltip when the rendered markdown changed so VS Code
    // does not tear down an open hover during periodic background refreshes.
    if (this.lastTooltipMarkdown !== model.tooltipMarkdown) {
      this.item.tooltip = createTooltipMarkdown(model.tooltipMarkdown);
      this.lastTooltipMarkdown = model.tooltipMarkdown;
    }

    if (model.severity === 'critical') {
      this.item.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
    } else if (model.severity === 'warning') {
      this.item.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
    } else {
      this.item.backgroundColor = undefined;
    }
  }

  dispose(): void {
    this.lastTooltipMarkdown = undefined;
    this.item.dispose();
  }
}
