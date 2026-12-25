import type { ExtensionConfig, QuotaWindow, ToolUsage, UsageSnapshot } from '../types.js';
import { DEFAULT_PROVIDERS } from '../providers/index.js';
import {
  formatNumber,
  formatPercent,
  formatRelativeReset,
  formatRelativeTime,
  formatTokens,
  quotaViewPercent,
} from '../utils/format.js';
import { escapeHtml } from '../utils/svgBar.js';
import { DASHBOARD_CSS } from './webviewStyles.js';
import { isQuotaCliProvider, QUOTA_CLI_SETUP } from './cliSetup.js';

export interface RenderDashboardOptions {
  nonce: string;
  now?: Date;
}

function quotaResetLabel(resetsAt: string | undefined, now: Date): string {
  const reset = formatRelativeReset(resetsAt, now);
  return reset.startsWith('in ') ? `resets ${reset}` : reset;
}

export function dashboardClockLabels(snapshot: UsageSnapshot, now = new Date()): Record<string, string> {
  const labels: Record<string, string> = { updated: `Updated ${formatRelativeTime(snapshot.collectedAt, now)}` };
  for (const tool of snapshot.tools) {
    if (tool.lastActiveAt) {
      labels[`active:${tool.lastActiveAt}`] = `Active ${formatRelativeTime(tool.lastActiveAt, now)}`;
    }
    for (const quota of tool.quotas) {
      if (quota.resetsAt) labels[`reset:${quota.resetsAt}`] = quotaResetLabel(quota.resetsAt, now);
      if (quota.observedAt) labels[`observed:${quota.observedAt}`] = `Recorded ${formatRelativeTime(quota.observedAt, now)}`;
    }
  }
  return labels;
}

function activeLabel(lastActiveAt: string, now: Date): string {
  return `<span data-clock="active:${escapeHtml(lastActiveAt)}">Active ${escapeHtml(formatRelativeTime(lastActiveAt, now))}</span>`;
}

function quotaSeverityClass(percent: number, config: ExtensionConfig): string {
  if (percent >= config.criticalThresholdPercent) {
    return 'quota-crit';
  }
  if (percent >= config.warningThresholdPercent) {
    return 'quota-warn';
  }
  return 'quota-ok';
}

function cardAccentClass(tool: ToolUsage, config: ExtensionConfig): string {
  if (tool.status === 'error') {
    return 'card-crit';
  }
  if (!tool.detected || tool.status === 'idle') {
    return 'card-idle';
  }
  const peak = tool.quotas.reduce((max, q) => Math.max(max, q.usedPercent), 0);
  if (peak >= config.criticalThresholdPercent) {
    return 'card-crit';
  }
  if (peak >= config.warningThresholdPercent) {
    return 'card-warn';
  }
  return '';
}

function renderQuotaRow(quota: QuotaWindow, config: ExtensionConfig, now: Date): string {
  const view = config.quotaView;
  const displayedPercent = quotaViewPercent(quota.usedPercent, view);
  const otherView = view === 'remaining' ? 'used' : 'remaining';
  const alternatePercent = formatPercent(quotaViewPercent(quota.usedPercent, otherView));
  const reset = quotaResetLabel(quota.resetsAt, now);
  const cls = quotaSeverityClass(quota.usedPercent, config);
  const label = quota.accountLabel
    ? `${quota.label} (${quota.accountLabel})`
    : quota.label;
  const resetLabel = reset ? ` · <span data-clock="reset:${escapeHtml(quota.resetsAt ?? '')}">${escapeHtml(reset)}</span>` : '';
  const meta = `${alternatePercent} ${otherView === 'remaining' ? 'left' : 'used'}${resetLabel}`;
  const observed = quota.observedAt
    ? `<span class="quota-observed" data-clock="observed:${escapeHtml(quota.observedAt)}" title="${escapeHtml(quota.observedAt)}">Recorded ${escapeHtml(formatRelativeTime(quota.observedAt, now))}</span>`
    : '';

  return `<div class="quota-row">
    <div class="quota-header">
      <span class="quota-label" title="${escapeHtml(label)}">${escapeHtml(label)}</span>
      <span class="quota-value">${formatPercent(displayedPercent)}${view === 'remaining' ? ' left' : ' used'}</span>
    </div>
    <div class="quota-caption"><span class="quota-meta">(${meta})</span>${observed}</div>
    <div class="quota-track" role="progressbar" aria-label="${escapeHtml(label)} ${view}" aria-valuenow="${Math.round(displayedPercent)}" aria-valuemin="0" aria-valuemax="100">
      <div class="quota-fill ${cls}" style="width: ${displayedPercent.toFixed(1)}%"></div>
    </div>
  </div>`;
}

