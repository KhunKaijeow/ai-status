import { createReadStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { JsonlScanLimits } from '../types.js';

export interface FileStatInfo {
  mtimeMs: number;
  ctimeMs: number;
  birthtimeMs: number;
  ino: number;
  size: number;
  isDirectory: boolean;
}

export interface SelectedFileEntry {
  filePath: string;
  stat: FileStatInfo;
}

export interface RecentFilesSelection {
  files: SelectedFileEntry[];
  totalBytes: number;
  latestMtimeMs?: number;
  skippedOversized: number;
  skippedByCount: number;
  skippedByTotalBytes: number;
}

export function describeHistoryCoverage(selection: RecentFilesSelection, source: string): string {
  const skipped = selection.skippedOversized + selection.skippedByCount + selection.skippedByTotalBytes;
  const coverage = `${source} · ${selection.files.length} files selected`;
  return skipped ? `Partial · ${coverage} · ${skipped} skipped by scan limits` : coverage;
}

export const DEFAULT_JSONL_SCAN_LIMITS: Readonly<Required<JsonlScanLimits>> = {
  maxFiles: 100,
  maxFileBytes: 5 * 1024 * 1024,
  maxTotalBytes: 32 * 1024 * 1024,
};

const STAT_CONCURRENCY_BATCH = 32;

export function resolveJsonlScanLimits(
  overrides?: Partial<JsonlScanLimits>
): Required<JsonlScanLimits> {
  return {
    maxFiles: Math.max(1, overrides?.maxFiles ?? DEFAULT_JSONL_SCAN_LIMITS.maxFiles),
    maxFileBytes: Math.max(1, overrides?.maxFileBytes ?? DEFAULT_JSONL_SCAN_LIMITS.maxFileBytes),
    maxTotalBytes: Math.max(1, overrides?.maxTotalBytes ?? DEFAULT_JSONL_SCAN_LIMITS.maxTotalBytes),
  };
}

export async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function readJsonFile<T = unknown>(
  filePath: string,
  options?: { maxBytes?: number }
): Promise<T | null> {
  try {
    if (options?.maxBytes !== undefined) {
      const st = await safeStat(filePath);
      if (!st || st.isDirectory || st.size > options.maxBytes) {
        return null;
      }
    }
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function readJsonLines<T = Record<string, unknown>>(
  filePath: string,
  options?: { maxBytes?: number }
): Promise<T[]> {
  try {
    let raw: string;
    if (options?.maxBytes !== undefined) {
      const st = await safeStat(filePath);
      if (!st || st.isDirectory || st.size > options.maxBytes) {
        return [];
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      // Read at most one extra byte to detect a file that grew after stat.
      for await (const chunk of createReadStream(filePath, { end: options.maxBytes })) {
        bytes += chunk.length;
        if (bytes > options.maxBytes) {
          return [];
        }
        chunks.push(chunk);
      }
      raw = Buffer.concat(chunks, bytes).toString('utf8');
    } else {
      raw = await fs.readFile(filePath, 'utf8');
    }
    const results: T[] = [];
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }
      try {
        results.push(JSON.parse(trimmed) as T);
      } catch {
        // Skip partial or corrupted lines (e.g., active writes)
      }
    }
    return results;
  } catch {
    return [];
  }
}

export async function safeStat(targetPath: string): Promise<FileStatInfo | null> {
  try {
    const stat = await fs.stat(targetPath);
    return {
      mtimeMs: stat.mtimeMs,
      ctimeMs: stat.ctimeMs,
      birthtimeMs: stat.birthtimeMs,
      ino: stat.ino,
      size: stat.size,
      isDirectory: stat.isDirectory(),
    };
  } catch {
    return null;
  }
}

export async function selectRecentFiles(
  filePaths: readonly string[],
  options: {
    maxFiles: number;
    maxFileBytes: number;
    maxTotalBytes?: number;
    minMtimeMs?: number;
  }
): Promise<RecentFilesSelection> {
  const candidates: SelectedFileEntry[] = [];
  let latestMtimeMs: number | undefined;

  for (let i = 0; i < filePaths.length; i += STAT_CONCURRENCY_BATCH) {
    const batch = filePaths.slice(i, i + STAT_CONCURRENCY_BATCH);
    const stats = await Promise.all(
      batch.map(async (filePath) => ({
        filePath,
        stat: await safeStat(filePath),
      }))
    );
    for (const entry of stats) {
      if (!entry.stat || entry.stat.isDirectory) {
        continue;
      }
      if (latestMtimeMs === undefined || entry.stat.mtimeMs > latestMtimeMs) {
        latestMtimeMs = entry.stat.mtimeMs;
      }
      if (options.minMtimeMs !== undefined && entry.stat.mtimeMs <= options.minMtimeMs) {
        continue;
      }
      candidates.push({ filePath: entry.filePath, stat: entry.stat });
    }
  }

  candidates.sort((a, b) => {
    const diff = b.stat.mtimeMs - a.stat.mtimeMs;
    return diff !== 0 ? diff : b.filePath.localeCompare(a.filePath);
  });

  const files: SelectedFileEntry[] = [];
  let totalBytes = 0;
  let skippedOversized = 0;
  let skippedByCount = 0;
  let skippedByTotalBytes = 0;

  for (const entry of candidates) {
    if (entry.stat.size > options.maxFileBytes) {
      skippedOversized += 1;
      continue;
    }
    if (files.length >= options.maxFiles) {
      skippedByCount += 1;
      continue;
    }
    if (options.maxTotalBytes !== undefined && totalBytes + entry.stat.size > options.maxTotalBytes) {
      skippedByTotalBytes += 1;
      continue;
    }
    files.push(entry);
    totalBytes += entry.stat.size;
  }

  return {
    files,
    totalBytes,
    latestMtimeMs,
    skippedOversized,
    skippedByCount,
    skippedByTotalBytes,
  };
}

export async function listDirEntries(dirPath: string): Promise<string[]> {
  try {
    return await fs.readdir(dirPath);
  } catch {
    return [];
  }
}

export async function findFilesRecursive(
  rootDir: string,
  predicate: (filePath: string) => boolean,
  maxDepth = 5
): Promise<string[]> {
  const results: string[] = [];

  async function walk(currentDir: string, depth: number): Promise<void> {
    if (depth > maxDepth) {
      return;
    }
    let entries;
    try {
      entries = await fs.readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath, depth + 1);
      } else if (entry.isFile() && predicate(fullPath)) {
        results.push(fullPath);
      }
    }
  }

  await walk(rootDir, 0);
  return results;
}

export function getAppSupportDir(homeDir: string, platform: NodeJS.Platform): string {
  if (platform === 'darwin') {
    return path.join(homeDir, 'Library', 'Application Support');
  }
  if (platform === 'win32') {
    return process.env.APPDATA ?? path.join(homeDir, 'AppData', 'Roaming');
  }
  return process.env.XDG_CONFIG_HOME ?? path.join(homeDir, '.config');
}

export function getXdgDataDir(homeDir: string, platform: NodeJS.Platform): string {
  if (platform === 'win32') {
    return process.env.LOCALAPPDATA ?? path.join(homeDir, 'AppData', 'Local');
  }
  return process.env.XDG_DATA_HOME ?? path.join(homeDir, '.local', 'share');
}

export function pickLatestIso(dates: Array<string | undefined>): string | undefined {
  let latestMs = -Infinity;
  let latestIso: string | undefined;
  for (const iso of dates) {
    if (!iso) {
      continue;
    }
    const ms = Date.parse(iso);
    if (!Number.isNaN(ms) && ms > latestMs) {
      latestMs = ms;
      latestIso = new Date(ms).toISOString();
    }
  }
  return latestIso;
}
