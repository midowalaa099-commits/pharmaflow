import Database from 'better-sqlite3';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApi } from '../src/main/api';
import { applyRestore, inspect, latestBackup, runBackup, stageRestore } from '../src/main/backup';
import { openDb } from '../src/main/db';

test('back up, break the file, restore, and nothing is lost', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pharmaflow-'));
  const file = join(dir, 'pharmaflow.db');
  const backups = join(dir, 'backups');
  const usb = join(dir, 'usb');
  mkdirSync(usb);
  const db = openDb(file);
  const api = createApi(db);
  api.call('app.setup', { pharmacy: 'x', owner: 'y', password: '1234' });
  api.call('settings.save', { backup_dir: usb });
  const errors: unknown[] = [];
  assert.deepEqual(await runBackup(api.core, backups, (e) => errors.push(e)), { local: true, external: true });
  assert.deepEqual(readdirSync(usb).length, 1);
  rmSync(usb, { recursive: true });
  assert.deepEqual(await runBackup(api.core, backups, (e) => errors.push(e)), { local: true, external: false });
  assert.equal(existsSync(usb), false, 'an unplugged drive is not recreated as a folder');
  db.close();

  writeFileSync(file, 'garbage');
  assert.notEqual(inspect(file), null);
  const last = latestBackup(backups)!;
  stageRestore(last, join(dir, 'restore.pending'));
  applyRestore(file, join(dir, 'restore.pending'), backups);
  assert.equal(inspect(file), null);
  const again = openDb(file);
  assert.equal(again.prepare('SELECT name FROM users').pluck().get(), 'y');
  again.close();
  assert.ok(readdirSync(backups).some((f) => f.startsWith('replaced-')), 'the damaged file is kept');

  const other = join(dir, 'other.db');
  new Database(other).exec('CREATE TABLE a (b)').close();
  assert.match(inspect(other)!, /ليس نسخة/);
  rmSync(dir, { recursive: true });
});

test('a database from a newer version is refused, not damaged', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pharmaflow-'));
  const file = join(dir, 'a.db');
  const db = openDb(file);
  db.pragma('user_version = 99');
  db.close();
  assert.throws(() => openDb(file), /NEWER_DATABASE/);
  rmSync(dir, { recursive: true });
});
