import * as vscode from 'vscode';
import type { ExtensionConfig, UsageSnapshot } from '../types.js';
import { buildStatusBarItems, type StatusBarItemModel } from './statusBarModel.js';

function applyModel(item: vscode.StatusBarItem, model: StatusBarItemModel): void {
  item.name = model.name;
  item.text = model.text;
  item.command = model.command;

  const md = new vscode.MarkdownString(model.tooltipMarkdown);
  md.supportThemeIcons = true;
  md.supportHtml = true;
  md.isTrusted = { enabledCommands: ['aiStatus.openDashboard', 'aiStatus.refresh'] };
  item.tooltip = md;

  if (model.severity === 'critical') {
    item.backgroundColor = new vscode.ThemeColor('statusBarItem.errorBackground');
  } else if (model.severity === 'warning') {
    item.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
  } else {
    item.backgroundColor = undefined;
  }
}

export class StatusBarController implements vscode.Disposable {
  private readonly items = new Map<string, vscode.StatusBarItem>();

  constructor() {
    this.setLoading();
  }

  setLoading(): void {
    const summary = this.getOrCreateItem('summary', 110);
    summary.name = 'AI Status';
    summary.text = '$(sync~spin) AI Status';
    summary.tooltip = 'Inspecting local AI tools...';
    summary.command = 'aiStatus.showQuickPick';
    summary.backgroundColor = undefined;
    summary.show();
  }

  update(snapshot: UsageSnapshot, config: ExtensionConfig): void {
    const models = buildStatusBarItems(snapshot, config);
    const activeIds = new Set(models.map((m) => m.id));

    for (const [id, existing] of this.items.entries()) {
      if (!activeIds.has(id)) {
        existing.dispose();
        this.items.delete(id);
      }
    }

    for (const model of models) {
      const item = this.getOrCreateItem(model.id, model.priority);
      applyModel(item, model);
      item.show();
    }
  }

  private getOrCreateItem(id: string, priority: number): vscode.StatusBarItem {
    let item = this.items.get(id);
    if (!item) {
      item = vscode.window.createStatusBarItem(
        `aiStatus.${id}`,
        vscode.StatusBarAlignment.Right,
        priority
      );
      this.items.set(id, item);
    }
    return item;
  }

  dispose(): void {
    for (const item of this.items.values()) {
      item.dispose();
    }
    this.items.clear();
  }
}
