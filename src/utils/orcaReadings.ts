import * as path from 'node:path';
import type { OrcaReadingPoint, OrcaReadingsMap, QuotaWindow } from '../types.js';
import { getAppSupportDir, readJsonFile } from './fs.js';

interface RawOrcaSeries {
  windowMinutes?: unknown;
  points?: unknown;
}

interface RawOrcaReadingsFile {
  version?: unknown;
  series?: unknown;
}

const METRIC_LABELS: Record<string, string> = {
  session: '5h Session',
  weekly: 'Weekly',
  'gemini-5h': 'Gemini 5h',
  'gemini-weekly': 'Gemini Weekly',
  '3p-5h': '3rd-Party 5h',
  '3p-weekly': '3rd-Party Weekly',
  AIC: 'Premium (AIC)',
  Chat: 'Chat',
  Completions: 'Completions',
};

export function formatOrcaMetricLabel(metric: string): string {
  return METRIC_LABELS[metric] ?? metric.replace(/[-_]/g, ' ');
}

export function parseOrcaUsageReadings(raw: unknown): OrcaReadingsMap {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const seriesObj = (raw as RawOrcaReadingsFile).series;
  if (!seriesObj || typeof seriesObj !== 'object' || Array.isArray(seriesObj)) {
    return {};
  }

  const map: OrcaReadingsMap = {};

  for (const [key, entry] of Object.entries(seriesObj as Record<string, RawOrcaSeries>)) {
    const parts = key.split('|');
    if (parts.length < 4 || !entry || typeof entry !== 'object') {
      continue;
    }
    const provider = parts[1].toLowerCase();
    const account = parts[2];
    const metric = parts.slice(3).join('|');
    const windowMinutes =
      typeof entry.windowMinutes === 'number' && Number.isFinite(entry.windowMinutes)
        ? entry.windowMinutes
        : 0;

    if (!Array.isArray(entry.points) || entry.points.length === 0) {
      continue;
    }

    const latest = pickLatestPoint(entry.points);
    if (!latest) {
      continue;
    }

    const reading: OrcaReadingPoint = {
      provider,
      account,
      metric,
      windowMinutes,
      recordedAt: new Date(latest.recordedSec * 1000).toISOString(),
      usedPercent: latest.usedPercent,
      resetsAt: latest.resetSec ? new Date(latest.resetSec * 1000).toISOString() : undefined,
    };

    if (!map[provider]) {
      map[provider] = [];
    }
    map[provider].push(reading);
  }

  return map;
}

function pickLatestPoint(
  points: unknown[]
): { recordedSec: number; usedPercent: number; resetSec: number | null } | null {
  let best: { recordedSec: number; usedPercent: number; resetSec: number | null } | null = null;
  for (const pt of points) {
    if (!Array.isArray(pt) || pt.length < 2) {
      continue;
    }
    const recordedSec = typeof pt[0] === 'number' ? pt[0] : NaN;
    const usedPercent = typeof pt[1] === 'number' ? pt[1] : NaN;
    const resetSec = typeof pt[2] === 'number' && Number.isFinite(pt[2]) ? pt[2] : null;
    if (Number.isNaN(recordedSec) || Number.isNaN(usedPercent)) {
      continue;
    }
    if (!best || recordedSec >= best.recordedSec) {
      best = { recordedSec, usedPercent, resetSec };
    }
  }
  return best;
}

export function orcaReadingsToQuotaWindows(readings: OrcaReadingPoint[]): QuotaWindow[] {
  // When multiple accounts report the same metric, prefer the most recently recorded reading.
  const latestByMetric = new Map<string, OrcaReadingPoint>();
  for (const reading of readings) {
    const prev = latestByMetric.get(reading.metric);
    if (!prev || Date.parse(reading.recordedAt) >= Date.parse(prev.recordedAt)) {
      latestByMetric.set(reading.metric, reading);
    }
  }

  return Array.from(latestByMetric.values()).map((reading) => ({
    id: reading.metric,
    label: formatOrcaMetricLabel(reading.metric),
    usedPercent: reading.usedPercent,
    windowMinutes: reading.windowMinutes || undefined,
    resetsAt: reading.resetsAt,
    accountLabel: reading.account !== 'default' ? reading.account.slice(0, 8) : undefined,
    source: 'orca-readings',
  }));
}

export function getOrcaReadingsPath(homeDir: string, platform: NodeJS.Platform): string {
  return path.join(getAppSupportDir(homeDir, platform), 'orca', 'orca-usage-readings.json');
}

export async function loadOrcaUsageReadings(
  homeDir: string,
  platform: NodeJS.Platform
): Promise<OrcaReadingsMap> {
  const filePath = getOrcaReadingsPath(homeDir, platform);
  const raw = await readJsonFile(filePath);
  return parseOrcaUsageReadings(raw);
}
