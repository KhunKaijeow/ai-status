import * as crypto from 'node:crypto';
import * as vscode from 'vscode';
import type { ExtensionConfig, UsageSnapshot } from '../types.js';
import { renderDashboardHtml } from './webviewHtml.js';
import { isDashboardSettingUpdate } from './dashboardSettings.js';

export class DashboardPanel implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private latestSnapshot: UsageSnapshot | undefined;
  private latestConfig: ExtensionConfig | undefined;

  constructor(private readonly onRefreshRequested: () => Promise<void>) {}

  show(snapshot: UsageSnapshot | undefined, config: ExtensionConfig): void {
    this.latestSnapshot = snapshot;
    this.latestConfig = config;

    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.One);
      this.render();
      return;
    }

    this.panel = vscode.window.createWebviewPanel(
      'aiStatusDashboard',
      'AI Status Dashboard',
      vscode.ViewColumn.One,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
      }
    );

    this.panel.onDidDispose(() => {
      this.panel = undefined;
    });

    this.panel.webview.onDidReceiveMessage(async (msg: { type?: string; key?: unknown; value?: unknown }) => {
      try {
        if (msg?.type === 'refresh') {
          await this.onRefreshRequested();
        } else if (msg?.type === 'updateSetting' && isDashboardSettingUpdate(msg.key, msg.value)) {
          const settings = vscode.workspace.getConfiguration('aiStatus');
          const target = settings.inspect(msg.key)?.workspaceValue === undefined
            ? vscode.ConfigurationTarget.Global
            : vscode.ConfigurationTarget.Workspace;
          await settings.update(msg.key, msg.value, target);
        }
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`AI Status: ${detail}`);
        this.render();
      }
    });

    this.render();
  }

  update(snapshot: UsageSnapshot, config: ExtensionConfig): void {
    this.latestSnapshot = snapshot;
    this.latestConfig = config;
    if (this.panel) {
      this.render();
    }
  }

  private render(): void {
    if (!this.panel || !this.latestConfig) {
      return;
    }
    const snapshot: UsageSnapshot = this.latestSnapshot ?? {
      collectedAt: new Date().toISOString(),
      tools: [],
    };
    const nonce = crypto.randomBytes(16).toString('hex');
    this.panel.webview.html = renderDashboardHtml(snapshot, this.latestConfig, { nonce });
  }

  dispose(): void {
    this.panel?.dispose();
    this.panel = undefined;
  }
}
