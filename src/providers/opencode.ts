import * as path from 'node:path';
import type { ProviderContext, ToolUsage, UsageProvider } from '../types.js';
import { getXdgDataDir, pathExists, pickLatestIso, safeStat } from '../utils/fs.js';
import { formatNumber } from '../utils/format.js';

interface SessionRow extends Record<string, unknown> {
  count: number;
  latest: number | null;
}

interface CountRow extends Record<string, unknown> {
  count: number;
}

function toIso(ts: number | null | undefined): string | undefined {
  if (!ts || !Number.isFinite(ts) || ts <= 0) {
    return undefined;
  }
  const ms = ts > 1e12 ? ts : ts * 1000;
  return new Date(ms).toISOString();
}

export const opencodeProvider: UsageProvider = {
  id: 'opencode',
  name: 'OpenCode',

  async collect(ctx: ProviderContext): Promise<ToolUsage> {
    const opencodeDir = path.join(getXdgDataDir(ctx.homeDir, ctx.platform), 'opencode');
    const dbPath = path.join(opencodeDir, 'opencode.db');

    const [dirExists, dbExists, dbStat] = await Promise.all([
      pathExists(opencodeDir),
      pathExists(dbPath),
      safeStat(dbPath),
    ]);

    const detected = dirExists || dbExists;
    if (!detected) {
      return {
        id: 'opencode',
        name: 'OpenCode',
        detected: false,
        status: 'unavailable',
        summary: 'Not detected',
        quotas: [],
        models: [],
        extraMetrics: [],
        dataSources: [],
      };
    }

    const dataSources: string[] = [];
    let sessions = 0;
    let messages = 0;
    let latestTs: string | undefined;

    if (dbExists) {
      dataSources.push('~/.local/share/opencode/opencode.db');
      const [v2Sessions, v2Messages] = await Promise.all([
        ctx.querySqlite<SessionRow>(
          dbPath,
          'SELECT count(*) AS count, max(time_updated) AS latest FROM session_v2;'
        ),
        ctx.querySqlite<CountRow>(dbPath, 'SELECT count(*) AS count FROM session_message;'),
      ]);

      if (v2Sessions.length > 0 || v2Messages.length > 0) {
        sessions = Number(v2Sessions[0]?.count ?? 0);
        latestTs = toIso(v2Sessions[0]?.latest);
        messages = Number(v2Messages[0]?.count ?? 0);
      } else {
        // Fallback for older OpenCode SQLite schemas
        const [legacySessions, legacyMessages] = await Promise.all([
          ctx.querySqlite<SessionRow>(
            dbPath,
            'SELECT count(*) AS count, max(time_updated) AS latest FROM session;'
          ),
          ctx.querySqlite<CountRow>(dbPath, 'SELECT count(*) AS count FROM message;'),
        ]);
        sessions = Number(legacySessions[0]?.count ?? 0);
        latestTs = toIso(legacySessions[0]?.latest);
        messages = Number(legacyMessages[0]?.count ?? 0);
      }
    }

    const lastActiveAt = pickLatestIso([
      latestTs,
      dbStat ? new Date(dbStat.mtimeMs).toISOString() : undefined,
    ]);

    const summaryParts: string[] = [];
    if (sessions > 0) {
      summaryParts.push(`${formatNumber(sessions)} sessions`);
    }
    if (messages > 0) {
      summaryParts.push(`${formatNumber(messages)} msgs`);
    }

    return {
      id: 'opencode',
      name: 'OpenCode',
      detected: true,
      status: summaryParts.length > 0 ? 'ok' : 'idle',
      summary: summaryParts.join(' · ') || 'Installed (no sessions yet)',
      sessions: sessions || undefined,
      messages: messages || undefined,
      quotas: [],
      models: [],
      extraMetrics: [],
      lastActiveAt,
      dataSources,
    };
  },
};
