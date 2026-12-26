// Compiles and runs the dependency-free Java checks (needs a JDK on the path): the token scope, the
// WebSocket client, when a failed call counts as signed out, how a template answer on the WebSocket is read,
// the widget sizing rules against the cases the TypeScript tests share, and the live update rules (which widgets
// a change affects, tap bursts, reconnect backoff, when live mode runs), when content counts as stale, when a
// tap may act, and what is asked before it does.
// Not part of `npm run check`, which must pass without a JDK; CI and maintainers run `npm run test:java`.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const packages = join(import.meta.dirname, '..', 'packages');
const ha = join(packages, 'ha-java', 'src');
const haPkg = join('dev', 'mosaichome', 'ha');
const widgets = join(packages, 'capacitor-ha-widgets', 'android', 'src');
const widgetsPkg = join('dev', 'mosaichome', 'hawidgets');

const checks: { sources: string[]; main: string; args: string[] }[] = [
  {
    sources: [join(ha, 'main', 'java', haPkg, 'TokenScope.java'), join(ha, 'main', 'java', haPkg, 'ScopedGet.java'), join(ha, 'test', 'java', haPkg, 'TokenScopeCheck.java')],
    main: 'dev.mosaichome.ha.TokenScopeCheck',
    args: [],
  },
  {
    sources: [join(ha, 'main', 'java', haPkg, 'TokenScope.java'), join(ha, 'main', 'java', haPkg, 'WsFrames.java'), join(ha, 'main', 'java', haPkg, 'WebSocketClient.java'), join(ha, 'test', 'java', haPkg, 'WebSocketCheck.java')],
    main: 'dev.mosaichome.ha.WebSocketCheck',
    args: [],
  },
  {
    sources: [join(ha, 'main', 'java', haPkg, 'TemplateReply.java'), join(ha, 'test', 'java', haPkg, 'TemplateReplyCheck.java')],
    main: 'dev.mosaichome.ha.TemplateReplyCheck',
    args: [],
  },
  {
    sources: [join(ha, 'main', 'java', haPkg, 'AuthRetry.java'), join(ha, 'test', 'java', haPkg, 'AuthRetryCheck.java')],
    main: 'dev.mosaichome.ha.AuthRetryCheck',
    args: [],
  },
  {
    sources: [join(widgets, 'main', 'java', widgetsPkg, 'FailureNotice.java'), join(widgets, 'test', 'java', widgetsPkg, 'FailureNoticeCheck.java')],
    main: 'dev.mosaichome.hawidgets.FailureNoticeCheck',
    args: [],
  },
  {
    sources: [join(widgets, 'main', 'java', widgetsPkg, 'Staleness.java'), join(widgets, 'main', 'java', widgetsPkg, 'FailureNotice.java'), join(widgets, 'test', 'java', widgetsPkg, 'StalenessCheck.java')],
    main: 'dev.mosaichome.hawidgets.StalenessCheck',
    args: [],
  },
  {
    sources: [join(widgets, 'main', 'java', widgetsPkg, 'TapGuard.java'), join(widgets, 'test', 'java', widgetsPkg, 'TapGuardCheck.java')],
    main: 'dev.mosaichome.hawidgets.TapGuardCheck',
    args: [],
  },
  {
    sources: [join(widgets, 'main', 'java', widgetsPkg, 'Confirm.java'), join(widgets, 'test', 'java', widgetsPkg, 'ConfirmCheck.java')],
    main: 'dev.mosaichome.hawidgets.ConfirmCheck',
    args: [join(packages, 'ha-widgets', 'test', 'confirm-cases.txt')],
  },
  {
    sources: [join(widgets, 'main', 'java', widgetsPkg, 'Sizing.java'), join(widgets, 'main', 'java', widgetsPkg, 'PersonLayout.java'), join(widgets, 'test', 'java', widgetsPkg, 'SizingCheck.java')],
    main: 'dev.mosaichome.hawidgets.SizingCheck',
    args: [join(packages, 'ha-widgets', 'test', 'sizing-cases.txt')],
  },
  {
    sources: ['Listeners.java', 'TapBurst.java', 'Backoff.java', 'LiveMode.java'].map((f) => join(widgets, 'main', 'java', widgetsPkg, f)).concat(join(widgets, 'test', 'java', widgetsPkg, 'LiveCheck.java')),
    main: 'dev.mosaichome.hawidgets.LiveCheck',
    args: [],
  },
];

for (const check of checks) {
  const out = mkdtempSync(join(tmpdir(), 'mosaic-java-check-'));
  try {
    const compile = spawnSync('javac', ['-Xlint:all', '-Werror', '-encoding', 'UTF-8', '-d', out, ...check.sources], { stdio: 'inherit' });
    if (compile.status !== 0) {
      process.exitCode = compile.status ?? 1;
      continue;
    }
    const run = spawnSync('java', ['-Dfile.encoding=UTF-8', '-cp', out, check.main, ...check.args], { stdio: 'inherit' });
    if (run.status !== 0) process.exitCode = run.status ?? 1;
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}