function renderTokenMixBar(tool: ToolUsage): string {
  const t = tool.tokens;
  if (!t || t.totalTokens <= 0) {
    return '';
  }
  const inp = t.inputTokens ?? 0;
  const out = t.outputTokens ?? 0;
  const cached = (t.cachedInputTokens ?? 0) + (t.cacheCreationTokens ?? 0);
  const partsSum = inp + out + cached;
  if (partsSum <= 0) {
    return '';
  }

  const inpPct = (inp / partsSum) * 100;
  const outPct = (out / partsSum) * 100;
  const cachedPct = (cached / partsSum) * 100;

  return `<div class="section">
    <div class="section-title">Token Breakdown</div>
    <div class="token-mix-bar">
      ${inp > 0 ? `<div class="mix-input" style="width: ${inpPct.toFixed(1)}%"></div>` : ''}
      ${out > 0 ? `<div class="mix-output" style="width: ${outPct.toFixed(1)}%"></div>` : ''}
      ${cached > 0 ? `<div class="mix-cached" style="width: ${cachedPct.toFixed(1)}%"></div>` : ''}
    </div>
    <div class="token-mix-legend">
      ${inp > 0 ? `<span><i class="legend-dot mix-input"></i>In ${escapeHtml(formatTokens(inp))}</span>` : ''}
      ${out > 0 ? `<span><i class="legend-dot mix-output"></i>Out ${escapeHtml(formatTokens(out))}</span>` : ''}
      ${cached > 0 ? `<span><i class="legend-dot mix-cached"></i>Cached ${escapeHtml(formatTokens(cached))}</span>` : ''}
    </div>
  </div>`;
}

