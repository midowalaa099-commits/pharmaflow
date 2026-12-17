import type { BackupResult } from './backup';

/** Millimetres. 'roll' is a receipt, cut as long as its content; a number is a label; nothing is an A4 page. */
export interface PrintJob { html: string; widthMm: number; heightMm?: number | 'roll'; printer: string; silent: boolean; copies?: number }

export interface Native {
  info(): Promise<{ version: string; dataDir: string; lastBackup: string; lastExternalBackup: string; printers: { name: string; label: string; isDefault: boolean }[] }>;
  backup(): Promise<BackupResult>;
  chooseBackupDir(): Promise<({ dir: string } & BackupResult) | null>;
  restore(): Promise<boolean>;
  print(job: PrintJob): Promise<void>;
  saveCsv(i: { name: string; csv: string }): Promise<boolean>;
  openDataDir(): Promise<void>;
}
