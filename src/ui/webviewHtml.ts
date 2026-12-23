import type { ExtensionConfig, QuotaWindow, ToolUsage, UsageSnapshot } from '../types.js';
import {
  formatNumber,
  formatPercent,
  formatRelativeReset,
  formatRelativeTime,
  formatTokens,
} from '../utils/format.js';
import { DASHBOARD_CSS } from './webviewStyles.js';

export interface RenderDashboardOptions {
  nonce: string;
  now?: Date;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
  const clamped = Math.min(100, Math.max(0, quota.usedPercent));
  const remaining = Math.max(0, Math.round(100 - clamped));
  const reset = formatRelativeReset(quota.resetsAt, now);
  const cls = quotaSeverityClass(clamped, config);
  const label = quota.accountLabel
    ? `${quota.label} (${quota.accountLabel})`
    : quota.label;
  const meta = [`${remaining}% left`, reset ? `resets ${reset}` : ''].filter(Boolean).join(' · ');

  return `<div class="quota-row">
    <div class="quota-header">
      <span class="quota-label">${escapeHtml(label)}</span>
      <span class="quota-value">${escapeHtml(formatPercent(clamped))} <span class="quota-meta">(${escapeHtml(meta)})</span></span>
    </div>
    <div class="quota-track" role="progressbar" aria-valuenow="${Math.round(clamped)}" aria-valuemin="0" aria-valuemax="100">
      <div class="quota-fill ${cls}" style="width: ${clamped.toFixed(1)}%"></div>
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

function renderPopoverDetails(tool: ToolUsage, config: ExtensionConfig, now: Date): string {
  const quotasHtml =
    tool.quotas.length > 0
      ? `<div class="section">
          <div class="section-title">Quotas &amp; Rate Limits</div>
          ${tool.quotas.map((q) => renderQuotaRow(q, config, now)).join('')}
        </div>`
      : '';

  const statItems: string[] = [];
  if (tool.tokens) {
    statItems.push(`<div class="stat"><span class="stat-label">Total Tokens</span><span class="stat-value">${escapeHtml(formatTokens(tool.tokens.totalTokens))}</span></div>`);
  }
  if (tool.sessions !== undefined) {
    statItems.push(`<div class="stat"><span class="stat-label">Sessions</span><span class="stat-value">${escapeHtml(formatNumber(tool.sessions))}</span></div>`);
  }
  if (tool.messages !== undefined) {
    statItems.push(`<div class="stat"><span class="stat-label">Messages</span><span class="stat-value">${escapeHtml(formatNumber(tool.messages))}</span></div>`);
  }
  for (const extra of tool.extraMetrics) {
    statItems.push(`<div class="stat"><span class="stat-label">${escapeHtml(extra.label)}</span><span class="stat-value">${escapeHtml(extra.value)}</span></div>`);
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
              .slice(0, 5)
              .map((m) => {
                const share =
                  totalModelTokens > 0
                    ? Math.min(100, Math.max(2, Math.round((m.totalTokens / totalModelTokens) * 100)))
                    : 0;
                return `<div class="model-item">
                  <div class="model-row">
                    <span class="model-name">${escapeHtml(m.model)}</span>
                    <span class="model-val">${escapeHtml(formatTokens(m.totalTokens))} tok (${share}%)</span>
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

  const errorHtml = tool.error
    ? `<div class="error-box">${escapeHtml(tool.error)}</div>`
    : '';

  const footerItems: string[] = [];
  if (tool.lastActiveAt) {
    footerItems.push(`Active ${formatRelativeTime(tool.lastActiveAt, now)}`);
  }
  if (tool.dataSources.length > 0) {
    footerItems.push(tool.dataSources.join(', '));
  }

  return `<div class="popover-head">
      <div class="card-title-group">
        <span class="popover-title">${escapeHtml(tool.name)}</span>
        ${tool.plan ? `<span class="pill">${escapeHtml(tool.plan)}</span>` : ''}
      </div>
      <span class="badge badge-${tool.status}">${escapeHtml(tool.status === 'ok' ? 'Active' : tool.status)}</span>
    </div>
    ${errorHtml}
    ${quotasHtml}
    ${statsHtml}
    ${tokenMixHtml}
    ${modelsHtml}
    ${footerItems.length > 0 ? `<div class="card-foot">${escapeHtml(footerItems.join(' · '))}</div>` : ''}`;
}

