import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApi } from './api';
import { applyRestore, inspect, latestBackup, runBackup, stageRestore } from './backup';
import { day, fail, UserError } from './core';
import { openDb } from './db';
import type { Native, PrintJob } from './native';

// Old display drivers are the usual cause of a black window on Windows 7, and nothing here needs the graphics card.
app.disableHardwareAcceleration();
if (process.env.PHARMAFLOW_DATA) app.setPath('userData', process.env.PHARMAFLOW_DATA);

const dataDir = app.getPath('userData');
const dbFile = join(dataDir, 'pharmaflow.db');
const pending = join(dataDir, 'restore.pending');
const backupsDir = join(dataDir, 'backups');
const logFile = join(dataDir, 'errors.log');

function log(e: unknown) {
  try {
    mkdirSync(dataDir, { recursive: true });
    if (existsSync(logFile) && statSync(logFile).size > 2e6) renameSync(logFile, `${logFile}.old`);
    appendFileSync(logFile, `${new Date().toISOString()} ${e instanceof Error ? e.stack : String(e)}\n`);
  } catch { /* a full disk must not stop the sale on screen */ }
}
process.on('uncaughtException', log);
process.on('unhandledRejection', log);

let win: BrowserWindow | null = null;

function openData() {
  mkdirSync(dataDir, { recursive: true });
  applyRestore(dbFile, pending, backupsDir);
  if (existsSync(dbFile) && inspect(dbFile) !== null) {
    // Opening it normally first lets SQLite finish whatever a power cut interrupted.
    try { openDb(dbFile).close(); } catch (e) { log(e); }
    const problem = inspect(dbFile);
    if (problem) {
      log(`Database problem: ${problem}`);
      const last = latestBackup(backupsDir);
      const choice = dialog.showMessageBoxSync({
        type: 'error', title: 'PharmaFlow', message: 'ملف البيانات لا يفتح', noLink: true,
        detail: last ? `${problem}.\nآخر نسخة احتياطية سليمة: ${day(statSync(last).mtime)}.\nالملف الحالي سيُحفظ ولن يُحذف.` : `${problem}.\nلا توجد نسخة احتياطية على هذا الجهاز. لا تحذف أي ملف واتصل بالدعم.`,
        buttons: last ? ['استرجاع آخر نسخة', 'إغلاق'] : ['إغلاق'], defaultId: 0, cancelId: last ? 1 : 0,
      });
      if (!last || choice !== 0) return null;
      stageRestore(last, pending);
      applyRestore(dbFile, pending, backupsDir);
    }
  }
  return openDb(dbFile, (db, from) => {
    mkdirSync(backupsDir, { recursive: true });
    const copy = join(backupsDir, `before-update-v${from}.db`);
    rmSync(copy, { force: true });
    db.prepare('VACUUM INTO ?').run(copy);
  });
}

async function print(job: PrintJob) {
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const file = join(app.getPath('temp'), `pharmaflow-print-${process.pid}-${Date.now()}.html`);
  try {
    writeFileSync(file, job.html, 'utf8');
    await w.loadFile(file);
    const heightMm = job.heightMm === 'roll' ? Math.ceil((await w.webContents.executeJavaScript('document.body.getBoundingClientRect().bottom') as number) / 96 * 25.4) + 6 : job.heightMm;
    await new Promise<void>((resolve, reject) => w.webContents.print({
      silent: job.silent, deviceName: job.printer || undefined, copies: job.copies ?? 1, printBackground: true,
      ...(heightMm ? { margins: { marginType: 'none' }, pageSize: { width: job.widthMm * 1000, height: heightMm * 1000 } } : { pageSize: 'A4' }),
    }, (ok, reason) => (ok || /cancel/i.test(reason) ? resolve() : reject(new UserError(`لم تتم الطباعة. تأكد أن الطابعة متصلة ومختارة في الإعدادات (${reason})`)))));
  } finally {
    w.destroy();
    rmSync(file, { force: true });
  }
}

