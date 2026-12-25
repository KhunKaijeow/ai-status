import { describe, expect, it, vi } from 'vitest';
import type { ExtensionConfig, UsageSnapshot } from '../../src/types.js';
import { dashboardClockLabels, renderDashboardHtml } from '../../src/ui/webviewHtml.js';
import { isDashboardSettingUpdate } from '../../src/ui/dashboardSettings.js';
import { DashboardPanel } from '../../src/ui/dashboardPanel.js';

const { createWebviewPanel } = vi.hoisted(() => ({ createWebviewPanel: vi.fn() }));
vi.mock('vscode', () => ({ ViewColumn: { One: 1 }, window: { createWebviewPanel } }));

const config: ExtensionConfig = {
  refreshIntervalSeconds: 60,
  statusBarMode: 'compact',
  quotaView: 'used',
  showFiveHourUsage: true,
  showWeeklyUsage: true,
  enabledProviders: ['codex', 'claude'],
  warningThresholdPercent: 75,
  criticalThresholdPercent: 90,
  showUndetectedProviders: false,
};

describe('renderDashboardHtml', () => {
  it('renders click-to-show-detail cards without hover popovers, with keyboard support, sleek CSS bars, and XSS escaping', () => {
    const snapshot: UsageSnapshot = {
      collectedAt: '2026-12-23T10:30:00Z',
      tools: [
        {
          id: 'codex',
          name: 'Codex',
          detected: true,
          status: 'ok',
          plan: 'plus',
          summary: '5h Session 82%',
          sessions: 10,
          tokens: { totalTokens: 1_500_000, inputTokens: 1_000_000, outputTokens: 500_000 },
          quotas: [
            {
              id: 'session',
              label: '5h Session',
              usedPercent: 82,
              resetsAt: '2026-12-23T13:30:00Z',
            },
          ],
          models: [{ model: '<script>alert(1)</script>', totalTokens: 1_500_000, sessions: 10 }],
          extraMetrics: [{ label: 'Plan', value: 'plus' }],
          dataSources: ['~/.codex/state_5.sqlite'],
        },
        {
          id: 'claude',
          name: 'Claude Code',
          detected: false,
          status: 'unavailable',
          summary: 'Not detected',
          quotas: [],
          models: [],
          extraMetrics: [],
          dataSources: [],
        },
      ],
    };

    const html = renderDashboardHtml(snapshot, config, {
      nonce: 'test-nonce-123',
      now: new Date('2026-12-23T10:30:00Z'),
    });

    expect(html).toContain('nonce="test-nonce-123"');
    expect(html).toContain('>Rescan Local Tools</button>');
    expect(html).toContain('data-usage-action="refresh" type="button">Refresh');
    expect(html).toContain('data-usage-action="rescan"');
    expect(html).toContain("vscode.postMessage({ type: button.dataset.usageAction })");
    expect(html).toContain('aria-controls="overviewPanel"');
    expect(html).toContain('aria-controls="settingsPanel"');
    expect(html).toContain('aria-controls="cliPanel"');
    expect(html).toContain('aria-labelledby="cliTab" tabindex="0" hidden');
    expect(html).toContain('data-cli-action="checkQuotaCli" data-tool="codex"');
    expect(html).toContain('data-cli-status="codex" role="status"');
    expect(html).toContain('aria-labelledby="settingsTab" tabindex="0" hidden');
    expect(html).toContain('data-setting="showFiveHourUsage" checked');
    expect(html).toContain('data-setting="showWeeklyUsage" checked');
    expect(html).toContain("type: 'updateSetting'");
    expect(html).toContain('data-setting="statusBarMode"');
    expect(html).toContain('data-setting="quotaView"');
    expect(html).toContain('Online account quotas: Disabled');
    expect(html).not.toContain('data-setting="allowOnlineQuotaChecks"');
    expect(html).not.toContain('data-setting="autoRefreshLiveQuotas"');
    expect(html).toContain('<option value="used" selected>');
    expect(html).toContain('<option value="compact" selected>');
    expect(html).toContain('data-setting="warningThresholdPercent" min="1" max="100" step="any" required value="75"');
    expect(html).toContain('data-setting="criticalThresholdPercent" min="1" max="100" step="any" required value="90"');
    expect(html).toContain('data-setting="refreshIntervalSeconds" min="10" max="3600" step="any" required value="60"');
    expect(html).toContain('data-setting="showUndetectedProviders" />');
    expect(html).toContain('data-provider="codex" checked');
    expect(html).toContain('data-provider="copilot" />');
    expect(html.match(/<input type="checkbox" data-provider=/g)).toHaveLength(7);
    expect(html).toContain('vscode.getState()?.activeTab');
    expect(html).toContain('class="detail-body"');
    expect(html).toContain('data-cli-action="installQuotaCli" data-tool="codex"');
    expect(html).toContain('data-cli-action="loginQuotaCli" data-tool="codex"');
    expect(html).toContain('data-cli-action="claudeQuotaSetup"');
    expect(html).not.toContain('id="detailPanel"');
    // Floating hover popover trigger must be completely removed
    expect(html).not.toContain('id="hoverPopover"');
    expect(html).not.toContain('mouseenter');
    expect(html).not.toContain('Hover for details');

    expect(html).toContain('Codex');
    expect(html).toContain('82%');
    expect(html).toContain('18% left');
    expect(html).toContain('quota-warn');
    expect(html).toContain('model-bar-fill');
    expect(html).toContain('token-mix-bar');
    expect(html).toContain('1.5M');
    expect(html).not.toMatch(/[█░]/);
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    // The setting lists Claude Code even though the Overview omits its card.
    expect(html).not.toContain('data-tool-id="claude"');

    const remaining = renderDashboardHtml(snapshot, { ...config, quotaView: 'remaining' }, {
      nonce: 'test-nonce-123',
      now: new Date('2026-12-23T10:30:00Z'),
    });
    expect(remaining).toContain('<option value="remaining" selected>');
    expect(remaining).toContain('Lowest Quota Remaining');
    expect(remaining).toContain('18% left');
    expect(remaining).toContain('(82% used');
    expect(remaining).toContain('class="quota-fill quota-warn" style="width: 18.0%"');
    const resetAt = snapshot.tools[0].quotas[0].resetsAt!;
    expect(html).toContain(`data-clock="reset:${resetAt}"`);
    expect(dashboardClockLabels(snapshot, new Date(resetAt))[`reset:${resetAt}`]).toBe('reset');
  });

  it('renders non-intrusive notice banner and per-tool notice box when sqlite3 warnings are present', () => {
    const snapshot: UsageSnapshot = {
      collectedAt: '2026-12-23T10:30:00Z',
      warnings: ['SQLite metrics unavailable for Codex: sqlite3 CLI (>= 3.33) not found in PATH.'],
      tools: [
        {
          id: 'codex',
          name: 'Codex',
          detected: true,
          status: 'idle',
          summary: 'Installed (no usage yet)',
          quotas: [],
          models: [],
          extraMetrics: [],
          dataSources: ['~/.codex/state_5.sqlite'],
          warning: 'SQLite metrics unavailable (sqlite3 >= 3.33 required)',
        },
      ],
    };

    const html = renderDashboardHtml(snapshot, config, {
      nonce: 'nonce-warn',
      now: new Date('2026-12-23T10:30:00Z'),
    });

    expect(html).toContain('notice-banner');
    expect(html).toContain('sqlite3 CLI (&gt;= 3.33) not found in PATH.');
    expect(html).toContain('notice-box');
    expect(html).toContain('sqlite3 &gt;= 3.33 required');
  });
});