function renderToolCard(tool: ToolUsage, config: ExtensionConfig, now: Date): string {
  const pending = tool.pendingQuotas?.map((quota) => `<div class="quota-header pending-quota">
    <span class="quota-label" title="${escapeHtml(quota.label)}">${escapeHtml(quota.label)}</span>
    <span>Awaiting a fresh reading</span>
  </div>`).join('') ?? '';
  const quotasHtml =
    tool.quotas.length > 0 || pending
      ? `<div class="section">
          <div class="section-title">Quotas &amp; Rate Limits</div>
          ${tool.quotas.map((q) => renderQuotaRow(q, config, now)).join('')}
          ${pending}
        </div>`
      : '';

  const statItems: string[] = [];
  if (tool.tokens) {
    statItems.push(`<div class="stat"><span class="stat-label">Observed Tokens</span><span class="stat-value">${escapeHtml(formatTokens(tool.tokens.totalTokens))}</span></div>`);
    for (const [label, amount] of [
      ['Input', tool.tokens.inputTokens], ['Output', tool.tokens.outputTokens],
      ['Cache read', tool.tokens.cachedInputTokens], ['Cache creation', tool.tokens.cacheCreationTokens],
      ['Reasoning', tool.tokens.reasoningTokens],
    ] as const) {
      if (amount !== undefined) statItems.push(`<div class="stat"><span class="stat-label">${label}</span><span class="stat-value">${formatTokens(amount)}</span></div>`);
    }
  }
  if (tool.sessions !== undefined) {
    statItems.push(`<div class="stat"><span class="stat-label">Sessions</span><span class="stat-value">${escapeHtml(formatNumber(tool.sessions))}</span></div>`);
  }
  if (tool.messages !== undefined) {
    statItems.push(`<div class="stat"><span class="stat-label">Messages</span><span class="stat-value">${escapeHtml(formatNumber(tool.messages))}</span></div>`);
  }
  for (const extra of tool.extraMetrics) {
    statItems.push(`<div class="stat"><span class="stat-label" title="${escapeHtml(extra.label)}">${escapeHtml(extra.label)}</span><span class="stat-value" title="${escapeHtml(extra.value)}">${escapeHtml(extra.value)}</span></div>`);
  }
  const statsHtml =
    statItems.length > 0 ? `<div class="stats-grid">${statItems.join('')}</div>` : '';

  const tokenMixHtml = renderTokenMixBar(tool);

  const totalModelTokens =
    tool.tokens?.totalTokens ?? tool.models.reduce((sum, m) => sum + m.totalTokens, 0);
  const modelsHtml =
    tool.models.length > 0
      ? `<div class="section">
          <div class="section-title">Models</div>
          <div class="model-list">
            ${tool.models
              .map((m) => {
                const share =
                  totalModelTokens > 0
                    ? Math.min(100, Math.max(0, Math.round((m.totalTokens / totalModelTokens) * 100)))
                    : 0;
                return `<div class="model-item">
                  <div class="model-row">
                    <span class="model-name" title="${escapeHtml(m.model)}">${escapeHtml(m.model)}</span>
                    <span class="model-val">${formatTokens(m.totalTokens)} tok (${share}%)${m.sessions !== undefined ? ` · ${formatNumber(m.sessions)} sess` : ''}${m.requests !== undefined ? ` · ${formatNumber(m.requests)} req` : ''}</span>
                  </div>
                  <div class="model-bar-track">
                    <div class="model-bar-fill" style="width: ${share}%"></div>
                  </div>
                </div>`;
              })
              .join('')}
          </div>
        </div>`
      : '';

  const warningHtml = tool.warning
    ? `<div class="notice-box">${escapeHtml(tool.warning)}</div>`
    : '';

  const errorHtml = tool.error
    ? `<div class="error-box">${escapeHtml(tool.error)}</div>`
    : '';

  const leftCol = [quotasHtml, tokenMixHtml].filter(Boolean).join('');
  const rightCol = [statsHtml, modelsHtml].filter(Boolean).join('');
  const bodyCols = [
    leftCol ? `<div class="detail-col">${leftCol}</div>` : '',
    rightCol ? `<div class="detail-col">${rightCol}</div>` : '',
  ]
    .filter(Boolean)
    .join('');

  const fallbackSummary =
    !bodyCols && !errorHtml && !warningHtml
      ? `<p class="compact-metric">${escapeHtml(tool.summary)}</p>`
      : '';

  const footerItems: string[] = [];
  if (tool.lastActiveAt) {
    footerItems.push(activeLabel(tool.lastActiveAt, now));
  }
  if (tool.dataSources.length > 0) {
    footerItems.push(escapeHtml(tool.dataSources.join(', ')));
  }

  return `<article class="tool-card ${cardAccentClass(tool, config)}" data-tool-id="${escapeHtml(tool.id)}"><div class="detail-head">
      <div class="card-title-group">
        <h2 class="detail-title" title="${escapeHtml(tool.name)}">${escapeHtml(tool.name)}</h2>
        ${tool.plan ? `<span class="pill">${escapeHtml(tool.plan)}</span>` : ''}
      </div>
      <div class="detail-head-actions">
        <span class="badge badge-${tool.status}">${escapeHtml(tool.status === 'ok' ? 'Active' : tool.status)}</span>
      </div>
    </div>
    ${warningHtml}
    ${errorHtml}
    ${bodyCols ? `<div class="detail-body">${bodyCols}</div>` : ''}
    ${fallbackSummary}
    ${footerItems.length > 0 ? `<div class="card-foot">${footerItems.join(' · ')}</div>` : ''}
  </article>`;
}

function renderGroupSection(
  title: string,
  tools: ToolUsage[],
  config: ExtensionConfig,
  now: Date
): string {
  if (tools.length === 0) {
    return '';
  }
  return `<section class="group-section">
    <h3 class="group-heading">${escapeHtml(title)} (${tools.length})</h3>
    <div class="grid">${tools.map((tool) => renderToolCard(tool, config, now)).join('')}</div>
  </section>`;
}

