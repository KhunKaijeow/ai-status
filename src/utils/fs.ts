import * as fs from 'node:fs/promises';
import * as path from 'node:path';

export async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function readJsonFile<T = unknown>(filePath: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function readJsonLines<T = Record<string, unknown>>(filePath: string): Promise<T[]> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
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

export async function safeStat(targetPath: string): Promise<{ mtimeMs: number; size: number; isDirectory: boolean } | null> {
  try {
    const stat = await fs.stat(targetPath);
    return {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      isDirectory: stat.isDirectory(),
    };
  } catch {
    return null;
  }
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
