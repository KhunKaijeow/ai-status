import * as vscode from 'vscode';
import { ALL_PROVIDER_IDS, type ExtensionConfig, type ProviderId, type UsageSnapshot } from './types.js';
import { collectAllUsage } from './providers/index.js';
import { DashboardPanel } from './ui/dashboardPanel.js';
import { showUsageQuickPick } from './ui/quickPick.js';
import { AiStatusTreeProvider } from './ui/sidebarProvider.js';
import { StatusBarController } from './ui/statusBar.js';
import { HistoryCache } from './utils/historyCache.js';
import { SqliteMetricsCache } from './utils/sqlite.js';
import { LiveQuotaCache, readUserQuotaPreferences } from './utils/liveQuotas.js';

function readOnlinePreferences() {
  const settings = vscode.workspace.getConfiguration('aiStatus');
  return readUserQuotaPreferences((key) => settings.inspect<boolean>(key));
}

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
    ...readOnlinePreferences(),
  };
}

export function activate(context: vscode.ExtensionContext): void {
  const statusBar = new StatusBarController();
  const treeProvider = new AiStatusTreeProvider();
  const historyCache = new HistoryCache();
  const sqliteMetricsCache = new SqliteMetricsCache();
  const liveQuotaCache = new LiveQuotaCache();
  let latestSnapshot: UsageSnapshot | undefined;
  let refreshInFlight: Promise<UsageSnapshot> | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;

  const renderSnapshot = (snapshot: UsageSnapshot, config: ExtensionConfig): void => {
    statusBar.update(snapshot, config);
    treeProvider.update(snapshot, config);
    dashboard.update(snapshot, config);
  };

  const refresh = async (forceLiveQuotas = false): Promise<UsageSnapshot> => {
    if (refreshInFlight) {
      return refreshInFlight;
    }
    const config = readConfig();
    const now = new Date();
    refreshInFlight = collectAllUsage({
      enabledProviders: config.enabledProviders, historyCache, sqliteMetricsCache, now,
      canRunCli: () => vscode.workspace.isTrusted,
      readLiveQuotas: async (provider, load) => {
        const preferences = readOnlinePreferences();
        const mode = !preferences.allowOnlineQuotaChecks ? 'disabled'
          : forceLiveQuotas ? 'manual' : provider !== 'codex' && preferences.autoRefreshLiveQuotas ? 'automatic' : 'cached';
        const result = await liveQuotaCache.read(provider,
          () => readOnlinePreferences().allowOnlineQuotaChecks ? load() : Promise.resolve({ quotas: [] }),
          mode, now);
        if (provider === 'codex' || result.quotas.length || result.warning) return result;
        if (mode === 'disabled') {
          return { ...result, warning: 'Account quotas are off. Enable AI Status: Allow Online Quota Checks in VS Code User Settings and rescan.' };
        }
        if (mode === 'cached') {
          return { ...result, warning: 'No current account quota reading. Select Refresh or Rescan Local Tools to check it.' };
        }
        return result;
      },
    })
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

  const rescan = async (force = true, clearCaches = force): Promise<void> => {
    if (refreshInFlight) {
      await refreshInFlight.catch(() => undefined);
    }
    if (clearCaches) {
      historyCache.clear();
    }
    if (force) {
      sqliteMetricsCache.clear();
    }
    await refresh(force);
  };
  const dashboard = new DashboardPanel((clearCaches) => rescan(true, clearCaches));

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
  const claudeSetupCmd = vscode.commands.registerCommand('aiStatus.copyClaudeQuotaSetup', async () => {
    const script = context.asAbsolutePath('resources/claude-quota-statusline.cjs');
    const argument = process.platform === 'win32' ? `"${script}"` : `'${script.replace(/'/g, "'\\''")}'`;
    const settings = { statusLine: { type: 'command', command: `node ${argument}` } };
    await vscode.env.clipboard.writeText(JSON.stringify(settings, null, 2));
    void vscode.window.showInformationMessage(
      'Claude status line setup copied. Merge it into ~/.claude/settings.json if you do not already use a status line.'
    );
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
    if (e.affectsConfiguration('aiStatus.enabledProviders') ||
        e.affectsConfiguration('aiStatus.allowOnlineQuotaChecks') ||
        e.affectsConfiguration('aiStatus.autoRefreshLiveQuotas')) {
      // Run after the current collection so the next scan picks up the new settings.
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
    claudeSetupCmd,
    showQuickPickCmd,
    configListener,
    vscode.workspace.onDidGrantWorkspaceTrust(() => { void rescan(false); }),
    new vscode.Disposable(() => {
      if (timer) {
        clearInterval(timer);
        timer = undefined;
      }
    })
  );

  reschedule();
  // Fetch live quotas once at startup when the user has granted online access.
  void refresh(true);
}

export function deactivate(): void {
  // All resources are registered via context.subscriptions
}
