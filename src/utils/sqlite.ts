import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { devNull, homedir } from 'node:os';
import { pathExists, safeStat } from './fs.js';
import { cliEnvironment, findInstalledCli } from './executable.js';

const execFileAsync = promisify(execFile);

const SQLITE_TIMEOUT_MS = 4000;
const SQLITE_MAX_BUFFER = 8 * 1024 * 1024;
export const MIN_SQLITE_VERSION = '3.33.0';

export interface SqliteVersion {
  major: number;
  minor: number;
  patch: number;
  raw: string;
}

export interface SqliteAvailability {
  available: boolean;
  version?: string;
  reason?: string;
}

export type ExecFileLike = (
  file: string,
  args: readonly string[],
  options: { timeout?: number; maxBuffer?: number }
) => Promise<{ stdout: string; stderr?: string }>;

export interface SqliteExecOptions {
  execFileFn?: ExecFileLike;
  binary?: string;
  forceRefresh?: boolean;
}

export interface SqliteQueryResult<T> {
  rows: T[];
  spawnError?: string;
  queryError?: string;
}

const METRICS_TTL_MS = 5 * 60 * 1000;
const MAX_METRICS_ENTRIES = 64;

export class SqliteMetricsCache {
  private readonly entries = new Map<string, {
    ino: number;
    birthtimeMs: number;
    expiresAt: number;
    rows: Record<string, unknown>[];
  }>();

  async read<T extends Record<string, unknown>>(
    dbPath: string,
    sql: string,
    load: () => Promise<SqliteQueryResult<T>>,
    now = Date.now()
  ): Promise<SqliteQueryResult<T>> {
    const key = JSON.stringify([dbPath, sql]);
    const stat = await safeStat(dbPath);
    if (!stat || stat.isDirectory) {
      this.entries.delete(key);
      return { rows: [] };
    }
    const cached = this.entries.get(key);
    if (cached && cached.expiresAt > now && cached.ino === stat.ino && cached.birthtimeMs === stat.birthtimeMs) {
      return { rows: cached.rows as T[] };
    }

    this.entries.delete(key);
    const result = await load();
    if (!result.spawnError && !result.queryError) {
      if (this.entries.size >= MAX_METRICS_ENTRIES) {
        const oldest = this.entries.keys().next().value;
        if (oldest !== undefined) this.entries.delete(oldest);
      }
      this.entries.set(key, { ino: stat.ino, birthtimeMs: stat.birthtimeMs, expiresAt: now + METRICS_TTL_MS, rows: result.rows });
    }
    return result;
  }

  clear(): void {
    this.entries.clear();
  }
}

const defaultExecFile: ExecFileLike = async (file, args, options) => {
  const home = homedir();
  const executable = file === 'sqlite3' ? await findInstalledCli('sqlite3', home, process.platform) : undefined;
  if (!executable) throw Object.assign(new Error('SQLite CLI not installed in a supported location'), { code: 'ENOENT' });
  const result = await execFileAsync(executable, [...args], {
    ...options, cwd: home, env: cliEnvironment(process.platform), windowsHide: true,
  });
  return {
    stdout: String(result.stdout ?? ''),
    stderr: String(result.stderr ?? ''),
  };
};

let cachedAvailableStatus: SqliteAvailability | undefined;

export function parseSqliteVersion(stdout: string): SqliteVersion | null {
  const match = stdout.trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) {
    return null;
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) {
    return null;
  }
  return { major, minor, patch, raw: `${major}.${minor}.${patch}` };
}

export function isSqliteVersionSupported(version: SqliteVersion): boolean {
  return version.major > 3 || (version.major === 3 && version.minor >= 33);
}

function describeSpawnError(err: unknown): string {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  if (code === 'ENOENT') {
    return `sqlite3 CLI (>= ${MIN_SQLITE_VERSION}) not found in a supported install location.`;
  }
  const detail = err instanceof Error ? err.message : String(err);
  return `sqlite3 CLI failed to start (${code ?? detail}).`;
}

