import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ProviderContext } from '../../src/types.js';
import { codexProvider } from '../../src/providers/codex.js';

function makeContext(
  homeDir: string,
  overrides: Partial<ProviderContext> = {}
): ProviderContext {
  return {
    homeDir,
    platform: 'darwin',
    now: new Date('2026-12-23T10:30:00Z'),
    querySqlite: async () => [],
    orcaReadings: {},
    ...overrides,
  };
}

describe('codexProvider', () => {
  it('collects thread totals from sqlite and live rate limits from rollout JSONL', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-codex-'));
    try {
      const sessionDir = path.join(tmpHome, '.codex', 'sessions', '2026', '12', '23');
      await fs.mkdir(sessionDir, { recursive: true });
      await fs.writeFile(path.join(tmpHome, '.codex', 'state_5.sqlite'), '');

      const rolloutLine1 = JSON.stringify({
        type: 'session_meta',
        payload: { id: 'sess-1', timestamp: '2026-12-23T10:09:20Z', model_provider: 'openai' },
      });
      const rolloutLine2 = JSON.stringify({
        type: 'event_msg',
        timestamp: '2026-12-23T10:15:00Z',
        payload: {
          type: 'token_count',
          info: {
            total_token_usage: {
              input_tokens: 15000,
              cached_input_tokens: 5000,
              output_tokens: 600,
              reasoning_output_tokens: 300,
              total_tokens: 15600,
            },
            model_context_window: 258400,
          },
          rate_limits: {
            limit_id: 'codex',
            plan_type: 'plus',
            primary: { used_percent: 14, window_minutes: 300, resets_at: 1798009612 },
            secondary: { used_percent: 6, window_minutes: 10080, resets_at: 1798441384 },
          },
        },
      });
      await fs.writeFile(
        path.join(sessionDir, 'rollout-2026-12-23T10-09-20-test.jsonl'),
        `${rolloutLine1}\n${rolloutLine2}\n`
      );

      const ctx = makeContext(tmpHome, {
        querySqlite: async (_dbPath, sql) => {
          if (sql.includes('GROUP BY')) {
            return [
              { model: 'gpt-5.6-luna', session_count: 29, total_tokens: 351_595_829 },
              { model: 'codex-auto-review', session_count: 104, total_tokens: 144_709_129 },
            ] as never;
          }
          return [
            { thread_count: 181, total_tokens: 502_566_488, max_updated_at: 1797995621 },
          ] as never;
        },
      });

      const result = await codexProvider.collect(ctx);

      expect(result.detected).toBe(true);
      expect(result.status).toBe('ok');
      expect(result.plan).toBe('plus');
      expect(result.sessions).toBe(181);
      expect(result.tokens?.totalTokens).toBe(502_566_488);
      expect(result.quotas).toHaveLength(2);
      expect(result.quotas[0]).toMatchObject({ label: '5h Session', usedPercent: 14 });
      expect(result.quotas[1]).toMatchObject({ label: 'Weekly', usedPercent: 6 });
      expect(result.models[0]).toMatchObject({ model: 'gpt-5.6-luna', totalTokens: 351_595_829 });
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });

  it('returns undetected when no codex files or readings exist', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-codex-empty-'));
    try {
      const result = await codexProvider.collect(makeContext(tmpHome));
      expect(result.detected).toBe(false);
      expect(result.status).toBe('unavailable');
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });
});
