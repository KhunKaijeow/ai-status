import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { readJsonLines, selectRecentFiles } from '../../src/utils/fs.js';

describe('JSONL scan cap utilities', () => {
  it('selectRecentFiles prefers most recently modified files and enforces count, per-file size, and total size caps', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-fs-cap-'));
    try {
      const oldest = path.join(tmpDir, 'oldest.jsonl');
      const middle = path.join(tmpDir, 'middle.jsonl');
      const newest = path.join(tmpDir, 'newest.jsonl');
      const huge = path.join(tmpDir, 'huge.jsonl');

      await fs.writeFile(oldest, '{"a":1}\n');
      await fs.writeFile(middle, '{"a":2}\n');
      await fs.writeFile(newest, '{"a":3}\n');
      await fs.writeFile(huge, 'x'.repeat(2000));

      const base = new Date('2026-12-23T10:00:00Z').getTime() / 1000;
      await fs.utimes(oldest, base, base);
      await fs.utimes(middle, base + 60, base + 60);
      await fs.utimes(newest, base + 120, base + 120);
      await fs.utimes(huge, base + 180, base + 180);

      const selection = await selectRecentFiles([oldest, middle, newest, huge], {
        maxFiles: 2,
        maxFileBytes: 1024,
        maxTotalBytes: 1024,
      });

      expect(selection.files.map((f) => path.basename(f.filePath))).toEqual(['newest.jsonl', 'middle.jsonl']);
      expect(selection.skippedOversized).toBe(1);
      expect(selection.skippedByCount).toBe(1);
      expect(selection.latestMtimeMs).toBeGreaterThanOrEqual((base + 180) * 1000 - 10);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('readJsonLines skips files exceeding maxBytes', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-fs-maxbytes-'));
    try {
      const filePath = path.join(tmpDir, 'big.jsonl');
      await fs.writeFile(filePath, `${JSON.stringify({ payload: 'x'.repeat(500) })}\n`);

      expect(await readJsonLines(filePath, { maxBytes: 100 })).toEqual([]);
      expect(await readJsonLines(filePath, { maxBytes: 1000 })).toHaveLength(1);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
