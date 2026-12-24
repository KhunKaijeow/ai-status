import * as vscode from 'vscode';
import { ALL_PROVIDER_IDS, type ExtensionConfig, type ProviderId, type UsageSnapshot } from './types.js';
import { collectAllUsage } from './providers/index.js';
import { DashboardPanel } from './ui/dashboardPanel.js';
import { showUsageQuickPick } from './ui/quickPick.js';
import { AiStatusTreeProvider } from './ui/sidebarProvider.js';
import { StatusBarController } from './ui/statusBar.js';
import { HistoryCache } from './utils/historyCache.js';
import { SqliteMetricsCache } from './utils/sqlite.js';

function readConfig(): ExtensionConfig {
  const cfg = vscode.workspace.getConfiguration('aiStatus');
  const rawProviders = cfg.get<string[]>('enabledProviders', [...ALL_PROVIDER_IDS]);
  const validSet = new Set<string>(ALL_PROVIDER_IDS);
  const enabledProviders = rawProviders.filter((id): id is ProviderId => validSet.has(id));

  const refreshIntervalSeconds = Math.max(
    10,
    Number(cfg.get<number>('refreshIntervalSeconds', 60)) || 60
  );
  const statusBarMode = cfg.get<'compact' | 'detailed'>('statusBarMode', 'compact');
  const warningThresholdPercent = cfg.get<number>('warningThresholdPercent', 75);
  const criticalThresholdPercent = cfg.get<number>('criticalThresholdPercent', 90);
  const showUndetectedProviders = cfg.get<boolean>('showUndetectedProviders', false);

  return {
    refreshIntervalSeconds,
    statusBarMode,
    quotaView: cfg.get('quotaView') === 'remaining' ? 'remaining' : 'used',
    showFiveHourUsage: cfg.get('showFiveHourUsage', true),
    showWeeklyUsage: cfg.get('showWeeklyUsage', true),
    enabledProviders,
    warningThresholdPercent,
    criticalThresholdPercent,
    showUndetectedProviders,
  };
}

export function activate(context: vscode.ExtensionContext): void {
  const statusBar = new StatusBarController();
  const treeProvider = new AiStatusTreeProvider();
  const historyCache = new HistoryCache();
  const sqliteMetricsCache = new SqliteMetricsCache();
  let latestSnapshot: UsageSnapshot | undefined;
  let refreshInFlight: Promise<UsageSnapshot> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;

  const renderSnapshot = (snapshot: UsageSnapshot, config: ExtensionConfig): void => {
    statusBar.update(snapshot, config);
    treeProvider.update(snapshot, config);
    dashboard.update(snapshot, config);
  };

  const refresh = async (): Promise<UsageSnapshot> => {
    if (refreshInFlight) {
      return refreshInFlight;
    }
    const config = readConfig();
    refreshInFlight = collectAllUsage({ enabledProviders: config.enabledProviders, historyCache, sqliteMetricsCache })
      .then((snapshot) => {
        latestSnapshot = snapshot;
        renderSnapshot(snapshot, readConfig());
        return snapshot;
      })
      .finally(() => {
        refreshInFlight = undefined;
      });
    return refreshInFlight;
  };

  const rescan = async (force = true): Promise<void> => {
    if (refreshInFlight) {
      await refreshInFlight.catch(() => undefined);
    }
    if (force) {
      historyCache.clear();
      sqliteMetricsCache.clear();
    }
    await refresh();
  };
  const dashboard = new DashboardPanel(rescan);

  const reschedule = (): void => {
    if (timer) {
      clearInterval(timer);
    }
    const config = readConfig();
    timer = setInterval(() => {
      void refresh();
    }, config.refreshIntervalSeconds * 1000);
  };

  const treeView = vscode.window.createTreeView('aiStatusView', {
    treeDataProvider: treeProvider,
    showCollapseAll: true,
  });

  const refreshCmd = vscode.commands.registerCommand('aiStatus.refresh', async () => {
    statusBar.setLoading();
    await rescan();
  });

  const openDashboardCmd = vscode.commands.registerCommand('aiStatus.openDashboard', async () => {
    const config = readConfig();
    dashboard.show(latestSnapshot, config);
    if (!latestSnapshot) {
      await refresh();
    }
  });

  const showQuickPickCmd = vscode.commands.registerCommand('aiStatus.showQuickPick', async () => {
    const snapshot = latestSnapshot ?? (await refresh());
    await showUsageQuickPick(snapshot, readConfig().quotaView, {
      onOpenDashboard: () => {
        dashboard.show(latestSnapshot ?? snapshot, readConfig());
      },
      onRefresh: async () => {
        statusBar.setLoading();
        await rescan();
      },
    });
  });

  const configListener = vscode.workspace.onDidChangeConfiguration((e) => {
    if (!e.affectsConfiguration('aiStatus')) return;

    if (e.affectsConfiguration('aiStatus.refreshIntervalSeconds')) {
      reschedule();
    }
    if (e.affectsConfiguration('aiStatus.enabledProviders')) {
      // Run after the current collection so the next scan picks up the new provider set.
      void rescan(false);
    } else if (latestSnapshot) {
      renderSnapshot(latestSnapshot, readConfig());
    }
  });

  context.subscriptions.push(
    statusBar,
    treeProvider,
    treeView,
    dashboard,
    refreshCmd,
    openDashboardCmd,
    showQuickPickCmd,
    configListener,
    new vscode.Disposable(() => {
      if (timer) {
        clearInterval(timer);
        timer = undefined;
      }
    })
  );

  reschedule();
  void refresh();
}

export function deactivate(): void {
  // All resources are registered via context.subscriptions
}
