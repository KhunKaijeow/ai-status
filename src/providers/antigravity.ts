import * as path from 'node:path';
import type { ExtraMetric, ProviderContext, ToolUsage, UsageProvider } from '../types.js';
import {
  getAppSupportDir,
  listDirEntries,
  pathExists,
  pickLatestIso,
  safeStat,
} from '../utils/fs.js';
import { formatNumber, formatPercent } from '../utils/format.js';
import { orcaReadingsToQuotaWindows } from '../utils/orcaReadings.js';

export const antigravityProvider: UsageProvider = {
  id: 'antigravity',
  name: 'Antigravity',
  needsOrcaReadings: true,

  async collect(ctx: ProviderContext): Promise<ToolUsage> {
    const geminiAgyDir = path.join(ctx.homeDir, '.gemini', 'antigravity');
    const convDir = path.join(geminiAgyDir, 'conversations');
    const brainDir = path.join(geminiAgyDir, 'brain');
    const cliDir = path.join(ctx.homeDir, '.gemini', 'antigravity-cli');
    const appSupportDir = path.join(getAppSupportDir(ctx.homeDir, ctx.platform), 'antigravity');

    const [hasGeminiAgy, hasCli, hasAppSupport, convEntries, brainEntries] = await Promise.all([
      pathExists(geminiAgyDir),
      pathExists(cliDir),
      pathExists(appSupportDir),
      listDirEntries(convDir),
      listDirEntries(brainDir),
    ]);

    const readings = ctx.orcaReadings.antigravity ?? [];
    const quotas = orcaReadingsToQuotaWindows(readings);

    const convDbs = convEntries.filter((name) => name.endsWith('.db'));
    const brainSessions = brainEntries.filter((name) => !name.startsWith('.'));

    const detected =
      hasGeminiAgy || hasCli || hasAppSupport || quotas.length > 0 || convDbs.length > 0;

    if (!detected) {
      return {
        id: 'antigravity',
        name: 'Antigravity',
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
    if (quotas.length > 0) {
      dataSources.push('orca-usage-readings.json');
    }
    if (convDbs.length > 0 || brainSessions.length > 0) {
      dataSources.push('~/.gemini/antigravity');
    }
    if (hasCli) {
      dataSources.push('~/.gemini/antigravity-cli');
    }

    let latestFileIso: string | undefined;
    const recentChecks = convDbs.slice(0, 20).map((f) => safeStat(path.join(convDir, f)));
    const stats = await Promise.all(recentChecks);
    for (const st of stats) {
      if (st) {
        latestFileIso = pickLatestIso([latestFileIso, new Date(st.mtimeMs).toISOString()]);
      }
    }

    const sessions = Math.max(convDbs.length, brainSessions.length) || undefined;
    const extraMetrics: ExtraMetric[] = [];
    if (convDbs.length > 0) {
      extraMetrics.push({ label: 'Conversations', value: formatNumber(convDbs.length) });
    }
    if (brainSessions.length > 0) {
      extraMetrics.push({ label: 'Brain Workspaces', value: formatNumber(brainSessions.length) });
    }
    const uniqueAccounts = new Set(readings.map((r) => r.account));
    if (uniqueAccounts.size > 0) {
      extraMetrics.push({ label: 'Tracked Accounts', value: formatNumber(uniqueAccounts.size) });
    }

    const lastActiveAt = pickLatestIso([latestFileIso, ...readings.map((r) => r.recordedAt)]);

    const highestQuota = [...quotas].sort((a, b) => b.usedPercent - a.usedPercent)[0];
    const summaryParts: string[] = [];
    if (highestQuota) {
      summaryParts.push(`${highestQuota.label} ${formatPercent(highestQuota.usedPercent)}`);
    }
    if (sessions) {
      summaryParts.push(`${formatNumber(sessions)} conversations`);
    }

    return {
      id: 'antigravity',
      name: 'Antigravity',
      detected: true,
      status: summaryParts.length > 0 ? 'ok' : 'idle',
      summary: summaryParts.join(' · ') || 'Installed (no usage yet)',
      sessions,
      quotas,
      models: [],
      extraMetrics,
      lastActiveAt,
      dataSources,
    };
  },
};
