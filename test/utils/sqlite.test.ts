import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { querySqliteJson } from '../../src/utils/sqlite.js';

describe('querySqliteJson', () => {
  it('reads rows as parsed JSON from a real SQLite database in readonly mode', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-sqlite-'));
    const dbPath = path.join(tmpDir, 'sample.sqlite');
    try {
      execFileSync('sqlite3', [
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
});
