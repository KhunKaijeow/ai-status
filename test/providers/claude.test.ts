import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRequire } from 'node:module';
import type { ProviderContext } from '../../src/types.js';
import { claudeProvider } from '../../src/providers/claude.js';
import { readClaudeQuota } from '../../src/providers/claudeQuota.js';

const { writeSnapshot } = createRequire(path.resolve('package.json'))('./resources/claude-quota-statusline.cjs') as {
  writeSnapshot(payload: unknown, homeDir: string, now: number): Promise<string>;
};

function makeContext(homeDir: string): ProviderContext {
  return {
    homeDir,
    platform: 'darwin',
    now: new Date('2026-12-23T10:30:00Z'),
    querySqlite: async () => [],
  };
}

describe('claudeProvider', () => {
  it('uses only unexpired account quota windows sent by Claude Code status line', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-claude-quota-'));
    try {
      const now = new Date('2026-12-23T10:00:00Z');
      await writeSnapshot({
        session_id: 'do-not-store',
        rate_limits: {
          five_hour: { used_percentage: 20, resets_at: now.getTime() / 1000 + 3600 },
          seven_day: { used_percentage: 60, resets_at: now.getTime() / 1000 + 86400 },
        },
      }, tmpHome, now.getTime());
      expect(await fs.readFile(path.join(tmpHome, '.ai-status', 'claude-quota.json'), 'utf8'))
        .not.toContain('do-not-store');
      expect((await readClaudeQuota(tmpHome, now)).map(({ usedPercent }) => usedPercent)).toEqual([20, 60]);
      expect((await readClaudeQuota(tmpHome, new Date(now.getTime() + 3600000))).map(({ id }) => id))
        .toEqual(['seven_day']);
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });
  it('parses stats-cache.json and adds newer non-synthetic project JSONL usage', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-claude-'));
    try {
      const claudeDir = path.join(tmpHome, '.claude');
      const projDir = path.join(claudeDir, 'projects', '-Users-test-app');
      await fs.mkdir(projDir, { recursive: true });

      await fs.writeFile(
        path.join(claudeDir, 'stats-cache.json'),
        JSON.stringify({
          version: 2,
          lastComputedDate: '2026-05-03',
          totalSessions: 3,
          totalMessages: 51,
          dailyActivity: [
            { date: '2026-02-20', messageCount: 17, sessionCount: 1, toolCallCount: 3 },
            { date: '2026-03-04', messageCount: 34, sessionCount: 2, toolCallCount: 9 },
          ],
          modelUsage: {
            'claude-sonnet-4-6': {
              inputTokens: 100,
              outputTokens: 2000,
              cacheReadInputTokens: 300000,
              cacheCreationInputTokens: 40000,
              costUSD: 1.25,
            },
          },
        })
      );

      // Newer session after lastComputedDate
      const jsonl = [
        JSON.stringify({
          timestamp: '2026-06-02T09:23:45.934Z',
          message: { model: '<synthetic>', usage: { input_tokens: 999, output_tokens: 999 } },
        }),
        JSON.stringify({
          timestamp: '2026-06-02T09:25:00.000Z',
          message: {
            model: 'claude-sonnet-4-6',
            usage: {
              input_tokens: 500,
              output_tokens: 1000,
              cache_read_input_tokens: 2000,
              cache_creation_input_tokens: 500,
            },
          },
        }),
      ].join('\n');
      await fs.writeFile(path.join(projDir, 'session-1.jsonl'), jsonl);

      const result = await claudeProvider.collect(makeContext(tmpHome));

      expect(result.detected).toBe(true);
      expect(result.status).toBe('ok');
      expect(result.sessions).toBe(4);
      expect(result.messages).toBe(52);
      expect(result.tokens?.inputTokens).toBe(600);
      expect(result.tokens?.outputTokens).toBe(3000);
      expect(result.tokens?.cachedInputTokens).toBe(302000);
      expect(result.tokens?.cacheCreationTokens).toBe(40500);
      expect(result.tokens?.totalTokens).toBe(346100);
      expect(result.models[0].model).toBe('claude-sonnet-4-6');
      expect(result.extraMetrics.some((m) => m.label === 'Tool Calls' && m.value === '12')).toBe(true);
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });

  it('caps JSONL scanning by file count and file size while preferring most recently modified files', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-claude-caps-'));
    try {
      const projDir = path.join(tmpHome, '.claude', 'projects', '-Users-test-app');
      await fs.mkdir(projDir, { recursive: true });

      const makeLine = (tokens: number, extra = '') =>
        JSON.stringify({
          timestamp: '2026-12-23T09:00:00.000Z',
          extra,
          message: {
            model: 'claude-sonnet-4-6',
            usage: { input_tokens: tokens, output_tokens: 0 },
          },
        });

      const oldFile = path.join(projDir, 'old.jsonl');
      const midFile = path.join(projDir, 'mid.jsonl');
      const newFile = path.join(projDir, 'new.jsonl');
      const hugeFile = path.join(projDir, 'huge.jsonl');

      await fs.writeFile(oldFile, makeLine(100));
      await fs.writeFile(midFile, makeLine(200));
      await fs.writeFile(newFile, makeLine(300));
      await fs.writeFile(hugeFile, makeLine(9999, 'x'.repeat(2000)));

      const base = new Date('2026-12-23T09:00:00Z').getTime() / 1000;
      await fs.utimes(oldFile, base, base);
      await fs.utimes(midFile, base + 60, base + 60);
      await fs.utimes(newFile, base + 120, base + 120);
      await fs.utimes(hugeFile, base + 180, base + 180);

      const result = await claudeProvider.collect({
        ...makeContext(tmpHome),
        scanLimits: { maxFiles: 2, maxFileBytes: 1024 },
      });

      // hugeFile is skipped for exceeding maxFileBytes; oldFile is skipped by maxFiles=2 -> mid(200) + new(300) = 500
      expect(result.tokens?.totalTokens).toBe(500);
      expect(result.sessions).toBe(2);
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });
});
