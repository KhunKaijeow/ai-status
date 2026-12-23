import * as crypto from 'node:crypto';
import * as vscode from 'vscode';
import type { ExtensionConfig, UsageSnapshot } from '../types.js';
import { renderDashboardHtml } from './webviewHtml.js';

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

    this.panel.webview.onDidReceiveMessage((msg: { type?: string }) => {
      if (msg?.type === 'refresh') {
        void this.onRefreshRequested();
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
