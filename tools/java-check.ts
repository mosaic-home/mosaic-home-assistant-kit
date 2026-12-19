// Compiles and runs the dependency-free Java checks for the token scope (needs a JDK on the path).
// Not part of `npm run check`, which must pass without a JDK; CI and maintainers run `npm run test:java`.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', 'packages', 'capacitor-home-assistant', 'android', 'src');
const pkg = join('dev', 'mosaichome', 'ha');
const sources = [
  join(root, 'main', 'java', pkg, 'TokenScope.java'),
  join(root, 'main', 'java', pkg, 'ScopedGet.java'),
  join(root, 'test', 'java', pkg, 'TokenScopeCheck.java'),
];

const out = mkdtempSync(join(tmpdir(), 'mosaic-java-check-'));
try {
  const compile = spawnSync('javac', ['-Xlint:all', '-Werror', '-d', out, ...sources], { stdio: 'inherit' });
  if (compile.status !== 0) process.exitCode = compile.status ?? 1;
  else {
    const run = spawnSync('java', ['-cp', out, 'dev.mosaichome.ha.TokenScopeCheck'], { stdio: 'inherit' });
    process.exitCode = run.status ?? 1;
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
