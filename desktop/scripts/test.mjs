// Runs the tests inside Electron's own Node, the same runtime and SQLite build the pharmacy gets.
import { spawnSync } from 'node:child_process';
import { readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { buildSync } from 'esbuild';
const electron = createRequire(import.meta.url)('electron');
const files = readdirSync('test').filter((f) => f.endsWith('.test.ts'));
rmSync('dist/test', { recursive: true, force: true });
buildSync({ entryPoints: files.map((f) => `test/${f}`), outdir: 'dist/test', bundle: true, platform: 'node', target: 'node16', external: ['better-sqlite3', 'node:test', 'electron'], sourcemap: 'inline' });
let failed = 0;
for (const f of files) {
  const r = spawnSync(electron, ['--enable-source-maps', `dist/test/${f.replace('.ts', '.js')}`], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8' });
  const out = r.stdout + r.stderr;
  const summary = /# pass (\d+)/.exec(out)?.[1];
  console.log(`${r.status === 0 ? 'ok  ' : 'FAIL'} ${f}  (${summary ?? '?'} passed)`);
  if (r.status !== 0) { failed++; console.log(out); }
}
process.exit(failed ? 1 : 0);
