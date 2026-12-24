import * as path from 'node:path';
import type { ExtraMetric, ProviderContext, ToolUsage, UsageProvider } from '../types.js';
import {
  getAppSupportDir,
  pathExists,
  pickLatestIso,
  readJsonFile,
  safeStat,
} from '../utils/fs.js';
import { formatDurationMs, formatNumber } from '../utils/format.js';

interface OrcaStatsFile {
  aggregates?: {
    totalAgentsSpawned?: number;
    totalPRsCreated?: number;
    totalAgentTimeMs?: number;
    firstEventAt?: number;
  };
}

interface OrcaWorktreesFile {
  worktrees?: unknown[];
}

interface CountRow extends Record<string, unknown> {
  count: number;
}

export const orcaProvider: UsageProvider = {
  id: 'orca',
  name: 'Orca',
  needsOrcaReadings: true,

  async collect(ctx: ProviderContext): Promise<ToolUsage> {
    const orcaDir = path.join(getAppSupportDir(ctx.homeDir, ctx.platform), 'orca');
    const statsPath = path.join(orcaDir, 'orca-stats.json');
    const worktreesPath = path.join(orcaDir, 'orca-usage-worktree-history.json');
    const sessionsDbPath = path.join(orcaDir, 'agent-session-domain.db');

    const [dirExists, stats, worktreesDoc, dbExists, statsStat] = await Promise.all([
      pathExists(orcaDir),
      readJsonFile<OrcaStatsFile>(statsPath),
      readJsonFile<OrcaWorktreesFile>(worktreesPath),
      pathExists(sessionsDbPath),
      safeStat(statsPath),
    ]);

    const trackedProviders = Object.keys(ctx.orcaReadings);
    const detected = dirExists || stats !== null || trackedProviders.length > 0;

    if (!detected) {
      return {
        id: 'orca',
        name: 'Orca',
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
    let agentsSpawned: number | undefined;
    let activeSessions = 0;

    if (stats?.aggregates) {
      dataSources.push('orca/orca-stats.json');
      const agg = stats.aggregates;
      agentsSpawned = agg.totalAgentsSpawned ?? 0;
      if (agg.totalAgentTimeMs && agg.totalAgentTimeMs > 0) {
        extraMetrics.push({ label: 'Agent Time', value: formatDurationMs(agg.totalAgentTimeMs) });
      }
      if (typeof agg.totalPRsCreated === 'number') {
        extraMetrics.push({ label: 'PRs Created', value: formatNumber(agg.totalPRsCreated) });
      }
    }

    if (dbExists) {
      dataSources.push('orca/agent-session-domain.db');
      const rows = await ctx.querySqlite<CountRow>(
        sessionsDbPath,
        'SELECT count(*) AS count FROM agent_session_records;'
      );
      activeSessions = Number(rows[0]?.count ?? 0);
      if (activeSessions > 0) {
        extraMetrics.push({ label: 'Active Sessions', value: formatNumber(activeSessions) });
      }
    }

    const worktreeCount = Array.isArray(worktreesDoc?.worktrees) ? worktreesDoc.worktrees.length : 0;
    if (worktreeCount > 0) {
      extraMetrics.push({ label: 'Worktrees', value: formatNumber(worktreeCount) });
    }

    if (trackedProviders.length > 0) {
      dataSources.push('orca/orca-usage-readings.json');
      extraMetrics.push({ label: 'Quota Feeds', value: trackedProviders.join(', ') });
    }

    const lastActiveAt = pickLatestIso([
      statsStat ? new Date(statsStat.mtimeMs).toISOString() : undefined,
      ...Object.values(ctx.orcaReadings)
        .flat()
        .map((r) => r.recordedAt),
    ]);

    const summaryParts: string[] = [];
    if (agentsSpawned !== undefined && agentsSpawned > 0) {
      summaryParts.push(`${formatNumber(agentsSpawned)} agents spawned`);
    }
    if (stats?.aggregates?.totalAgentTimeMs) {
      summaryParts.push(formatDurationMs(stats.aggregates.totalAgentTimeMs));
    }
    if (activeSessions > 0) {
      summaryParts.push(`${formatNumber(activeSessions)} sessions`);
    }

    return {
      id: 'orca',
      name: 'Orca',
      detected: true,
      status: summaryParts.length > 0 ? 'ok' : 'idle',
      summary: summaryParts.join(' · ') || 'Installed (no agent activity yet)',
      sessions: agentsSpawned ?? (activeSessions || undefined),
      quotas: [],
      models: [],
      extraMetrics,
      lastActiveAt,
      dataSources,
    };
  },
};
