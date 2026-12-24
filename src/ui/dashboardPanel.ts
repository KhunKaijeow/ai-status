import * as crypto from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import * as vscode from 'vscode';
import type { ExtensionConfig, UsageSnapshot } from '../types.js';
import { dashboardClockLabels, renderDashboardHtml } from './webviewHtml.js';
import { isDashboardSettingUpdate } from './dashboardSettings.js';

export class DashboardPanel implements vscode.Disposable {
  private panel: vscode.WebviewPanel | undefined;
  private latestSnapshot: UsageSnapshot | undefined;
  private latestConfig: ExtensionConfig | undefined;
  private rendered: { snapshot: UsageSnapshot; config: ExtensionConfig } | undefined;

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
      }
    );

    this.panel.onDidDispose(() => {
      this.panel = undefined;
      this.rendered = undefined;
    });
    this.panel.onDidChangeViewState(() => this.render());

    this.panel.webview.onDidReceiveMessage(async (msg: { type?: string; key?: unknown; value?: unknown }) => {
      try {
        if (msg?.type === 'refresh') {
          await this.onRefreshRequested();
        } else if (msg?.type === 'openQuotaSettings') {
          await vscode.commands.executeCommand('workbench.action.openSettings', 'aiStatus.allowOnlineQuotaChecks');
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
        this.rendered = undefined;
        this.render();
      }
    });

    this.render();
  }

  update(snapshot: UsageSnapshot, config: ExtensionConfig): void {
    this.latestSnapshot = snapshot;
    this.latestConfig = config;
    this.render();
  }

  private render(): void {
    const panel = this.panel;
    const config = this.latestConfig;
    if (!panel?.visible || !config) {
      return;
    }
    const snapshot: UsageSnapshot = this.latestSnapshot ?? {
      collectedAt: new Date().toISOString(),
      tools: [],
    };
    const rendered = this.rendered;
    if (rendered && isDeepStrictEqual(rendered.config, config) &&
        isDeepStrictEqual(rendered.snapshot.tools, snapshot.tools) &&
        isDeepStrictEqual(rendered.snapshot.warnings, snapshot.warnings)) {
      void panel.webview.postMessage({ type: 'clock', labels: dashboardClockLabels(snapshot) }).then((delivered) => {
        if (!delivered && this.panel === panel && panel.visible && this.rendered === rendered) {
          this.rendered = undefined;
          this.render();
        }
      });
      return;
    }
    const nonce = crypto.randomBytes(16).toString('hex');
    panel.webview.html = renderDashboardHtml(snapshot, config, { nonce });
    this.rendered = { snapshot, config };
  }

  dispose(): void {
    this.panel?.dispose();
    this.panel = undefined;
    this.rendered = undefined;
  }
}
