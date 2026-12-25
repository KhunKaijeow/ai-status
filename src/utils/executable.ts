import { constants } from 'node:fs';
import { access, realpath, stat } from 'node:fs/promises';
import * as path from 'node:path';
import { listDirEntries } from './fs.js';

type SupportedCli = 'agy' | 'codex' | 'copilot' | 'sqlite3';
const WINDOWS_INSTALLS: Record<SupportedCli, { directory: string[]; winget?: string }> = {
  agy: { directory: ['agy', 'bin'] },
  codex: { directory: ['Programs', 'OpenAI', 'Codex', 'bin'], winget: 'OpenAI.Codex' },
  copilot: { directory: ['GitHubCopilotCLI'], winget: 'GitHub.Copilot' },
  sqlite3: { directory: ['SQLite'], winget: 'SQLite.SQLite' },
};
const MAC_FORMULA: Record<SupportedCli, string> = { agy: 'antigravity-cli', codex: 'codex', copilot: 'copilot-cli', sqlite3: 'sqlite' };

function isInside(directory: string, file: string): boolean {
  const relative = path.relative(directory, file);
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

export async function findInstalledCli(
  name: SupportedCli, homeDir: string, platform: NodeJS.Platform
): Promise<string | undefined> {
  const directories = [path.join(homeDir, '.local', 'bin')];
  const trustedTargets: string[] = [];
  if (name === 'agy') directories.push(path.join(homeDir, '.gemini', 'bin'));
  if (name === 'codex') directories.push(path.join(homeDir, '.codex', 'bin'));
  if (platform === 'win32') {
    const local = path.join(homeDir, 'AppData', 'Local');
    const install = WINDOWS_INSTALLS[name];
    directories.push(path.join(local, ...install.directory));
    if (install.winget) {
      const packages = path.join(local, 'Microsoft', 'WinGet', 'Packages');
      const prefix = `${install.winget.toLowerCase()}_`;
      for (const folder of await listDirEntries(packages)) {
        if (folder.toLowerCase().startsWith(prefix)) directories.push(path.join(packages, folder));
      }
    }
  } else {
    directories.push('/usr/local/bin', '/usr/bin', '/bin');
    if (platform === 'darwin') {
      directories.push('/opt/homebrew/bin');
      for (const root of ['/usr/local', '/opt/homebrew']) {
        trustedTargets.push(path.join(root, 'Cellar', MAC_FORMULA[name]), path.join(root, 'Caskroom', MAC_FORMULA[name]));
      }
    }
  }

  const file = platform === 'win32' ? `${name}.exe` : name;
  const roots = [...directories, ...trustedTargets].filter(path.isAbsolute);
  for (const directory of directories.filter(path.isAbsolute)) {
    try {
      const candidate = await realpath(path.join(directory, file));
      if (!roots.some((root) => isInside(root, candidate))) continue;
      if (!(await stat(candidate)).isFile()) continue;
      await access(candidate, platform === 'win32' ? constants.F_OK : constants.X_OK);
      return candidate;
    } catch {
      // Try the next directory.
    }
  }
  return undefined;
}

const OS_ENV = new Set([
  'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR',
  'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TERM', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME',
  'XDG_CACHE_HOME', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY',
]);

export function cliEnvironment(platform: NodeJS.Platform, ambient: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(ambient).filter(([key]) => OS_ENV.has(key.toUpperCase())));
  const systemRoot = Object.entries(env).find(([key]) => key.toUpperCase() === 'SYSTEMROOT')?.[1];
  if (platform === 'win32' && systemRoot && path.isAbsolute(systemRoot)) {
    env.ComSpec = path.join(systemRoot, 'System32', 'cmd.exe');
  }
  env.PATH = platform === 'win32'
    ? systemRoot && path.isAbsolute(systemRoot) ? [path.join(systemRoot, 'System32'), systemRoot].join(path.delimiter) : ''
    : '/usr/bin:/bin:/usr/sbin:/sbin';
  return env;
}
