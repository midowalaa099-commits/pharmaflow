import { rmSync } from 'node:fs';
import { buildSync } from 'esbuild';
import react from '@vitejs/plugin-react';
import { build } from 'vite';
rmSync('dist', { recursive: true, force: true });
const node = { bundle: true, platform: 'node', target: 'node16', external: ['electron', 'better-sqlite3'], minify: false };
buildSync({ ...node, entryPoints: ['src/main/main.ts', 'src/main/preload.ts'], outdir: 'dist' });
// chrome108 is what Electron 22, the last version for Windows 7, is built on.
await build({ configFile: false, root: 'src/ui', base: './', plugins: [react()], logLevel: 'warn', build: { outDir: '../../dist/ui', target: 'chrome108', cssTarget: 'chrome108', chunkSizeWarningLimit: 2000 } });
