import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { promisify } from 'node:util';
import { readCopilotQuota } from '../providers/copilotQuota.js';
import { cliEnvironment, findInstalledCli } from '../utils/executable.js';

const run = promisify(execFile);

export const QUOTA_CLI_SETUP = {
  codex: {
    name: 'Codex',
    cli: 'codex',
    install: 'https://learn.chatgpt.com/docs/codex/cli',
    notes: 'Codex CLI checks ChatGPT quota after a reset without starting a chat. Session files still provide local usage.',
  },
  antigravity: {
    name: 'Antigravity',
    cli: 'agy',
    install: 'https://antigravity.google/docs/cli/',
    notes: 'Antigravity CLI reports account quota and reset times for its model groups.',
  },
  copilot: {
    name: 'GitHub Copilot',
    cli: 'copilot',
    install: 'https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/install-copilot-cli',
    notes: 'The standalone Copilot CLI reads account quotas. Local session files contain activity and token totals.',
  },
} as const;

export function isQuotaCliProvider(id: unknown): id is keyof typeof QUOTA_CLI_SETUP {
  return typeof id === 'string' && Object.hasOwn(QUOTA_CLI_SETUP, id);
}

export async function checkQuotaCli(
  id: keyof typeof QUOTA_CLI_SETUP,
  canRun: () => boolean,
  allowOnline: () => boolean,
): Promise<string> {
  const cwd = homedir();
  const platform = process.platform;
  const executable = await findInstalledCli(QUOTA_CLI_SETUP[id].cli, cwd, platform);
  if (!executable) return 'CLI not found in supported locations';
  if (!canRun()) return 'Installed · Sign-in check requires Workspace Trust';
  if (id === 'copilot') {
    if (!allowOnline()) return 'Installed · Sign-in check requires online quota permission';
    const result = await readCopilotQuota(cwd, platform, () => canRun() && allowOnline());
    if (result.quotas.length) return 'Installed · Signed in';
    if (result.signedIn === false) return 'Installed · Signed out';
    return 'Installed · Sign-in could not be verified';
  }
  try {
    await run(executable, ['login', id === 'codex' ? 'status' : '--status'], {
      cwd, env: cliEnvironment(platform), timeout: 8_000, maxBuffer: 32 * 1024, windowsHide: true,
    });
    return 'Installed · Signed in';
  } catch (error) {
    const failure = error as { code?: number | string; killed?: boolean; stderr?: string; stdout?: string };
    const signedOut = failure.code === 1 && !failure.killed && (id === 'antigravity' ||
      /not logged in|not signed in/i.test(`${failure.stdout ?? ''}\n${failure.stderr ?? ''}`));
    return signedOut ? 'Installed · Signed out' : 'Installed · Sign-in could not be verified';
  }
}
