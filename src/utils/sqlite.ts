import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathExists } from './fs.js';

const execFileAsync = promisify(execFile);

const SQLITE_TIMEOUT_MS = 4000;
const SQLITE_MAX_BUFFER = 8 * 1024 * 1024;

export async function querySqliteJson<T extends Record<string, unknown>>(
  dbPath: string,
  sql: string
): Promise<T[]> {
  if (!(await pathExists(dbPath))) {
    return [];
  }

  try {
    const { stdout } = await execFileAsync(
      'sqlite3',
      ['-readonly', '-json', '-cmd', '.timeout 1500', dbPath, sql],
      {
        timeout: SQLITE_TIMEOUT_MS,
        maxBuffer: SQLITE_MAX_BUFFER,
      }
    );
    const trimmed = stdout.trim();
    if (!trimmed) {
      return [];
    }
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}
