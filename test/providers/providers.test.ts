import { describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ProviderContext } from '../../src/types.js';
import { antigravityProvider } from '../../src/providers/antigravity.js';
import { geminiProvider } from '../../src/providers/gemini.js';
import { orcaProvider } from '../../src/providers/orca.js';
import { cursorProvider } from '../../src/providers/cursor.js';
import { opencodeProvider } from '../../src/providers/opencode.js';
import { collectAllUsage } from '../../src/providers/index.js';
import * as orcaReadings from '../../src/utils/orcaReadings.js';

describe('other local AI tool providers', () => {
  it('only loads Orca readings when a selected provider uses them', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-orca-selection-'));
    const loadReadings = vi.spyOn(orcaReadings, 'loadOrcaUsageReadings').mockResolvedValue({});
    try {
      const options = { homeDir: tmpHome, platform: 'darwin' as const };
      const disabled = await collectAllUsage({ ...options, enabledProviders: [] });
      expect(disabled.tools).toEqual([]);

      const localOnly = await collectAllUsage({ ...options, enabledProviders: ['gemini'] });
      expect(localOnly.tools.map(({ id }) => id)).toEqual(['gemini']);
      expect(loadReadings).not.toHaveBeenCalled();

      await collectAllUsage({ ...options, enabledProviders: ['codex', 'claude'] });
      expect(loadReadings).toHaveBeenCalledExactlyOnceWith(tmpHome, 'darwin');
    } finally {
      loadReadings.mockRestore();
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });

  it('antigravityProvider combines Orca quotas and local conversation counts', async () => {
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
        orcaReadings: {
          antigravity: [
            {
              provider: 'antigravity',
              account: 'acct-1',
              metric: 'gemini-5h',
              windowMinutes: 300,
              recordedAt: '2026-12-23T10:20:00Z',
              usedPercent: 2,
              resetsAt: '2026-12-23T15:20:00Z',
            },
            {
              provider: 'antigravity',
              account: 'acct-1',
              metric: 'gemini-weekly',
              windowMinutes: 10080,
              recordedAt: '2026-12-23T10:20:00Z',
              usedPercent: 34,
              resetsAt: '2026-12-24T15:00:00Z',
            },
          ],
        },
      };

      const result = await antigravityProvider.collect(ctx);
      expect(result.detected).toBe(true);
      expect(result.sessions).toBe(2);
      expect(result.quotas).toHaveLength(2);
      expect(result.quotas.find((q) => q.id === 'gemini-weekly')?.usedPercent).toBe(34);
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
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
        orcaReadings: {},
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
        orcaReadings: {},
        scanLimits: { maxFiles: 2, maxFileBytes: 1024 },
      });

      expect(result.sessions).toBe(4);
      expect(result.tokens?.totalTokens).toBe(500);
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });

  it('reads installed Orca stats and stops detecting Orca after removal even with retained data', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-orca-'));
    const localAppData = path.join(tmpHome, 'AppData', 'Local');
    const roamingAppData = path.join(tmpHome, 'AppData', 'Roaming');
    vi.stubEnv('LOCALAPPDATA', localAppData);
    vi.stubEnv('APPDATA', roamingAppData);
    vi.stubEnv('ProgramFiles', path.join(tmpHome, 'Program Files'));
    vi.stubEnv('ProgramFiles(x86)', path.join(tmpHome, 'Program Files (x86)'));
    try {
      const appDir = path.join(localAppData, 'Programs', 'Orca');
      const executable = path.join(appDir, 'Orca.exe');
      await fs.mkdir(appDir, { recursive: true });
      await fs.writeFile(executable, 'installation fixture');
      const orcaDir = path.join(roamingAppData, 'orca');
      await fs.mkdir(orcaDir, { recursive: true });
      await fs.writeFile(
        path.join(orcaDir, 'orca-stats.json'),
        JSON.stringify({
          schemaVersion: 1,
          aggregates: {
            totalAgentsSpawned: 16,
            totalPRsCreated: 2,
            totalAgentTimeMs: 435_844,
            firstEventAt: 1797994162314,
          },
        })
      );
      await fs.writeFile(path.join(orcaDir, 'agent-session-domain.db'), '');

      const context: ProviderContext = {
        homeDir: tmpHome,
        platform: 'win32',
        now: new Date('2026-12-23T10:30:00Z'),
        querySqlite: async () => [{ count: 7 }] as never,
        orcaReadings: { codex: [], antigravity: [] },
      };
      const result = await orcaProvider.collect(context);

      expect(result.detected).toBe(true);
      expect(result.sessions).toBe(16);
      expect(result.extraMetrics.some((m) => m.label === 'Agent Time' && m.value === '7m 16s')).toBe(true);
      expect(result.extraMetrics.some((m) => m.label === 'Active Sessions' && m.value === '7')).toBe(true);

      await fs.unlink(executable);
      expect(await orcaProvider.collect(context)).toMatchObject({
        detected: false,
        status: 'unavailable',
        dataSources: [],
      });
      expect(await fs.readFile(path.join(orcaDir, 'orca-stats.json'), 'utf8')).toContain('totalAgentsSpawned');
    } finally {
      vi.unstubAllEnvs();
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
        orcaReadings: {},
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
        orcaReadings: {},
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
