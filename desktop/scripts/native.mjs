// Fetches the Electron runtime and the SQLite binary built for it. npm's own install would fetch the build for this machine's Node.
// With a platform and an architecture it fetches the SQLite binary for that computer instead: node scripts/native.mjs win32 ia32
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
const require = createRequire(import.meta.url);
const version = require('electron/package.json').version;
const [platform = process.platform, arch = process.arch] = process.argv.slice(2);
execFileSync(process.execPath, [require.resolve('electron/install.js')], { stdio: 'inherit' });
execFileSync(process.execPath, [require.resolve('prebuild-install/bin.js'), '--runtime', 'electron', '--target', version, '--platform', platform, '--arch', arch], {
  cwd: dirname(require.resolve('better-sqlite3/package.json')),
  stdio: 'inherit',
});
