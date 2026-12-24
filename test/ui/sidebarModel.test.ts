import { describe, expect, it } from 'vitest';
import type { ExtensionConfig, ToolUsage } from '../../src/types.js';
import {
  buildToolDescription,
  buildToolTooltipMarkdown,
} from '../../src/ui/sidebarModel.js';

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

const sampleTool: ToolUsage = {
  id: 'codex',
  name: 'Codex',
  detected: true,
  status: 'ok',
  plan: 'plus',
  summary: '5h Session 14% · 502.6M tokens',
  sessions: 181,
  tokens: { totalTokens: 502_566_488 },
  quotas: [
    {
      id: 'session',
      label: '5h Session',
      usedPercent: 14,
      resetsAt: '2026-12-23T14:30:00Z',
    },
    {
      id: 'weekly',
      label: 'Weekly',
      usedPercent: 80,
      resetsAt: '2026-12-28T10:30:00Z',
    },
  ],
  models: [
    { model: 'gpt-5.6-luna', totalTokens: 351_595_829, sessions: 29 },
    { model: 'codex-auto-review', totalTokens: 150_970_659, sessions: 104 },
  ],
  extraMetrics: [{ label: 'Plan', value: 'plus' }],
  lastActiveAt: '2026-12-23T10:15:00Z',
  dataSources: ['~/.codex/state_5.sqlite'],
};

describe('sidebarModel', () => {
  it('builds a clean concise description for flat hover-first sidebar items', () => {
    const desc = buildToolDescription(sampleTool);
    expect(desc).toBe('80% · 502.6M tok');
    expect(desc).not.toMatch(/[█░]/);
  });

  it('renders rich per-tool hover Markdown tooltip with spaced tables, centered SVG bars, and actions', () => {
    const now = new Date('2026-12-23T10:30:00Z');
    const md = buildToolTooltipMarkdown(sampleTool, config, now);

    expect(md).not.toMatch(/[█░]/);
    expect(md).toContain('### **Codex**');
    expect(md).toContain('<table>');
    expect(md).toContain('&nbsp;&nbsp;');
    expect(md).toContain('<img src="data:image/svg+xml;base64,');
    expect(md).toContain('width="96" height="10"');
    expect(md).toContain('#3fb950');
    expect(md).toContain('#d29922');
    expect(md).toContain('5h Session');
    expect(md).toContain('Weekly');
    expect(md).toContain('gpt-5.6-luna');
    expect(md).toContain('`~/.codex/state_5.sqlite`');
    expect(md).toContain('command:aiStatus.openDashboard');
  });

  it('includes a non-intrusive note in tool tooltip when a tool warning is present', () => {
    const md = buildToolTooltipMarkdown(
      { ...sampleTool, warning: 'SQLite metrics unavailable (sqlite3 >= 3.33 required)' },
      config,
      new Date('2026-12-23T10:30:00Z')
    );
    expect(md).toContain('Note:');
    expect(md).toContain('sqlite3');
  });
});
