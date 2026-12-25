import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import type { ProviderContext } from '../../src/types.js';
import { codexProvider } from '../../src/providers/codex.js';
import { parseCodexAccountQuota, requestCodexAccountQuota } from '../../src/providers/codexQuota.js';

function makeContext(
  homeDir: string,
  overrides: Partial<ProviderContext> = {}
): ProviderContext {
  return {
    homeDir,
    platform: 'darwin',
    now: new Date('2026-12-23T10:30:00Z'),
    querySqlite: async () => [],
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
            primary: { used_percent: 14, window_minutes: 300, resets_at: Date.parse('2026-12-23T11:00:00Z') / 1000 },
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

      const afterReset = new Date('2026-12-23T11:30:00Z');
      const stale = await codexProvider.collect({ ...ctx, now: afterReset });
      expect(stale.quotas.map(quota => quota.id)).toEqual(['weekly']);
      expect(stale.pendingQuotas).toEqual([{
        id: 'session', label: '5h Session', resetsAt: '2026-12-23T11:00:00.000Z', observedAt: '2026-12-23T10:15:00Z',
      }]);
      const refreshed = await codexProvider.collect({
        ...ctx,
        now: afterReset,
        readLiveQuotas: async () => ({
          quotas: parseCodexAccountQuota({
            rateLimits: { primary: { usedPercent: 0, windowDurationMins: 300, resetsAt: Date.parse('2026-12-23T16:00:00Z') / 1000 } },
          }, afterReset),
        }),
      });
      expect(refreshed.quotas).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'session', usedPercent: 0, source: 'Codex App Server' }),
        expect.objectContaining({ id: 'weekly', usedPercent: 6 }),
      ]));
      expect(refreshed.pendingQuotas).toBeUndefined();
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

it('requests only account rate limits after initializing Codex App Server', async () => {
  const child = spawn(process.execPath, ['-e', `
    const expected = ['initialize', 'initialized', 'account/rateLimits/read'];
    require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
      const message = JSON.parse(line);
      if (message.method !== expected.shift()) process.exit(1);
      if (message.id === 1) console.log(JSON.stringify({ id: 1, result: {} }));
      if (message.id === 2) console.log(JSON.stringify({
        id: 2, result: { rateLimits: { primary: { usedPercent: 12, windowDurationMins: 300 } } },
      }));
    });
  `], { stdio: ['pipe', 'pipe', 'ignore'] });
  const response = await requestCodexAccountQuota(child);
  expect(parseCodexAccountQuota(response, new Date('2026-12-23T11:30:00Z'))).toMatchObject([
    { id: 'session', usedPercent: 12, observedAt: '2026-12-23T11:30:00.000Z' },
  ]);
});