function start() {
  const db = openData();
  if (!db) return app.quit();
  const api = createApi(db, undefined, log);
  const x = api.core;
  let quitting = false;
  const backup = () => runBackup(x, backupsDir, log);

  const native: Native = {
    info: async () => ({
      version: app.getVersion(), dataDir, lastBackup: x.setting('last_backup'), lastExternalBackup: x.setting('last_external_backup'),
      printers: (await win!.webContents.getPrintersAsync()).map((p) => ({ name: p.name, label: p.displayName || p.name, isDefault: p.isDefault })),
    }),
    backup: async () => { x.me(); return backup(); },
    chooseBackupDir: async () => {
      x.need('admin');
      const r = await dialog.showOpenDialog(win!, { title: 'اختر الفلاشة أو مجلد النسخ الاحتياطي', properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths[0]) return null;
      const root = r.filePaths[0];
      const dir = /PharmaFlow$/i.test(root) ? root : join(root, 'PharmaFlow');
      mkdirSync(dir, { recursive: true });
      x.setSetting('backup_dir', dir);
      return { dir, ...(await backup()) };
    },
    restore: async () => {
      // A new computer has no users yet: restoring there is how the pharmacy moves to it.
      const fresh = !x.get('SELECT 1 FROM users');
      if (!fresh) x.need('admin');
      const r = await dialog.showOpenDialog(win!, { title: 'اختر ملف النسخة الاحتياطية', filters: [{ name: 'PharmaFlow', extensions: ['db'] }], properties: ['openFile'] });
      if (r.canceled || !r.filePaths[0]) return false;
      const problem = inspect(r.filePaths[0]);
      if (problem) fail(problem);
      if (!fresh) {
        const ok = await dialog.showMessageBox(win!, {
          type: 'warning', title: 'استرجاع نسخة احتياطية', noLink: true, message: 'سيتم استبدال كل البيانات الحالية بالنسخة المختارة',
          detail: 'أي فاتورة سُجلت بعد تاريخ هذه النسخة لن تظهر. البيانات الحالية تُحفظ في مجلد النسخ الاحتياطية.', buttons: ['استرجاع', 'رجوع'], defaultId: 1, cancelId: 1,
        });
        if (ok.response !== 0) return false;
      }
      stageRestore(r.filePaths[0], pending);
      app.relaunch();
      quitting = true;
      app.quit();
      return true;
    },
    print: async (job: PrintJob) => { x.me(); await print(job); },
    saveCsv: async (i: { name: string; csv: string }) => {
      x.me();
      const r = await dialog.showSaveDialog(win!, { defaultPath: join(app.getPath('desktop'), `${i.name}-${x.today()}.csv`), filters: [{ name: 'Excel', extensions: ['csv'] }] });
      if (r.canceled || !r.filePath) return false;
      writeFileSync(r.filePath, '﻿' + i.csv, 'utf8'); // the mark makes Excel read the Arabic correctly
      return true;
    },
    openDataDir: async () => { x.need('admin'); await shell.openPath(dataDir); },
  };
  const fromUs = (e: Electron.IpcMainInvokeEvent) => e.senderFrame === win?.webContents.mainFrame;
  ipcMain.handle('api', (e, name: string, input: unknown) => (fromUs(e) ? api.call(name, input) : null));
  ipcMain.handle('native', async (e, name: keyof Native, input: any) => {
    if (!fromUs(e)) return null;
    try {
      return { ok: true, data: (await native[name](input)) ?? null };
    } catch (err) {
      if (err instanceof UserError) return { ok: false, error: err.message };
      log(err);
      return { ok: false, error: 'تعذر تنفيذ العملية. أعد المحاولة' };
    }
  });

  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1280, height: 760, minWidth: 960, minHeight: 600, show: false, backgroundColor: '#e6ecea', title: 'PharmaFlow', autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false, devTools: !app.isPackaged },
  });
  win.on('closed', () => { win = null; });
  win.once('ready-to-show', () => { win!.maximize(); win!.show(); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.on('render-process-gone', (_e, d) => { log(`Screen stopped: ${d.reason}`); if (d.reason !== 'clean-exit') win?.webContents.reload(); });
  win.webContents.on('before-input-event', (e, k) => {
    if (k.type !== 'keyDown' || !(k.control || k.meta)) return;
    const level = win!.webContents.getZoomLevel();
    if (k.key === '=' || k.key === '+') win!.webContents.setZoomLevel(Math.min(level + 0.5, 3));
    else if (k.key === '-') win!.webContents.setZoomLevel(Math.max(level - 0.5, -2));
    else if (k.key === '0') win!.webContents.setZoomLevel(0);
    else return;
    e.preventDefault();
  });
  win.loadFile(join(__dirname, 'ui', 'index.html'));

  setInterval(backup, 30 * 60 * 1000);
  if (x.setting('last_backup').slice(0, 10) < x.today() && x.get('SELECT 1 FROM users')) setTimeout(backup, 20000);

  app.on('before-quit', (e) => {
    if (quitting) return;
    e.preventDefault();
    quitting = true;
    win?.hide();
    const done = () => { try { db.close(); } catch (err) { log(err); } app.quit(); };
    if (x.get('SELECT 1 FROM users')) backup().then(done, done); else done();
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (!win) return app.relaunch(); // opened again while the closing backup was still being written
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(start).catch((e) => {
    log(e);
    const newer = e instanceof Error && e.message === 'NEWER_DATABASE';
    dialog.showErrorBox('PharmaFlow', newer ? 'البيانات من إصدار أحدث من هذا البرنامج. ثبّت آخر إصدار.' : `تعذر تشغيل البرنامج.\nملف التفاصيل: ${logFile}`);
    app.exit(1);
  });
}