describe('dashboard settings updates', () => {
  it('accepts all supported setting types and rejects values outside the VS Code schema', () => {
    for (const [key, value] of Object.entries(config)) {
      expect(isDashboardSettingUpdate(key, value)).toBe(true);
    }
    expect(isDashboardSettingUpdate('enabledProviders', [])).toBe(true);
    expect(isDashboardSettingUpdate('enabledProviders', ['codex', 'unknown'])).toBe(false);
    expect(isDashboardSettingUpdate('enabledProviders', ['codex', 'codex'])).toBe(false);
    expect(isDashboardSettingUpdate('refreshIntervalSeconds', 3601)).toBe(false);
    expect(isDashboardSettingUpdate('refreshIntervalSeconds', '60')).toBe(false);
    expect(isDashboardSettingUpdate('warningThresholdPercent', 0)).toBe(false);
    expect(isDashboardSettingUpdate('criticalThresholdPercent', Number.NaN)).toBe(false);
    expect(isDashboardSettingUpdate('statusBarMode', 'other')).toBe(false);
    expect(isDashboardSettingUpdate('quotaView', 'remaining')).toBe(true);
    expect(isDashboardSettingUpdate('quotaView', 'other')).toBe(false);
    expect(isDashboardSettingUpdate('showWeeklyUsage', 'true')).toBe(false);
    expect(isDashboardSettingUpdate('allowOnlineQuotaChecks', true)).toBe(false);
    expect(isDashboardSettingUpdate('autoRefreshLiveQuotas', true)).toBe(false);
    expect(isDashboardSettingUpdate('editor.fontSize', 20)).toBe(false);
  });
});

it('updates Dashboard time labels for unchanged data and defers a hidden render', () => {
  const viewState = vi.fn();
  const panel = {
    visible: true,
    onDidDispose: vi.fn(),
    onDidChangeViewState: viewState,
    webview: { html: '', postMessage: vi.fn().mockResolvedValue(true), onDidReceiveMessage: vi.fn() },
  };
  createWebviewPanel.mockReturnValue(panel);
  const dashboard = new DashboardPanel(async () => {});
  const snapshot = { collectedAt: '2026-12-24T09:00:00Z', tools: [] };
  dashboard.show(snapshot, config);
  const initialHtml = panel.webview.html;
  expect(initialHtml).toContain('AI Status');

  dashboard.update({ ...snapshot, collectedAt: '2026-12-24T09:01:00Z' }, { ...config });
  expect(panel.webview.html).toBe(initialHtml);
  expect(panel.webview.postMessage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'clock' }));

  panel.visible = false;
  dashboard.update({ ...snapshot, warnings: ['New notice'] }, config);
  expect(panel.webview.html).toBe(initialHtml);
  expect(panel.webview.postMessage).toHaveBeenCalledTimes(1);
  panel.visible = true;
  viewState.mock.calls[0][0]();
  expect(panel.webview.html).toContain('New notice');
});
