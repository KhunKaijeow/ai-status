export const DASHBOARD_CSS = `
    :root {
      --bg: var(--vscode-editor-background);
      --fg: var(--vscode-editor-foreground);
      --muted: var(--vscode-descriptionForeground);
      --border: var(--vscode-panel-border, rgba(128,128,128,0.28));
      --card: var(--vscode-sideBar-background, rgba(128,128,128,0.06));
      --hover-bg: var(--vscode-editorHoverWidget-background, #252526);
      --hover-fg: var(--vscode-editorHoverWidget-foreground, #cccccc);
      --hover-border: var(--vscode-editorHoverWidget-border, rgba(128,128,128,0.45));
      --accent: var(--vscode-progressBar-background, #3794ff);
      --warn: var(--vscode-charts-orange, #d29922);
      --crit: var(--vscode-charts-red, #f85149);
      --ok: var(--vscode-charts-green, #3fb950);
      --purple: var(--vscode-charts-purple, #b180d7);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px 24px 48px;
      background: var(--bg);
      color: var(--fg);
      font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, sans-serif);
      font-size: 13px;
      line-height: 1.45;
    }
    header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      margin-bottom: 6px;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--border);
    }
    h1 { margin: 0; font-size: 18px; font-weight: 600; }
    .subtitle { color: var(--muted); font-size: 12px; margin-top: 2px; }
    .header-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    button.refresh-btn {
      background: var(--vscode-button-background, #0e639c);
      color: var(--vscode-button-foreground, #fff);
      border: none;
      border-radius: 5px;
      padding: 6px 12px;
      cursor: pointer;
      font-size: 12px;
      font-weight: 500;
    }
    button.refresh-btn:hover { background: var(--vscode-button-hoverBackground, #1177bb); }
    button.refresh-btn:disabled { opacity: 0.65; cursor: wait; }
    .dashboard-tabs {
      display: flex;
      gap: 16px;
      border-bottom: 1px solid var(--border);
      margin-bottom: 18px;
    }
    .dashboard-tabs button {
      padding: 8px 4px;
      background: transparent;
      border: 0;
      border-bottom: 2px solid transparent;
      color: var(--muted);
      font: inherit;
      cursor: pointer;
    }
    .dashboard-tabs button[aria-selected="true"] {
      border-bottom-color: var(--accent);
      color: var(--fg);
    }
    .dashboard-tabs button:focus-visible, .setting-row :is(input, select):focus-visible {
      outline: 1px solid var(--vscode-focusBorder, var(--accent));
      outline-offset: 2px;
    }
    .settings-group {
      max-width: 560px;
      min-width: 0;
      margin: 0 0 16px;
      padding: 12px 16px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--card);
    }
    .settings-group legend { padding: 0 6px; font-weight: 600; }
    .setting-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 6px 0; cursor: pointer; }
    .setting-row > span { flex: 1; min-width: 150px; }
    .setting-row input { accent-color: var(--accent); }
    .setting-row :is(select, input[type="number"]) {
      width: 112px;
      padding: 4px 6px;
      border: 1px solid var(--vscode-input-border, var(--border));
      color: var(--vscode-input-foreground, var(--fg));
      background: var(--vscode-input-background, var(--bg));
      font: inherit;
    }
    .provider-settings { min-width: 0; margin: 8px 0 0; padding: 0; border: 0; }
    .provider-settings legend { padding: 0; }
    .provider-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(155px, 1fr)); gap: 0 12px; }
    .kpi-bar {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr));
      gap: 12px;
      margin-bottom: 24px;
    }
    .kpi {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 12px 14px;
    }
    .kpi-label { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .kpi-value { font-size: 20px; font-weight: 600; margin-top: 4px; font-variant-numeric: tabular-nums; }
    .group-section { margin-bottom: 26px; }
    .group-heading {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 0 0 12px;
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
    }
    .group-heading::after {
      content: '';
      flex: 1;
      height: 1px;
      background: var(--border);
    }
    .grid {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 14px;
      align-items: start;
    }
    .tool-card {
      background: var(--card);
      border: 1px solid var(--border);
      border-top: 3px solid var(--accent);
      border-radius: 10px;
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      min-width: 0;
      box-shadow: 0 1px 3px rgba(0,0,0,0.08);
    }
    .card-warn { border-top-color: var(--warn); }
    .card-crit { border-top-color: var(--crit); }
    .card-idle { border-top-color: var(--border); }
    .card-title-group { display: flex; align-items: center; gap: 7px; min-width: 0; }
    h2 { margin: 0; font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .pill {
      font-size: 10px;
      text-transform: uppercase;
      padding: 1px 6px;
      border-radius: 999px;
      border: 1px solid var(--border);
      color: var(--muted);
    }
    .badge { font-size: 11px; padding: 2px 8px; border-radius: 999px; font-weight: 500; white-space: nowrap; }
    .badge-ok { background: rgba(63, 185, 80, 0.16); color: var(--ok); }
    .badge-idle { background: rgba(128, 128, 128, 0.16); color: var(--muted); }
    .badge-unavailable { background: rgba(128, 128, 128, 0.12); color: var(--muted); }
    .badge-error { background: rgba(248, 81, 73, 0.16); color: var(--crit); }
    .compact-metric { font-size: 12px; color: var(--muted); margin: 0; }
    .detail-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      padding-bottom: 10px;
      border-bottom: 1px solid var(--border);
    }
    .detail-head-actions {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .detail-title { font-size: 16px; font-weight: 600; }
    .detail-body {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
      gap: 16px;
      align-items: start;
    }
    .detail-col {
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .section { padding-top: 8px; border-top: 1px solid var(--border); }
    .section:first-of-type { border-top: none; padding-top: 0; }
    .section-title { font-size: 11px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 7px; }
    .quota-row { margin-bottom: 9px; }
    .quota-row:last-child { margin-bottom: 0; }
    .quota-header { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-size: 12px; margin-bottom: 5px; }
    .quota-label { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .quota-value { font-variant-numeric: tabular-nums; font-weight: 600; white-space: nowrap; }
    .quota-caption { display: flex; gap: 8px; margin-top: 4px; white-space: nowrap; overflow-x: auto; color: var(--muted); font-size: 11px; }
    .pending-quota { color: var(--muted); font-size: 11px; }
    .quota-meta { font-size: 11px; color: var(--muted); font-weight: 400; }
    .quota-track {
      height: 8px;
      border-radius: 999px;
      background: rgba(128,128,128,0.22);
      overflow: hidden;
    }
    .quota-fill {
      height: 100%;
      border-radius: 999px;
      transition: width 0.25s ease;
    }
    .quota-ok { background: linear-gradient(90deg, var(--ok), #56d364); }
    .quota-warn { background: linear-gradient(90deg, var(--warn), #e3b341); }
    .quota-crit { background: linear-gradient(90deg, var(--crit), #ff7b72); }
    .token-mix-bar {
      display: flex;
      height: 8px;
      border-radius: 999px;
      overflow: hidden;
      background: rgba(128,128,128,0.22);
      margin-bottom: 6px;
      gap: 1px;
    }
    .mix-input { background: var(--accent); }
    .mix-output { background: var(--ok); }
    .mix-cached { background: var(--purple); }
    .token-mix-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      font-size: 11px;
      color: var(--muted);
    }
    .legend-dot {
      display: inline-block;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      margin-right: 4px;
      vertical-align: middle;
    }
    .stats-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
    .stat { background: rgba(128,128,128,0.1); border-radius: 6px; padding: 6px 8px; }
    .stat-label { display: block; font-size: 11px; color: var(--muted); white-space: nowrap; overflow-x: auto; }
    .stat-value { display: block; font-size: 13px; font-weight: 600; margin-top: 1px; font-variant-numeric: tabular-nums; }
    .model-list { display: flex; flex-direction: column; gap: 7px; }
    .model-item { display: flex; flex-direction: column; gap: 3px; }
    .model-row { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; overflow-x: auto; }
    .model-name { min-width: 5ch; }
    .model-name { font-family: var(--vscode-editor-font-family, monospace); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .model-val { color: var(--muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
    .model-bar-track { height: 5px; border-radius: 999px; background: rgba(128,128,128,0.2); overflow: hidden; }
    .model-bar-fill { height: 100%; border-radius: 999px; background: var(--accent); }
    .notice-banner {
      background: rgba(210, 153, 34, 0.1);
      border: 1px solid rgba(210, 153, 34, 0.4);
      border-radius: 8px;
      padding: 10px 14px;
      margin-bottom: 18px;
      color: var(--fg);
      font-size: 12px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .notice-banner-item::before {
      content: 'Note: ';
      color: var(--warn);
      font-weight: 600;
    }
    .notice-box {
      background: rgba(210, 153, 34, 0.1);
      border: 1px solid rgba(210, 153, 34, 0.4);
      border-radius: 6px;
      padding: 6px 8px;
      color: var(--fg);
      font-size: 12px;
    }
    .error-box { background: rgba(248,81,73,0.12); border: 1px solid var(--crit); border-radius: 6px; padding: 6px 8px; color: var(--crit); font-size: 12px; }
    .card-foot { padding-top: 8px; border-top: 1px solid var(--border); color: var(--muted); font-size: 11px; }
    .card-foot, .compact-metric {
      white-space: nowrap;
      overflow-x: auto;
    }
    .notice-banner-item, .notice-box, .error-box { overflow-wrap: anywhere; }
    .cli-setup { margin-bottom: 20px; background: var(--card); border: 1px solid var(--border); border-radius: 8px; padding: 10px 14px; }
    .setup-content > p, .setup-row p { color: var(--muted); margin: 4px 0; }
    .setup-content > p, .setup-row > div:first-child { min-width: 0; overflow-wrap: anywhere; }
    .cli-status { color: var(--muted); font-size: 12px; }
    .setup-row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px 16px; padding: 10px 0; border-top: 1px solid var(--border); }
    .setup-row > div:first-child { flex: 1 1 300px; }
    .setup-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .setup-actions button {
      cursor: pointer;
      border: 1px solid var(--border);
      border-radius: 4px;
      padding: 4px 9px;
      white-space: nowrap;
      color: var(--vscode-button-secondaryForeground, var(--fg));
      background: var(--vscode-button-secondaryBackground, var(--card));
    }
    .setup-actions button:hover { background: var(--vscode-button-secondaryHoverBackground, var(--border)); }
    .setup-actions button:disabled { opacity: 0.65; cursor: wait; }
    @media (max-width: 420px) {
      body { padding: 14px 12px 28px; }
      .dashboard-tabs { gap: 8px; }
    }
    .empty { padding: 32px; text-align: center; color: var(--muted); border: 1px dashed var(--border); border-radius: 8px; }
`;
