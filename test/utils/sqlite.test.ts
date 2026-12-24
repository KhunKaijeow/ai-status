import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { findInstalledCli } from '../../src/utils/executable.js';
import {
  checkSqliteAvailability,
  isSqliteVersionSupported,
  parseSqliteVersion,
  querySqliteJson,
  querySqliteJsonDetailed,
  SqliteMetricsCache,
} from '../../src/utils/sqlite.js';

describe('sqlite CLI detection and version parsing', () => {
  it('parses sqlite3 --version output and checks >= 3.33.0 requirement', () => {
    const v332 = parseSqliteVersion('3.32.3 2020-06-18 14:00:33 ...');
    expect(v332).toEqual({ major: 3, minor: 32, patch: 3, raw: '3.32.3' });
    expect(isSqliteVersionSupported(v332!)).toBe(false);

    const v333 = parseSqliteVersion('3.33.0 2020-08-14 13:23:32');
    expect(v333).toEqual({ major: 3, minor: 33, patch: 0, raw: '3.33.0' });
    expect(isSqliteVersionSupported(v333!)).toBe(true);

    const v400 = parseSqliteVersion('4.0.0');
    expect(isSqliteVersionSupported(v400!)).toBe(true);
    expect(parseSqliteVersion('not-a-version')).toBeNull();
  });

  it('reports available when sqlite3 >= 3.33.0', async () => {
    const status = await checkSqliteAvailability({
      execFileFn: async () => ({ stdout: '3.45.1 2024-01-30 16:01:20\n' }),
    });
    expect(status).toEqual({ available: true, version: '3.45.1' });
  });

  it('reports unavailable when sqlite3 version is below 3.33.0', async () => {
    const status = await checkSqliteAvailability({
      execFileFn: async () => ({ stdout: '3.31.1 2020-01-27 19:55:54\n' }),
    });
    expect(status.available).toBe(false);
    expect(status.version).toBe('3.31.1');
    expect(status.reason).toContain('3.33');
  });

  it('reports unavailable when sqlite3 is missing (ENOENT) or fails to spawn', async () => {
    const enoent = Object.assign(new Error('spawn sqlite3 ENOENT'), { code: 'ENOENT' });
    const missing = await checkSqliteAvailability({
      execFileFn: async () => {
        throw enoent;
      },
    });
    expect(missing.available).toBe(false);
    expect(missing.reason).toContain('not found');

    const eacces = Object.assign(new Error('spawn sqlite3 EACCES'), { code: 'EACCES' });
    const denied = await checkSqliteAvailability({
      execFileFn: async () => {
        throw eacces;
      },
    });
    expect(denied.available).toBe(false);
    expect(denied.reason).toContain('EACCES');
  });
});

describe('querySqliteJson', () => {
  it('reuses successful metrics within five minutes and retries failed queries', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-sqlite-cache-'));
    const dbPath = path.join(tmpDir, 'sample.sqlite');
    try {
      await fs.writeFile(dbPath, '');
      const cache = new SqliteMetricsCache();
      let calls = 0;
      const load = async () => {
        calls += 1;
        return calls === 2 ? { rows: [], queryError: 'locked' } : { rows: [{ count: calls }] };
      };
      const read = (now: number) => cache.read(dbPath, 'SELECT count(*) FROM threads;', load, now);
      expect((await read(0)).rows).toEqual([{ count: 1 }]);
      expect((await read(60_000)).rows).toEqual([{ count: 1 }]);
      expect((await read(300_000)).queryError).toBe('locked');
      expect((await read(301_000)).rows).toEqual([{ count: 3 }]);
      cache.clear();
      expect((await read(302_000)).rows).toEqual([{ count: 4 }]);
      await fs.unlink(dbPath);
      expect((await read(303_000)).rows).toEqual([]);
      expect(calls).toBe(4);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('distinguishes an empty query result from malformed output and query failures', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-sqlite-result-'));
    const dbPath = path.join(tmpDir, 'sample.sqlite');
    try {
      await fs.writeFile(dbPath, '');
      const query = (execFileFn: NonNullable<Parameters<typeof querySqliteJsonDetailed>[2]>['execFileFn']) =>
        querySqliteJsonDetailed(dbPath, 'SELECT 1;', { execFileFn });
      expect(await query(async () => ({ stdout: '' }))).toEqual({ rows: [] });
      expect(await query(async () => ({ stdout: 'invalid JSON' }))).toMatchObject({
        rows: [], queryError: expect.stringContaining('invalid JSON'),
      });
      expect(await query(async () => {
        throw Object.assign(new Error('query failed'), { stderr: 'no such table: threads' });
      })).toMatchObject({ rows: [], queryError: expect.stringContaining('schema') });
      expect(await query(async () => {
        throw Object.assign(new Error('query timed out'), { killed: true });
      })).toMatchObject({ rows: [], queryError: expect.stringContaining('timed out') });
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('reads rows as parsed JSON from a real SQLite database in readonly mode when sqlite3 >= 3.33 is installed', async (ctx) => {
    const availability = await checkSqliteAvailability();
    const sqlite = await findInstalledCli('sqlite3', os.homedir(), process.platform);
    if (!availability.available || !sqlite) {
      ctx.skip();
      return;
    }

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-sqlite-'));
    const dbPath = path.join(tmpDir, 'sample.sqlite');
    try {
      execFileSync(sqlite, [
        '-batch', '-init', os.devNull,
        dbPath,
        'CREATE TABLE threads (id TEXT, tokens INTEGER); INSERT INTO threads VALUES (\'t1\', 1200), (\'t2\', 800);',
      ]);

      const rows = await querySqliteJson<{ count: number; total: number }>(
        dbPath,
        'SELECT count(*) AS count, sum(tokens) AS total FROM threads;'
      );

      expect(rows).toEqual([{ count: 2, total: 2000 }]);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('returns an empty array when the database file does not exist', async () => {
    const rows = await querySqliteJson('/nonexistent/path/missing.sqlite', 'SELECT 1;');
    expect(rows).toEqual([]);
  });

  it('returns an empty array cleanly when sqlite3 fails to spawn', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-sqlite-spawn-'));
    const dbPath = path.join(tmpDir, 'sample.sqlite');
    try {
      await fs.writeFile(dbPath, '');
      const enoent = Object.assign(new Error('spawn sqlite3 ENOENT'), { code: 'ENOENT' });
      const rows = await querySqliteJson(dbPath, 'SELECT 1;', {
        execFileFn: async () => {
          throw enoent;
        },
      });
      expect(rows).toEqual([]);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
