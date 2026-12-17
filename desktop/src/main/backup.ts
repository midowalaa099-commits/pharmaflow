import Database from 'better-sqlite3';
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Core } from './core';
import { day, stamp } from './core';
import { type DB, SCHEMA_VERSION } from './db';

const NAME = /^pharmaflow-\d{4}-\d{2}-\d{2}\.db$/;
const KEEP = 60;

/** Null when the file is a healthy PharmaFlow database this version can open, otherwise the reason. */
export function inspect(file: string): string | null {
  let db: DB | undefined;
  try {
    db = new Database(file, { readonly: true, fileMustExist: true });
    if (db.pragma('quick_check', { simple: true }) !== 'ok') return 'الملف تالف';
    const version = db.pragma('user_version', { simple: true }) as number;
    if (version < 1 || !db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'sale_items'").get()) return 'هذا الملف ليس نسخة من برنامج PharmaFlow';
    if (version > SCHEMA_VERSION) return 'هذه النسخة من إصدار أحدث. ثبّت آخر إصدار من البرنامج أولًا';
    return null;
  } catch {
    return 'لا يمكن قراءة الملف';
  } finally {
    db?.close();
  }
}

/** One file per day, replaced during the day only after the new copy has been checked. */
async function backupTo(db: DB, dir: string, now: Date) {
  mkdirSync(dir, { recursive: true });
  const target = join(dir, `pharmaflow-${day(now)}.db`);
  const partial = `${target}.partial`;
  rmSync(partial, { force: true });
  await db.backup(partial);
  const problem = inspect(partial);
  if (problem) throw new Error(`Backup check failed: ${problem}`);
  for (const suffix of ['-wal', '-shm']) rmSync(partial + suffix, { force: true });
  renameSync(partial, target);
  const old = readdirSync(dir).filter((f) => NAME.test(f)).sort().slice(0, -KEEP);
  for (const f of old) rmSync(join(dir, f), { force: true });
}

export interface BackupResult { local: boolean; external: boolean | null }
let running: Promise<BackupResult> | null = null;

export function runBackup(x: Core, localDir: string, log: (e: unknown) => void): Promise<BackupResult> {
  running ??= (async () => {
    const result: BackupResult = { local: false, external: null };
    const now = x.clock();
    try {
      await backupTo(x.db, localDir, now);
      result.local = true;
      x.setSetting('last_backup', stamp(now));
    } catch (e) { log(e); }
    const external = x.setting('backup_dir');
    if (external) {
      try {
        // Without this check an unplugged flash drive would silently become a new folder on the hard disk.
        if (!existsSync(external)) throw new Error(`Backup folder is missing: ${external}`);
        await backupTo(x.db, external, now);
        result.external = true;
        x.setSetting('last_external_backup', stamp(now));
      } catch (e) { result.external = false; log(e); }
    }
    return result;
  })().finally(() => { running = null; });
  return running;
}

export const latestBackup = (dir: string) => {
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => NAME.test(f)).sort().reverse() : [];
  return files.map((f) => join(dir, f)).find((f) => statSync(f).size > 0 && inspect(f) === null) ?? null;
};

/** Swaps the database file before it is opened. The replaced one is kept next to the backups. */
export function applyRestore(dbFile: string, pending: string, backupsDir: string, now = new Date()) {
  if (!existsSync(pending)) return;
  mkdirSync(backupsDir, { recursive: true });
  const kept = join(backupsDir, `replaced-${stamp(now).replace(/[: ]/g, '-')}.db`);
  for (const suffix of ['', '-wal', '-shm']) if (existsSync(dbFile + suffix)) renameSync(dbFile + suffix, kept + suffix);
  renameSync(pending, dbFile);
}

export function stageRestore(source: string, pending: string) {
  const partial = `${pending}.partial`;
  copyFileSync(source, partial);
  renameSync(partial, pending);
}
