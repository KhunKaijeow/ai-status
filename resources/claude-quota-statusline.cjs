const { mkdir, rename, rm, writeFile } = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { homedir } = require('node:os');
const path = require('node:path');

async function writeSnapshot(payload, homeDir, now = Date.now()) {
  const rateLimits = {};
  for (const key of ['five_hour', 'seven_day']) {
    const limit = payload?.rate_limits?.[key];
    if (Number.isFinite(limit?.used_percentage) && limit.used_percentage >= 0 &&
        limit.used_percentage <= 100 && Number.isFinite(limit.resets_at) &&
        limit.resets_at > now / 1000) {
      rateLimits[key] = { used_percentage: limit.used_percentage, resets_at: limit.resets_at };
    }
  }
  // Some sessions have no account limits. Keep the last valid observation until it expires.
  if (Object.keys(rateLimits).length === 0) return '';

  const directory = path.join(homeDir, '.ai-status');
  const target = path.join(directory, 'claude-quota.json');
  const temporary = path.join(directory, `claude-quota-${randomUUID()}.tmp`);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try {
    await writeFile(temporary, JSON.stringify({ observedAt: now, rate_limits: rateLimits }), { mode: 0o600 });
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
  return Object.entries(rateLimits).map(([key, value]) =>
    `${key === 'five_hour' ? '5h' : '7d'}: ${Math.round(value.used_percentage)}% used`
  ).join(' | ');
}

async function main() {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 1024 * 1024) return;
    chunks.push(chunk);
  }
  const line = await writeSnapshot(JSON.parse(Buffer.concat(chunks).toString('utf8')), homedir());
  if (line) process.stdout.write(`${line}\n`);
}

if (require.main === module) void main().catch(() => { process.exitCode = 1; });
module.exports = { writeSnapshot };
