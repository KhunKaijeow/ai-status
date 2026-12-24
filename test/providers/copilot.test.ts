import { describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ProviderContext } from '../../src/types.js';
import { copilotProvider } from '../../src/providers/copilot.js';
import { parseCopilotQuota, requestCopilotQuota } from '../../src/providers/copilotQuota.js';
import { cliEnvironment, findInstalledCli } from '../../src/utils/executable.js';

describe('copilotProvider', () => {
  it('skips the VS Code launcher and finds a per-user Windows CLI outside PATH', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-copilot-cli-'));
    try {
      const local = path.join(tmpHome, 'AppData', 'Local');
      const shim = path.join(local, 'VS Code', 'bin', 'copilot-shim');
      const standalone = path.join(local, 'GitHubCopilotCLI');
      await fs.mkdir(shim, { recursive: true });
      await fs.writeFile(path.join(shim, 'copilot.exe'), 'VS Code launcher fixture');
      if (process.platform !== 'win32') {
        const bin = path.join(tmpHome, '.local', 'bin');
        await fs.mkdir(path.dirname(bin));
        await fs.symlink(shim, bin, 'dir');
      }
      expect(await findInstalledCli('copilot', tmpHome, 'win32')).toBeUndefined();
      const portable = path.join(local, 'Microsoft', 'WinGet', 'Packages', 'GitHub.Copilot_Microsoft.Winget.Source');
      await fs.mkdir(portable, { recursive: true });
      await fs.writeFile(path.join(portable, 'copilot.exe'), 'WinGet portable fixture');
      expect(await findInstalledCli('copilot', tmpHome, 'win32')).toBe(await fs.realpath(path.join(portable, 'copilot.exe')));
      await fs.mkdir(standalone);
      const executable = path.join(standalone, 'copilot.exe');
      await fs.writeFile(executable, 'Standalone executable fixture');
      expect(await findInstalledCli('copilot', tmpHome, 'win32')).toBe(await fs.realpath(executable));
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });

  it('passes operating-system settings without workspace paths, loader options or API tokens', () => {
    const env = cliEnvironment('linux', {
      HOME: '/user', LANG: 'en_US.UTF-8', HTTPS_PROXY: 'http://proxy.example',
      PATH: '/workspace/bin', NODE_OPTIONS: '--inspect', LD_PRELOAD: '/workspace/plugin',
      GITHUB_TOKEN: 'fixture', GEMINI_API_KEY: 'fixture', COPILOT_CLI_PATH: '/workspace/copilot',
    });
    expect(env).toEqual({
      HOME: '/user', LANG: 'en_US.UTF-8', HTTPS_PROXY: 'http://proxy.example', PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    });
  });

  it.each([false, true])('reads account quota over stdio (legacy handshake: %s)', async (legacy) => {
    const script = `
      const rpc = require('vscode-jsonrpc/node');
      const server = rpc.createMessageConnection(new rpc.StreamMessageReader(process.stdin), new rpc.StreamMessageWriter(process.stdout));
      let connected = false;
      server.onRequest('${legacy ? 'ping' : 'connect'}', () => {
        connected = true;
        return { protocolVersion: 3 };
      });
      server.onRequest('account.getQuota', (params) => {
        if (!connected || Object.keys(params).length) throw new Error('Expected default signed-in account');
        return { quotaSnapshots: {
          premium_interactions: { entitlementRequests: 300, remainingPercentage: 15, resetDate: '2027-01-01T00:00:00Z' },
          chat: { entitlementRequests: -1, remainingPercentage: 100 },
          completions: { entitlementRequests: 100, remainingPercentage: 0 },
          unknown: { entitlementRequests: 10 }
        } };
      });
      server.listen();
    `;
    const child = spawn(process.execPath, ['-e', script], { stdio: ['pipe', 'pipe', 'ignore'] });
    const response = await requestCopilotQuota(child);
    expect(parseCopilotQuota(response)).toMatchObject([
      { id: 'premium_interactions', label: 'Premium (AIC)', usedPercent: 85, resetsAt: '2027-01-01T00:00:00.000Z' },
      { id: 'completions', usedPercent: 100 },
    ]);
    expect(child.killed).toBe(true);
  });

  it('parses session.shutdown metrics, workspace count and usage totals', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-copilot-'));
    try {
      const s1 = path.join(tmpHome, '.copilot', 'session-state', 'sess-1');
      const s2 = path.join(tmpHome, '.copilot', 'session-state', 'sess-2');
      await fs.mkdir(s1, { recursive: true });
      await fs.mkdir(s2, { recursive: true });

      await fs.writeFile(
        path.join(s1, 'workspace.yaml'),
        'id: sess-1\nupdated_at: 2026-12-23T02:38:43.671Z\n'
      );
      await fs.writeFile(
        path.join(s2, 'workspace.yaml'),
        'id: sess-2\nupdated_at: 2026-12-22T10:00:00.000Z\n'
      );
      await fs.writeFile(
        path.join(s1, 'events.jsonl'),
        [
          JSON.stringify({
            type: 'session.shutdown',
            timestamp: '2026-12-23T02:40:00.000Z',
            data: {
              totalPremiumRequests: 7,
              totalNanoAiu: 1_179_756_000,
              totalApiDurationMs: 55_940,
              tokenDetails: {
                input: { tokenCount: 14_423 },
                cache_read: { tokenCount: 95_488 },
                cache_write: { tokenCount: 0 },
                output: { tokenCount: 5_836 },
              },
              modelMetrics: {
                'mai-code-1.1-flash': {
                  requests: { count: 9, cost: 7 },
                  usage: { inputTokens: 109_911, outputTokens: 5_836, cacheReadTokens: 95_488 },
                },
              },
            },
          }),
        ].join('\n')
      );

      const ctx: ProviderContext = {
        homeDir: tmpHome,
        platform: 'darwin',
        now: new Date('2026-12-23T10:30:00Z'),
        querySqlite: async () => [],
      };

      const result = await copilotProvider.collect(ctx);

      expect(result.detected).toBe(true);
      expect(result.status).toBe('ok');
      expect(result.sessions).toBe(2);
      expect(result.tokens?.inputTokens).toBe(14_423);
      expect(result.tokens?.outputTokens).toBe(5_836);
      expect(result.tokens?.cachedInputTokens).toBe(95_488);
      expect(result.tokens?.totalTokens).toBe(115_747);
      expect(result.quotas).toEqual([]);
      expect(result.models[0]).toMatchObject({
        model: 'mai-code-1.1-flash',
        requests: 9,
        totalTokens: 115_747,
      });
      expect(result.extraMetrics.some((m) => m.label === 'Premium Requests' && m.value === '7')).toBe(true);
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });

  it('caps events.jsonl scanning by file count and file size while preferring most recently modified sessions', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-copilot-caps-'));
    try {
      const stateDir = path.join(tmpHome, '.copilot', 'session-state');
      const makeSession = async (name: string, tokens: number, mtimeOffsetSec: number, pad = '') => {
        const dir = path.join(stateDir, name);
        await fs.mkdir(dir, { recursive: true });
        const eventsPath = path.join(dir, 'events.jsonl');
        await fs.writeFile(
          eventsPath,
          JSON.stringify({
            type: 'session.shutdown',
            timestamp: '2026-12-23T09:00:00.000Z',
            pad,
            data: {
              tokenDetails: {
                input: { tokenCount: tokens },
                output: { tokenCount: 0 },
              },
            },
          })
        );
        const ts = new Date('2026-12-23T09:00:00Z').getTime() / 1000 + mtimeOffsetSec;
        await fs.utimes(eventsPath, ts, ts);
        await fs.utimes(dir, ts, ts);
      };

      await makeSession('sess-old', 100, 0);
      await makeSession('sess-mid', 200, 60);
      await makeSession('sess-new', 300, 120);
      await makeSession('sess-huge', 9999, 180, 'x'.repeat(2000));

      const result = await copilotProvider.collect({
        homeDir: tmpHome,
        platform: 'darwin',
        now: new Date('2026-12-23T10:30:00Z'),
        querySqlite: async () => [],
        scanLimits: { maxFiles: 2, maxFileBytes: 1024 },
      });

      // Total sessions still reflects all 4 directories, while tokens come from top 2 valid recent files (mid + new = 500)
      expect(result.sessions).toBe(4);
      expect(result.tokens?.totalTokens).toBe(500);
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });
});
