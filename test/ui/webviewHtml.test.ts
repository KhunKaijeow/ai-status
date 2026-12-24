import { describe, expect, it } from 'vitest';
import type { ExtensionConfig, UsageSnapshot } from '../../src/types.js';
import { renderDashboardHtml } from '../../src/ui/webviewHtml.js';

const config: ExtensionConfig = {
  refreshIntervalSeconds: 60,
  statusBarMode: 'compact',
  enabledProviders: ['codex', 'claude'],
  showFiveHourUsage: true,
  showWeeklyUsage: true,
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
    expect(html).toContain('card-compact');
    expect(html).toContain('role="button"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('id="detailPanel"');
    expect(html).toContain('detail-close-btn');
    expect(html).toContain('card-details-template');
    expect(html).toContain('Click for details');
    expect(html).toContain("e.key === 'Enter' || e.key === ' '");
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
    // Hidden because showUndetectedProviders is false
    expect(html).not.toContain('Claude Code');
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