function renderQuotaSetup(config: ExtensionConfig): string {
  const cliProviders = config.enabledProviders.filter(isQuotaCliProvider);
  const claude = config.enabledProviders.includes('claude');
  const gemini = config.enabledProviders.includes('gemini');
  return `<div class="cli-setup">
    <div class="setup-content">
      ${!cliProviders.length && !claude && !gemini ? '<p>Enable a supported provider in Settings to see its CLI setup options.</p>' : ''}
      ${cliProviders.length ? '<p>Live quotas require a trusted workspace and permission in VS Code User Settings.</p>' : ''}
      ${cliProviders.map((id) => {
        const item = QUOTA_CLI_SETUP[id];
        return `<div class="setup-row">
          <div><strong>${escapeHtml(item.name)}</strong><p>${escapeHtml(item.notes)}</p>
            <span class="cli-status" data-cli-status="${id}" role="status">Status not checked</span></div>
          <div class="setup-actions">
            <button type="button" data-cli-action="checkQuotaCli" data-tool="${id}">Check status</button>
            <button type="button" data-cli-action="installQuotaCli" data-tool="${id}">Install CLI</button>
            <button type="button" data-cli-action="loginQuotaCli" data-tool="${id}">Sign in</button>
          </div>
        </div>`;
      }).join('')}
      ${claude ? '<div class="setup-row"><div><strong>Claude Code</strong><p>Claude Code reports quota through an opt-in status line feed.</p></div><div class="setup-actions"><button type="button" data-cli-action="claudeQuotaSetup">Copy setup</button></div></div>' : ''}
      ${gemini ? '<div class="setup-row"><div><strong>Gemini CLI</strong><p>Local activity only. Antigravity reports its own Gemini model quotas.</p></div></div>' : ''}
    </div>
  </div>`;
}