function isSpawnError(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  return code === 'ENOENT' || code === 'EACCES' || code === 'EPERM';
}

export async function checkSqliteAvailability(
  options: SqliteExecOptions = {}
): Promise<SqliteAvailability> {
  const isDefault = !options.execFileFn && (!options.binary || options.binary === 'sqlite3');
  if (isDefault && !options.forceRefresh && cachedAvailableStatus?.available) {
    return cachedAvailableStatus;
  }

  const execFn = options.execFileFn ?? defaultExecFile;
  const binary = options.binary ?? 'sqlite3';

  try {
    const { stdout } = await execFn(binary, ['--version'], {
      timeout: SQLITE_TIMEOUT_MS,
      maxBuffer: 64 * 1024,
    });
    const parsed = parseSqliteVersion(stdout);
    if (!parsed) {
      return {
        available: false,
        reason: `Could not detect sqlite3 CLI version (requires >= ${MIN_SQLITE_VERSION}).`,
      };
    }
    if (!isSqliteVersionSupported(parsed)) {
      return {
        available: false,
        version: parsed.raw,
        reason: `sqlite3 CLI v${parsed.raw} is older than ${MIN_SQLITE_VERSION} (required for -json).`,
      };
    }
    const status: SqliteAvailability = { available: true, version: parsed.raw };
    if (isDefault) {
      cachedAvailableStatus = status;
    }
    return status;
  } catch (err) {
    return {
      available: false,
      reason: describeSpawnError(err),
    };
  }
}

export async function querySqliteJsonDetailed<T extends Record<string, unknown>>(
  dbPath: string,
  sql: string,
  options: SqliteExecOptions = {}
): Promise<SqliteQueryResult<T>> {
  if (!(await pathExists(dbPath))) {
    return { rows: [] };
  }

  const execFn = options.execFileFn ?? defaultExecFile;
  const binary = options.binary ?? 'sqlite3';

  try {
    const { stdout } = await execFn(
      binary,
      ['-batch', '-init', devNull, '-readonly', '-json', '-cmd', '.timeout 1500', dbPath, sql],
      {
        timeout: SQLITE_TIMEOUT_MS,
        maxBuffer: SQLITE_MAX_BUFFER,
      }
    );
    const trimmed = stdout.trim();
    if (!trimmed) {
      return { rows: [] };
    }
    const parsed: unknown = JSON.parse(trimmed);
    if (!Array.isArray(parsed) || parsed.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) {
      return { rows: [], queryError: 'sqlite3 returned unexpected JSON rows.' };
    }
    return { rows: parsed as T[] };
  } catch (err) {
    if (isSpawnError(err)) {
      return { rows: [], spawnError: describeSpawnError(err) };
    }
    if (err instanceof SyntaxError) {
      return { rows: [], queryError: 'sqlite3 returned invalid JSON.' };
    }
    const failure = err as { killed?: boolean; code?: string; stderr?: string } | undefined;
    if (failure?.killed) {
      return { rows: [], queryError: 'sqlite3 query timed out.' };
    }
    if (failure?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
      return { rows: [], queryError: 'sqlite3 query exceeded the output limit.' };
    }
    if (/no such (table|column)/i.test(failure?.stderr ?? '')) {
      return { rows: [], queryError: 'The local SQLite database schema is unsupported.' };
    }
    if (/database is locked/i.test(failure?.stderr ?? '')) {
      return { rows: [], queryError: 'The local SQLite database is locked.' };
    }
    return { rows: [], queryError: 'sqlite3 could not read the local database.' };
  }
}

export async function querySqliteJson<T extends Record<string, unknown>>(
  dbPath: string,
  sql: string,
  options: SqliteExecOptions = {}
): Promise<T[]> {
  const { rows } = await querySqliteJsonDetailed<T>(dbPath, sql, options);
  return rows;
}
