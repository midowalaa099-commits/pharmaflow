// electron-builder's own rebuild once left the Mac SQLite binary inside the 64-bit Windows program, so fetch it here and check what was packed.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const ARCH = { 0: 'ia32', 1: 'x64' }; // electron-builder's numbering
const MACHINE = { ia32: 0x14c, x64: 0x8664 };
export function beforePack({ electronPlatformName, arch }) {
  execFileSync(process.execPath, ['scripts/native.mjs', electronPlatformName, ARCH[arch]], { stdio: 'inherit' });
}
export function afterPack({ appOutDir, arch }) {
  for (const file of ['PharmaFlow.exe', 'resources/app.asar.unpacked/node_modules/better-sqlite3/build/Release/better_sqlite3.node']) {
    const b = readFileSync(join(appOutDir, file));
    if (b.toString('latin1', 0, 2) !== 'MZ' || b.readUInt16LE(b.readUInt32LE(60) + 4) !== MACHINE[ARCH[arch]]) throw new Error(`${file} is not a Windows ${ARCH[arch]} file`);
  }
}