function renderCompactCard(tool: ToolUsage, config: ExtensionConfig, now: Date): string {
  const statusLabel =
    tool.status === 'ok'
      ? 'Active'
      : tool.status === 'idle'
        ? 'Idle'
        : tool.status === 'error'
          ? 'Error'
          : 'Not Detected';

  const accent = cardAccentClass(tool, config);
  const peakQuota =
    tool.quotas.length > 0
      ? [...tool.quotas].sort((a, b) => b.usedPercent - a.usedPercent)[0]
      : undefined;

  const primaryVisual = peakQuota
    ? renderQuotaRow(peakQuota, config, now)
    : `<p class="compact-metric">${escapeHtml(tool.summary)}</p>`;

  const activeText = tool.lastActiveAt
    ? `Active ${formatRelativeTime(tool.lastActiveAt, now)}`
    : tool.status === 'idle'
      ? 'Idle'
      : 'Local';

  return `<article class="card-compact ${accent}" tabindex="0" data-tool-id="${escapeHtml(tool.id)}">
    <div class="card-head">
      <div class="card-title-group">
        <h2>${escapeHtml(tool.name)}</h2>
        ${tool.plan ? `<span class="pill">${escapeHtml(tool.plan)}</span>` : ''}
      </div>
      <span class="badge badge-${tool.status}">${escapeHtml(statusLabel)}</span>
    </div>
    ${primaryVisual}
    <div class="compact-foot">
      <span>${escapeHtml(activeText)}</span>
      <span class="hover-hint">Hover for details</span>
    </div>
    <template class="card-details-template">${renderPopoverDetails(tool, config, now)}</template>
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
    <div class="grid">${tools.map((tool) => renderCompactCard(tool, config, now)).join('')}</div>
  </section>`;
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

  const quotaTracked = visibleTools.filter((t) => t.quotas.length > 0);
  const activityOnly = visibleTools.filter((t) => t.quotas.length === 0);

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
      <div class="subtitle">Hover any AI tool card to inspect full usage details · Click to pin · Updated ${escapeHtml(formatRelativeTime(snapshot.collectedAt, now))}</div>
    </div>
    <button class="refresh-btn" id="refreshBtn" type="button">Refresh Now</button>
  </header>

  <section class="kpi-bar">
    <div class="kpi"><div class="kpi-label">Detected Tools</div><div class="kpi-value">${escapeHtml(formatNumber(detectedCount))}</div></div>
    <div class="kpi"><div class="kpi-label">Total Tokens</div><div class="kpi-value">${escapeHtml(formatTokens(totalTokens))}</div></div>
    <div class="kpi"><div class="kpi-label">Total Sessions</div><div class="kpi-value">${escapeHtml(formatNumber(totalSessions))}</div></div>
    <div class="kpi"><div class="kpi-label">Peak Quota</div><div class="kpi-value">${escapeHtml(formatPercent(peakQuota))}</div></div>
  </section>

  <main>${bodyHtml}</main>

  <div id="hoverPopover" class="hover-popover" role="tooltip" aria-hidden="true"></div>

  <script nonce="${escapeHtml(options.nonce)}">
    const vscode = acquireVsCodeApi();
    document.getElementById('refreshBtn')?.addEventListener('click', () => {
      vscode.postMessage({ type: 'refresh' });
    });

    const popover = document.getElementById('hoverPopover');
    const cards = Array.from(document.querySelectorAll('.card-compact'));
    let pinnedCard = null;
    let hideTimer = null;

    function positionPopover(card) {
      if (!popover) return;
      const rect = card.getBoundingClientRect();
      const pw = popover.offsetWidth || 360;
      const ph = popover.offsetHeight || 260;
      const pad = 12;
      let left = rect.right + pad;
      if (left + pw > window.innerWidth - pad) {
        left = rect.left - pw - pad;
      }
      if (left < pad) {
        left = Math.max(pad, Math.min(rect.left, window.innerWidth - pw - pad));
      }
      let top = rect.top;
      if (top + ph > window.innerHeight - pad) {
        top = Math.max(pad, window.innerHeight - ph - pad);
      }
      popover.style.left = left + 'px';
      popover.style.top = top + 'px';
    }

    function showForCard(card) {
      if (!popover) return;
      clearTimeout(hideTimer);
      const tpl = card.querySelector('.card-details-template');
      if (!tpl) return;
      popover.innerHTML = '';
      popover.appendChild(tpl.content.cloneNode(true));
      popover.classList.add('visible');
      popover.setAttribute('aria-hidden', 'false');
      positionPopover(card);
    }

    function scheduleHide() {
      if (pinnedCard) return;
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        if (!popover || pinnedCard) return;
        popover.classList.remove('visible');
        popover.setAttribute('aria-hidden', 'true');
      }, 140);
    }

    for (const card of cards) {
      card.addEventListener('mouseenter', () => {
        if (!pinnedCard) showForCard(card);
      });
      card.addEventListener('mouseleave', () => scheduleHide());
      card.addEventListener('focusin', () => {
        if (!pinnedCard) showForCard(card);
      });
      card.addEventListener('click', (e) => {
        e.stopPropagation();
        if (pinnedCard === card) {
          pinnedCard.classList.remove('pinned');
          pinnedCard = null;
          scheduleHide();
        } else {
          if (pinnedCard) pinnedCard.classList.remove('pinned');
          pinnedCard = card;
          card.classList.add('pinned');
          showForCard(card);
        }
      });
    }

    popover?.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    popover?.addEventListener('mouseleave', () => scheduleHide());
    document.addEventListener('click', () => {
      if (pinnedCard) {
        pinnedCard.classList.remove('pinned');
        pinnedCard = null;
        scheduleHide();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && pinnedCard) {
        pinnedCard.classList.remove('pinned');
        pinnedCard = null;
        scheduleHide();
      }
    });
  </script>
</body>
</html>`;
}
