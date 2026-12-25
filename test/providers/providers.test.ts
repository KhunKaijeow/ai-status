import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ProviderContext } from '../../src/types.js';
import { antigravityProvider } from '../../src/providers/antigravity.js';
import { parseAntigravityQuota } from '../../src/providers/antigravityQuota.js';
import { LiveQuotaCache, readUserQuotaPreferences } from '../../src/utils/liveQuotas.js';
import { geminiProvider } from '../../src/providers/gemini.js';
import { cursorProvider } from '../../src/providers/cursor.js';
import { opencodeProvider } from '../../src/providers/opencode.js';
import { collectAllUsage } from '../../src/providers/index.js';

describe('other local AI tool providers', () => {
  it('ignores workspace quota permission and blocks online checks until the user opts in', async () => {
    const workspaceOverride = () => ({ globalValue: undefined, defaultValue: true, workspaceValue: true, workspaceFolderValue: true });
    expect(readUserQuotaPreferences(workspaceOverride)).toEqual({
      allowOnlineQuotaChecks: false, autoRefreshLiveQuotas: false,
    });
    expect(readUserQuotaPreferences((key) => ({ globalValue: key === 'allowOnlineQuotaChecks' }))).toEqual({
      allowOnlineQuotaChecks: true, autoRefreshLiveQuotas: false,
    });
    expect(readUserQuotaPreferences(() => ({ globalValue: true, workspaceValue: false }))).toEqual({
      allowOnlineQuotaChecks: true, autoRefreshLiveQuotas: true,
    });

    const cache = new LiveQuotaCache();
    let cliCalls = 0;
    const load = async () => { cliCalls += 1; return { quotas: [] }; };
    await cache.read('copilot', load, 'disabled', new Date());
    expect(cliCalls).toBe(0);
  });

  it('collects local activity without starting SQLite or live quota checks in Restricted Mode', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-restricted-'));
    try {
      const db = path.join(tmpHome, 'state.sqlite');
      await fs.writeFile(db, '');
      let cliCalls = 0;
      const snapshot = await collectAllUsage({
        homeDir: tmpHome,
        canRunCli: () => false,
        checkSqlite: async () => { cliCalls += 1; return { available: true }; },
        querySqlite: async () => { cliCalls += 1; return []; },
        readLiveQuotas: async (_id, load) => { cliCalls += 1; return load(); },
        providers: [{
          id: 'copilot', name: 'Copilot',
          async collect(ctx) {
            await ctx.querySqlite(db, 'SELECT 1');
            const live = await ctx.readLiveQuotas?.('copilot', async () => {
              cliCalls += 1;
              return { quotas: [] };
            });
            return {
              id: 'copilot', name: 'Copilot', detected: true, status: 'ok', summary: 'Local activity',
              sessions: 2, quotas: live?.quotas ?? [], models: [], extraMetrics: [], dataSources: [],
            };
          },
        }],
      });
      expect(cliCalls).toBe(0);
      expect(snapshot.tools[0]).toMatchObject({ sessions: 2, quotas: [] });
      expect(snapshot.warnings?.[0]).toContain('Restricted Mode');
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });

  it('reads Antigravity model-group windows without guessing at count or missing limits', async () => {
    const quotas = parseAntigravityQuota({ status: 'SUCCESS', command: { data: { groups: [{
      name: 'Gemini models',
      buckets: [
        { id: 'gemini-5h', window: '5h', remaining_fraction: 0.75, reset_time: '2027-01-01T01:00:00Z' },
        { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.5 },
        { id: 'count', remaining_count: 10 },
        { id: 'invalid', remaining_fraction: -1 },
      ],
    }] } } });
    expect(quotas).toMatchObject([
      { id: 'gemini-5h', label: 'Gemini models 5h', windowMinutes: 300, usedPercent: 25, resetsAt: '2027-01-01T01:00:00.000Z' },
      { id: 'gemini-weekly', windowMinutes: 10080, usedPercent: 50 },
    ]);
    expect(parseAntigravityQuota({ status: 'ERROR' })).toEqual([]);

    const cache = new LiveQuotaCache();
    let reads = 0;
    const load = async () => { reads += 1; return { quotas }; };
    const check = (mode: 'manual' | 'automatic' | 'cached', elapsed = 0) =>
      cache.read('antigravity', load, mode, new Date(Date.parse('2027-01-01T00:57:00Z') + elapsed));
    expect((await check('cached')).quotas).toEqual([]);
    expect((await check('manual')).quotas).toEqual(quotas);
    expect((await check('automatic', 60_000)).quotas).toEqual(quotas);
    expect(reads).toBe(1);
    expect((await check('cached', 240_000)).quotas).toEqual([quotas[1]]);
    expect((await check('automatic', 300_000)).quotas).toEqual([quotas[1]]);
    expect(reads).toBe(2);
  });

  it('antigravityProvider reports local conversation counts without quota data', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-agy-'));
    try {
      const convDir = path.join(tmpHome, '.gemini', 'antigravity', 'conversations');
      const brainDir = path.join(tmpHome, '.gemini', 'antigravity', 'brain', 'conv-1');
      await fs.mkdir(convDir, { recursive: true });
      await fs.mkdir(brainDir, { recursive: true });
      await fs.writeFile(path.join(convDir, 'conv-1.db'), '');
      await fs.writeFile(path.join(convDir, 'conv-2.db'), '');

      const ctx: ProviderContext = {
        homeDir: tmpHome,
        platform: 'darwin',
        now: new Date('2026-12-23T10:30:00Z'),
        querySqlite: async () => [],
      };

      const result = await antigravityProvider.collect(ctx);
      expect(result.detected).toBe(true);
      expect(result.sessions).toBe(2);
      expect(result.quotas).toEqual([]);
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });

  it('retries a transient quota failure once before caching the startup reading', async () => {
    const cache = new LiveQuotaCache();
    const now = new Date('2026-12-23T10:30:00Z');
    const quotas = [{ id: 'weekly', label: 'Weekly', usedPercent: 15 }];
    let attempts = 0;
    const load = async () => ++attempts === 1
      ? { quotas: [], warning: 'Credential store unavailable', retryable: true }
      : { quotas };

    expect((await cache.read('antigravity', load, 'manual', now)).quotas).toEqual(quotas);
    expect((await cache.read('antigravity', load, 'cached', now)).quotas).toEqual(quotas);
    expect(attempts).toBe(2);
  });

  it('geminiProvider counts sessions, projects, messages, and optional tokens', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-gemini-'));
    try {
      const chatsDir = path.join(tmpHome, '.gemini', 'tmp', 'my-proj', 'chats');
      await fs.mkdir(chatsDir, { recursive: true });
      await fs.writeFile(
        path.join(chatsDir, 'session-2026-06-22.jsonl'),
        [
          JSON.stringify({ sessionId: 's1', startTime: '2026-06-22T06:44:00Z', lastUpdated: '2026-06-22T06:45:00Z' }),
          JSON.stringify({
            $set: {
              lastUpdated: '2026-06-22T06:50:00Z',
              messages: [
                { id: 'm1', type: 'user', timestamp: '2026-06-22T06:44:10Z' },
                {
                  id: 'm2',
                  type: 'gemini',
                  model: 'gemini-2.5-pro',
                  tokens: { input: 1000, output: 250, cached: 500, total: 1750 },
                  timestamp: '2026-06-22T06:45:00Z',
                },
              ],
            },
          }),
        ].join('\n')
      );

      const result = await geminiProvider.collect({
        homeDir: tmpHome,
        platform: 'darwin',
        now: new Date('2026-12-23T10:30:00Z'),
        querySqlite: async () => [],
      });

      expect(result.detected).toBe(true);
      expect(result.sessions).toBe(1);
      expect(result.messages).toBe(2);
      expect(result.tokens?.totalTokens).toBe(1750);
      expect(result.models[0]).toMatchObject({ model: 'gemini-2.5-pro', totalTokens: 1750 });
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });

  it('geminiProvider caps session file scanning by count and size while preferring most recently modified files', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-gemini-caps-'));
    try {
      const chatsDir = path.join(tmpHome, '.gemini', 'tmp', 'proj-a', 'chats');
      await fs.mkdir(chatsDir, { recursive: true });

      const writeSess = async (name: string, tokens: number, mtimeOffsetSec: number, pad = '') => {
        const filePath = path.join(chatsDir, name);
        await fs.writeFile(
          filePath,
          JSON.stringify({
            pad,
            messages: [
              {
                id: 'm1',
                type: 'gemini',
                model: 'gemini-2.5-pro',
                tokens: { input: tokens, output: 0, total: tokens },
              },
            ],
          })
        );
        const ts = new Date('2026-12-23T09:00:00Z').getTime() / 1000 + mtimeOffsetSec;
        await fs.utimes(filePath, ts, ts);
      };

      await writeSess('session-old.jsonl', 100, 0);
      await writeSess('session-mid.jsonl', 200, 60);
      await writeSess('session-new.jsonl', 300, 120);
      await writeSess('session-huge.jsonl', 9999, 180, 'x'.repeat(2000));

      const result = await geminiProvider.collect({
        homeDir: tmpHome,
        platform: 'darwin',
        now: new Date('2026-12-23T10:30:00Z'),
        querySqlite: async () => [],
        scanLimits: { maxFiles: 2, maxFileBytes: 1024 },
      });

      expect(result.sessions).toBe(4);
      expect(result.tokens?.totalTokens).toBe(500);
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });

  it('cursorProvider and opencodeProvider read sqlite stats and project folders', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-cur-oc-'));
    try {
      await fs.mkdir(path.join(tmpHome, '.cursor', 'projects', 'p1'), { recursive: true });
      await fs.mkdir(path.join(tmpHome, '.cursor', 'ai-tracking'), { recursive: true });
      await fs.writeFile(path.join(tmpHome, '.cursor', 'ai-tracking', 'ai-code-tracking.db'), '');

      await fs.mkdir(path.join(tmpHome, '.local', 'share', 'opencode'), { recursive: true });
      await fs.writeFile(path.join(tmpHome, '.local', 'share', 'opencode', 'opencode.db'), '');

      const cursorRes = await cursorProvider.collect({
        homeDir: tmpHome,
        platform: 'darwin',
        now: new Date('2026-12-23T10:30:00Z'),
        querySqlite: async (_db, sql) => {
          if (sql.includes('scored_commits')) {
            return [{ commits: 4, ai_lines: 320, human_lines: 180 }] as never;
          }
          return [{ count: 3 }] as never;
        },
      });

      expect(cursorRes.detected).toBe(true);
      expect(cursorRes.sessions).toBe(3);
      expect(cursorRes.extraMetrics.some((m) => m.label === 'Scored Commits' && m.value === '4')).toBe(true);

      const ocRes = await opencodeProvider.collect({
        homeDir: tmpHome,
        platform: 'darwin',
        now: new Date('2026-12-23T10:30:00Z'),
        querySqlite: async (_db, sql) => {
          if (sql.includes('sqlite_master')) {
            return [{ session_table: 'session_v2', message_table: 'session_message' }] as never;
          }
          if (sql.includes('session_v2')) {
            return [{ count: 5, latest: 1797995000000 }] as never;
          }
          if (sql.includes('session_message')) {
            return [{ count: 24 }] as never;
          }
          return [] as never;
        },
      });

      expect(ocRes.detected).toBe(true);
      expect(ocRes.sessions).toBe(5);
      expect(ocRes.messages).toBe(24);
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });

  it('collectAllUsage isolates provider failures and respects enabledProviders filter', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-agg-'));
    try {
      const snapshot = await collectAllUsage({
        homeDir: tmpHome,
        platform: 'darwin',
        enabledProviders: ['codex', 'claude'],
        providers: [
          {
            id: 'codex',
            name: 'Codex',
            collect: async () => {
              throw new Error('boom');
            },
          },
          {
            id: 'claude',
            name: 'Claude Code',
            collect: async () => ({
              id: 'claude',
              name: 'Claude Code',
              detected: true,
              status: 'ok',
              summary: '3 sessions',
              sessions: 3,
              quotas: [],
              models: [],
              extraMetrics: [],
              dataSources: [],
            }),
          },
        ],
      });

      expect(snapshot.tools).toHaveLength(2);
      expect(snapshot.tools[0]).toMatchObject({ id: 'codex', status: 'error', error: 'boom' });
      expect(snapshot.tools[1]).toMatchObject({ id: 'claude', status: 'ok', sessions: 3 });
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });

  it('surfaces a non-intrusive warning when sqlite3 CLI is unavailable and a provider queries an existing DB', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-nosqlite-'));
    try {
      const dbDir = path.join(tmpHome, '.cursor', 'ai-tracking');
      await fs.mkdir(dbDir, { recursive: true });
      await fs.writeFile(path.join(dbDir, 'ai-code-tracking.db'), '');

      const snapshot = await collectAllUsage({
        homeDir: tmpHome,
        platform: 'darwin',
        enabledProviders: ['cursor', 'claude'],
        checkSqlite: async () => ({
          available: false,
          reason: 'sqlite3 CLI (>= 3.33) not found in PATH.',
        }),
      });

      const cursorTool = snapshot.tools.find((t) => t.id === 'cursor');
      expect(cursorTool?.detected).toBe(true);
      expect(cursorTool?.status).not.toBe('error');
      expect(cursorTool?.warning).toContain('sqlite3');
      expect(snapshot.warnings).toHaveLength(1);
      expect(snapshot.warnings?.[0]).toContain('Cursor');
      expect(snapshot.warnings?.[0]).toContain('3.33');
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });

  it('does not emit sqlite3 warnings when no provider needs to read a local SQLite database', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-nosqlite-unused-'));
    try {
      await fs.mkdir(path.join(tmpHome, '.claude'), { recursive: true });

      const snapshot = await collectAllUsage({
        homeDir: tmpHome,
        platform: 'darwin',
        enabledProviders: ['claude'],
        checkSqlite: async () => ({
          available: false,
          reason: 'sqlite3 CLI (>= 3.33) not found in PATH.',
        }),
      });

      expect(snapshot.warnings).toBeUndefined();
      expect(snapshot.tools[0].warning).toBeUndefined();
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });
});