export function renderDashboardHtml(
  snapshot: UsageSnapshot,
  config: ExtensionConfig,
  options: RenderDashboardOptions
): string {
  const now = options.now ?? new Date();
  const visibleTools = config.showUndetectedProviders
    ? snapshot.tools
    : snapshot.tools.filter((t) => t.detected);

  const detectedCount = snapshot.tools.filter((t) => t.detected).length;
  const totalTokens = snapshot.tools.reduce((sum, t) => sum + (t.tokens?.totalTokens ?? 0), 0);
  const totalSessions = snapshot.tools.reduce((sum, t) => sum + (t.sessions ?? 0), 0);
  const peakQuota = snapshot.tools.reduce((max, t) => {
    for (const q of t.quotas) {
      if (q.usedPercent > max) {
        max = q.usedPercent;
      }
    }
    return max;
  }, 0);

  const quotaTracked = visibleTools.filter((t) => t.quotas.length > 0 || t.pendingQuotas?.length);
  const activityOnly = visibleTools.filter((t) => t.quotas.length === 0 && !t.pendingQuotas?.length);

  const noticesHtml =
    snapshot.warnings && snapshot.warnings.length > 0
      ? `<section class="notice-banner" role="status">${snapshot.warnings
          .map((w) => `<div class="notice-banner-item">${escapeHtml(w)}</div>`)
          .join('')}</section>`
      : '';

  const bodyHtml =
    visibleTools.length > 0
      ? [
          renderGroupSection('Quota-Tracked AI Tools', quotaTracked, config, now),
          renderGroupSection('Local Activity & Token Tools', activityOnly, config, now),
        ].join('')
      : '<div class="empty">No supported local AI tools were detected on this machine.</div>';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${escapeHtml(options.nonce)}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AI Status</title>
  <style>${DASHBOARD_CSS}</style>
</head>
<body>
  <header>
    <div>
      <h1>AI Status</h1>
      <div class="subtitle" data-clock="updated">Updated ${escapeHtml(formatRelativeTime(snapshot.collectedAt, now))}</div>
    </div>
    <div class="header-actions">
      <button class="refresh-btn" id="refreshBtn" data-usage-action="refresh" type="button">Refresh</button>
      <button class="refresh-btn" data-usage-action="rescan" type="button">Rescan Local Tools</button>
    </div>
  </header>

  <nav class="dashboard-tabs" role="tablist" aria-label="AI Status views">
    <button id="overviewTab" role="tab" aria-selected="true" aria-controls="overviewPanel" type="button">Overview</button>
    <button id="settingsTab" role="tab" aria-selected="false" aria-controls="settingsPanel" tabindex="-1" type="button">Settings</button>
    <button id="cliTab" role="tab" aria-selected="false" aria-controls="cliPanel" tabindex="-1" type="button">CLI Setup</button>
  </nav>

  <div id="overviewPanel" role="tabpanel" aria-labelledby="overviewTab" tabindex="0">
  <section class="kpi-bar">
    <div class="kpi"><div class="kpi-label">Detected Tools</div><div class="kpi-value">${escapeHtml(formatNumber(detectedCount))}</div></div>
    <div class="kpi"><div class="kpi-label">Observed Tokens</div><div class="kpi-value">${escapeHtml(formatTokens(totalTokens))}</div></div>
    <div class="kpi"><div class="kpi-label">Total Sessions</div><div class="kpi-value">${escapeHtml(formatNumber(totalSessions))}</div></div>
    <div class="kpi"><div class="kpi-label">${config.quotaView === 'remaining' ? 'Lowest Quota Remaining' : 'Peak Quota'}</div><div class="kpi-value">${snapshot.tools.some((tool) => tool.quotas.length > 0) ? formatPercent(quotaViewPercent(peakQuota, config.quotaView)) : '—'}</div></div>
  </section>

  ${noticesHtml}

  <main>${bodyHtml}</main>
  </div>

  <section id="settingsPanel" role="tabpanel" aria-labelledby="settingsTab" tabindex="0" hidden>
    <fieldset class="settings-group">
      <legend>Status Bar</legend>
      <label class="setting-row">
        <span>Quota view</span>
        <select data-setting="quotaView">
          <option value="used"${config.quotaView === 'used' ? ' selected' : ''}>Used</option>
          <option value="remaining"${config.quotaView === 'remaining' ? ' selected' : ''}>Remaining</option>
        </select>
      </label>
      <label class="setting-row">
        <span>Display mode</span>
        <select data-setting="statusBarMode">
          <option value="compact"${config.statusBarMode === 'compact' ? ' selected' : ''}>Compact</option>
          <option value="detailed"${config.statusBarMode === 'detailed' ? ' selected' : ''}>Detailed</option>
        </select>
      </label>
      <label class="setting-row">
        <input type="checkbox" data-setting="showFiveHourUsage"${config.showFiveHourUsage ? ' checked' : ''} />
        Show 5-hour usage
      </label>
      <label class="setting-row">
        <input type="checkbox" data-setting="showWeeklyUsage"${config.showWeeklyUsage ? ' checked' : ''} />
        Show weekly usage
      </label>
    </fieldset>

    <fieldset class="settings-group">
      <legend>Quota Alerts</legend>
      <label class="setting-row">
        <span>Warning threshold (%)</span>
        <input type="number" data-setting="warningThresholdPercent" min="1" max="100" step="any" required value="${escapeHtml(String(config.warningThresholdPercent))}" />
      </label>
      <label class="setting-row">
        <span>Critical threshold (%)</span>
        <input type="number" data-setting="criticalThresholdPercent" min="1" max="100" step="any" required value="${escapeHtml(String(config.criticalThresholdPercent))}" />
      </label>
    </fieldset>

    <fieldset class="settings-group">
      <legend>Local Tools</legend>
      <div class="setting-row">
        <span>Online account quotas: ${config.allowOnlineQuotaChecks
          ? config.autoRefreshLiveQuotas ? 'Manual and automatic checks' : 'Manual checks'
          : 'Disabled'}</span>
        <button class="refresh-btn" id="openQuotaSettings" type="button">Open VS Code Settings</button>
      </div>
      <label class="setting-row">
        <span>Refresh interval (seconds)</span>
        <input type="number" data-setting="refreshIntervalSeconds" min="10" max="3600" step="any" required value="${escapeHtml(String(config.refreshIntervalSeconds))}" />
      </label>
      <label class="setting-row">
        <input type="checkbox" data-setting="showUndetectedProviders"${config.showUndetectedProviders ? ' checked' : ''} />
        Show undetected tools in Dashboard and Explorer
      </label>
      <fieldset class="provider-settings">
        <legend>Enabled tools</legend>
        <div class="provider-grid">
          ${DEFAULT_PROVIDERS.map(({ id, name }) => `
            <label class="setting-row">
              <input type="checkbox" data-provider="${id}"${config.enabledProviders.includes(id) ? ' checked' : ''} />
              ${escapeHtml(name)}
            </label>`).join('')}
        </div>
      </fieldset>
    </fieldset>
  </section>
  <section id="cliPanel" role="tabpanel" aria-labelledby="cliTab" tabindex="0" hidden>
    ${renderQuotaSetup(config)}
  </section>

  <script nonce="${escapeHtml(options.nonce)}">
    const vscode = acquireVsCodeApi();
    const refreshButtons = [...document.querySelectorAll('[data-usage-action]')];
    for (const button of refreshButtons) {
      button.addEventListener('click', () => {
        for (const control of refreshButtons) control.disabled = true;
        button.textContent = button.dataset.usageAction === 'refresh' ? 'Refreshing…' : 'Scanning…';
        vscode.postMessage({ type: button.dataset.usageAction });
      });
    }
    document.getElementById('openQuotaSettings')?.addEventListener('click', () => {
      vscode.postMessage({ type: 'openQuotaSettings' });
    });
    const cliStatuses = new Map([...document.querySelectorAll('[data-cli-status]')]
      .map(element => [element.dataset.cliStatus, element]));
    for (const button of document.querySelectorAll('[data-cli-action]')) {
      button.addEventListener('click', () => {
        if (button.dataset.cliAction === 'checkQuotaCli') {
          button.disabled = true;
          cliStatuses.get(button.dataset.tool).textContent = 'Checking…';
        }
        vscode.postMessage({ type: button.dataset.cliAction, provider: button.dataset.tool });
      });
    }
    for (const [provider, element] of cliStatuses) {
      const status = vscode.getState()?.cliStatuses?.[provider];
      if (typeof status === 'string') element.textContent = status;
    }
    window.addEventListener('message', ({ data }) => {
      if (data?.type === 'cliStatus' && cliStatuses.has(data.provider)) {
        cliStatuses.get(data.provider).textContent = data.status;
        vscode.setState({ ...vscode.getState(), cliStatuses: { ...vscode.getState()?.cliStatuses, [data.provider]: data.status } });
        for (const button of document.querySelectorAll('[data-cli-action="checkQuotaCli"]')) {
          if (button.dataset.tool === data.provider) button.disabled = false;
        }
      }
      if (data?.type === 'usageRefreshComplete') {
        for (const button of refreshButtons) {
          button.disabled = false;
          button.textContent = button.dataset.usageAction === 'refresh' ? 'Refresh' : 'Rescan Local Tools';
        }
      }
      if (data?.type !== 'clock') return;
      for (const element of document.querySelectorAll('[data-clock]')) {
        const label = data.labels[element.dataset.clock];
        if (typeof label === 'string' && element.textContent !== label) element.textContent = label;
      }
    });

    const tabs = Array.from(document.querySelectorAll('.dashboard-tabs [role="tab"]'));
    function selectTab(id, focus = false) {
      for (const tab of tabs) {
        const active = tab.id === id;
        tab.setAttribute('aria-selected', String(active));
        tab.tabIndex = active ? 0 : -1;
        document.getElementById(tab.getAttribute('aria-controls')).hidden = !active;
        if (active && focus) tab.focus();
      }
      vscode.setState({ ...vscode.getState(), activeTab: id });
    }
    const savedTab = vscode.getState()?.activeTab;
    selectTab(tabs.some(tab => tab.id === savedTab) ? savedTab : 'overviewTab');
    for (const [index, tab] of tabs.entries()) {
      tab.addEventListener('click', () => selectTab(tab.id));
      tab.addEventListener('keydown', (event) => {
        let next;
        if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
        if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
        if (event.key === 'Home') next = 0;
        if (event.key === 'End') next = tabs.length - 1;
        if (next === undefined) return;
        event.preventDefault();
        selectTab(tabs[next].id, true);
      });
    }
    for (const control of document.querySelectorAll('[data-setting]')) {
      control.addEventListener('change', () => {
        if (!control.reportValidity()) return;
        const value = control.type === 'checkbox' ? control.checked
          : control.type === 'number' ? control.valueAsNumber
          : control.value;
        vscode.postMessage({ type: 'updateSetting', key: control.dataset.setting, value });
      });
    }
    const providers = Array.from(document.querySelectorAll('[data-provider]'));
    for (const checkbox of providers) {
      checkbox.addEventListener('change', () => {
        const value = providers.filter((provider) => provider.checked).map((provider) => provider.dataset.provider);
        vscode.postMessage({ type: 'updateSetting', key: 'enabledProviders', value });
      });
    }

  </script>
</body>
</html>`;
}
