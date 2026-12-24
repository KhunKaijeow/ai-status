import { safeStat, type FileStatInfo, type SelectedFileEntry } from './fs.js';

function sameFile(a: FileStatInfo, b: FileStatInfo): boolean {
  return a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs && a.ino === b.ino;
}

const MAX_CACHE_SOURCE_BYTES = 32 * 1024 * 1024;
const MAX_CACHE_FILES = 128;

/** Stores bounded, provider-projected history in memory between scans. */
export class HistoryCache {
  private readonly entries = new Map<string, { stat: FileStatInfo; data: unknown[] }>();
  private readonly seen = new Set<string>();
  private sourceBytes = 0;

  async read<T>(entry: SelectedFileEntry, load: () => Promise<T[]>): Promise<T[]> {
    const { filePath, stat } = entry;
    this.seen.add(filePath);
    const cached = this.entries.get(filePath);
    if (cached && sameFile(cached.stat, stat)) return cached.data as T[];

    this.delete(filePath);
    const data = await load();
    // Empty reads may be transient failures. Files that grew during reading are retried next scan.
    if (data.length === 0 || stat.size > MAX_CACHE_SOURCE_BYTES) return data;
    const after = await safeStat(filePath);
    if (!after || !sameFile(stat, after)) return data;

    // Keep matching entries until the round ends so large histories do not evict one another.
    if (this.entries.size >= MAX_CACHE_FILES || this.sourceBytes + stat.size > MAX_CACHE_SOURCE_BYTES) return data;
    this.entries.set(filePath, { stat, data });
    this.sourceBytes += stat.size;
    return data;
  }

  finishScan(): void {
    for (const filePath of this.entries.keys()) {
      if (!this.seen.has(filePath)) this.delete(filePath);
    }
    this.seen.clear();
  }

  clear(): void {
    this.entries.clear();
    this.seen.clear();
    this.sourceBytes = 0;
  }

  private delete(filePath: string): void {
    const entry = this.entries.get(filePath);
    if (entry) {
      this.sourceBytes -= entry.stat.size;
      this.entries.delete(filePath);
    }
  }
}
