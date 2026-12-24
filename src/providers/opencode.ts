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

interface SchemaRow extends Record<string, unknown> {
  session_table: 'session_v2' | 'session' | null;
  message_table: 'session_message' | 'message' | null;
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
    let warning: string | undefined;

    if (dbExists) {
      dataSources.push('~/.local/share/opencode/opencode.db');
      const [schema] = await ctx.querySqlite<SchemaRow>(dbPath, `
        SELECT MAX(CASE WHEN name IN ('session_v2', 'session') THEN name END) AS session_table,
               MAX(CASE WHEN name IN ('session_message', 'message') THEN name END) AS message_table
        FROM sqlite_master WHERE type IN ('table', 'view');
      `);
      if (schema) {
        const sessionTable = schema.session_table;
        const messageTable = schema.message_table;
        const [sessionRows, messageRows] = await Promise.all([
          sessionTable === 'session_v2' || sessionTable === 'session'
            ? ctx.querySqlite<SessionRow>(dbPath, `SELECT count(*) AS count, max(time_updated) AS latest FROM ${sessionTable};`)
            : [],
          messageTable === 'session_message' || messageTable === 'message'
            ? ctx.querySqlite<CountRow>(dbPath, `SELECT count(*) AS count FROM ${messageTable};`)
            : [],
        ]);
        sessions = Number(sessionRows[0]?.count ?? 0);
        latestTs = toIso(sessionRows[0]?.latest);
        messages = Number(messageRows[0]?.count ?? 0);
        if (!sessionTable || !messageTable) {
          warning = 'The local OpenCode database is missing a supported session or message table.';
        }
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
      ...(warning ? { warning } : {}),
    };
  },
};
