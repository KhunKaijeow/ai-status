import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import * as path from 'node:path';

export async function findExecutable(
  name: string, platform: NodeJS.Platform, extraDirectories: string[] = []
): Promise<string | undefined> {
  const file = platform === 'win32' ? `${name}.exe` : name;
  const directories = [...extraDirectories, ...(process.env.PATH ?? '').split(path.delimiter)];
  for (const directory of new Set(directories.filter(path.isAbsolute))) {
    const candidate = path.join(directory, file);
    try {
      if (!(await stat(candidate)).isFile()) continue;
      await access(candidate, platform === 'win32' ? constants.F_OK : constants.X_OK);
      return candidate;
    } catch {
      // Try the next directory.
    }
  }
  return undefined;
}
