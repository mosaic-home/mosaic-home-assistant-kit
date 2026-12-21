/**
 * Publishes the kit's packages to npm from this machine, in dependency order, skipping any whose
 * version is already published. Builds and checks everything first. Needs `npm login` (npm asks for
 * a second factor in the browser or terminal as it publishes).
 *
 *   npm run release            publish what is new
 *   npm run release -- --dry   show what would be published
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const dry = process.argv.includes('--dry');
const windows = process.platform === 'win32';
/** Dependencies before the packages that use them. */
const ORDER = ['ha-client', 'cards', 'ha-java', 'capacitor-home-assistant', 'ha-widgets', 'capacitor-ha-widgets'];

function npm(args: string[], cwd: string): void {
  const result = spawnSync('npm', args, { cwd, stdio: 'inherit', shell: windows });
  if (result.status !== 0) throw new Error(`npm ${args.join(' ')} failed in ${cwd}`);
}

function published(name: string, version: string): boolean {
  try {
    return execFileSync('npm', ['view', `${name}@${version}`, 'version'], { encoding: 'utf8', shell: windows, stdio: ['ignore', 'pipe', 'ignore'] }).trim() === version;
  } catch {
    return false;
  }
}

npm(['run', 'build'], root);
npm(['run', 'check'], root);

for (const dir of ORDER) {
  const cwd = join(root, 'packages', dir);
  const { name, version } = JSON.parse(readFileSync(join(cwd, 'package.json'), 'utf8')) as { name: string; version: string };
  if (published(name, version)) {
    console.log(`${name}@${version} is already on npm`);
    continue;
  }
  console.log(`${dry ? 'Would publish' : 'Publishing'} ${name}@${version}`);
  npm(['publish', ...(dry ? ['--dry-run'] : [])], cwd);
}
