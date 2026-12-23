import * as path from 'node:path';
import type { ExtraMetric, ProviderContext, ToolUsage, UsageProvider } from '../types.js';
import {
  listDirEntries,
  pathExists,
  pickLatestIso,
  safeStat,
} from '../utils/fs.js';
import { formatNumber, formatPercent } from '../utils/format.js';

interface ScoredCommitsRow extends Record<string, unknown> {
  commits: number;
  ai_lines: number;
  human_lines: number;
}

interface CountRow extends Record<string, unknown> {
  count: number;
}

export const cursorProvider: UsageProvider = {
  id: 'cursor',
  name: 'Cursor',

  async collect(ctx: ProviderContext): Promise<ToolUsage> {
    const cursorDir = path.join(ctx.homeDir, '.cursor');
    const projectsDir = path.join(cursorDir, 'projects');
    const trackingDbPath = path.join(cursorDir, 'ai-tracking', 'ai-code-tracking.db');

    const [dirExists, dbExists, projectEntries, dbStat] = await Promise.all([
      pathExists(cursorDir),
      pathExists(trackingDbPath),
      listDirEntries(projectsDir),
      safeStat(trackingDbPath),
    ]);

    const projects = projectEntries.filter((name) => !name.startsWith('.'));
    const detected = dirExists || dbExists || projects.length > 0;

    if (!detected) {
      return {
        id: 'cursor',
        name: 'Cursor',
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
    const extraMetrics: ExtraMetric[] = [];
    let conversations = 0;
    let scoredCommits = 0;

    if (dbExists) {
      dataSources.push('~/.cursor/ai-tracking/ai-code-tracking.db');
      const [commitRows, convRows] = await Promise.all([
        ctx.querySqlite<ScoredCommitsRow>(
          trackingDbPath,
          'SELECT count(*) AS commits, COALESCE(sum(COALESCE(tabLinesAdded, 0) + COALESCE(composerLinesAdded, 0)), 0) AS ai_lines, COALESCE(sum(COALESCE(humanLinesAdded, 0)), 0) AS human_lines FROM scored_commits;'
        ),
        ctx.querySqlite<CountRow>(
          trackingDbPath,
          'SELECT count(*) AS count FROM conversation_summaries;'
        ),
      ]);

      scoredCommits = Number(commitRows[0]?.commits ?? 0);
      const aiLines = Number(commitRows[0]?.ai_lines ?? 0);
      const humanLines = Number(commitRows[0]?.human_lines ?? 0);
      conversations = Number(convRows[0]?.count ?? 0);

      if (scoredCommits > 0) {
        extraMetrics.push({ label: 'Scored Commits', value: formatNumber(scoredCommits) });
      }
      if (aiLines + humanLines > 0) {
        const aiPct = (aiLines / (aiLines + humanLines)) * 100;
        extraMetrics.push({ label: 'AI Lines', value: `${formatNumber(aiLines)} (${formatPercent(aiPct)})` });
      }
    }

    if (projects.length > 0) {
      dataSources.push('~/.cursor/projects');
      extraMetrics.push({ label: 'Projects', value: formatNumber(projects.length) });
    }

    const lastActiveAt = pickLatestIso([
      dbStat ? new Date(dbStat.mtimeMs).toISOString() : undefined,
    ]);

    const summaryParts: string[] = [];
    if (conversations > 0) {
      summaryParts.push(`${formatNumber(conversations)} conversations`);
    }
    if (scoredCommits > 0) {
      summaryParts.push(`${formatNumber(scoredCommits)} scored commits`);
    }
    if (projects.length > 0) {
      summaryParts.push(`${formatNumber(projects.length)} projects`);
    }

    return {
      id: 'cursor',
      name: 'Cursor',
      detected: true,
      status: summaryParts.length > 0 ? 'ok' : 'idle',
      summary: summaryParts.join(' · ') || 'Installed (no tracked activity)',
      sessions: conversations || undefined,
      quotas: [],
      models: [],
      extraMetrics,
      lastActiveAt,
      dataSources,
    };
  },
};
