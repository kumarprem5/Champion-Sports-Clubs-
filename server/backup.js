import { bad } from './router.js';
import { db, DATA_DIR, today } from './db.js';
import { mkdirSync, readdirSync, rmSync, writeFileSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

export const BACKUP_DIR = resolve(DATA_DIR, 'backups');
mkdirSync(BACKUP_DIR, { recursive: true });
const TABLES = ['users', 'sports', 'categories', 'coaches', 'athletes', 'plans', 'subscriptions', 'invoices', 'payments', 'attendance'];
const stamp = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);

/** Consistent snapshot of the live database into a new file (safe while the app is running). */
export function snapshot(file) {
  rmSync(file, { force: true });
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  return file;
}

/** One automatic backup per day, last 14 kept. Lives on the same disk, so also download copies regularly. */
export function dailyBackup(keep = 14) {
  try {
    const f = resolve(BACKUP_DIR, `auto-${today()}.db`);
    if (!readdirSync(BACKUP_DIR).includes(`auto-${today()}.db`)) snapshot(f);
    const autos = readdirSync(BACKUP_DIR).filter((n) => n.startsWith('auto-')).sort();
    autos.slice(0, Math.max(autos.length - keep, 0)).forEach((n) => rmSync(resolve(BACKUP_DIR, n), { force: true }));
  } catch (e) { console.error('Automatic backup failed:', e.message); }
}
export const listBackups = () => readdirSync(BACKUP_DIR).filter((n) => n.endsWith('.db')).sort().reverse()
  .map((n) => ({ name: n, bytes: statSync(resolve(BACKUP_DIR, n)).size, when: statSync(resolve(BACKUP_DIR, n)).mtime.toISOString() }));
export const readBackupFile = (name) => readFileSync(resolve(BACKUP_DIR, name.replace(/[^\w.-]/g, '')));

/**
 * Replace all club data with the contents of an uploaded backup file.
 * A safety copy of the current data is saved first. Columns missing in an older backup are left empty.
 */
export function restoreFrom(buffer) {
  const tmp = resolve(BACKUP_DIR, `incoming-${stamp()}.db`);
  writeFileSync(tmp, buffer);
  const safety = resolve(BACKUP_DIR, `before-restore-${stamp()}.db`);
  try {
    if (buffer.subarray(0, 15).toString() !== 'SQLite format 3') throw bad('This is not a backup file made by this app');
    snapshot(safety);
    db.exec(`ATTACH DATABASE '${tmp.replace(/'/g, "''")}' AS bk`);
    try {
      const have = new Set(db.prepare("SELECT name FROM bk.sqlite_master WHERE type='table'").all().map((r) => r.name));
      for (const t of ['athletes', 'users', 'sports']) if (!have.has(t)) throw bad(`This file is missing the "${t}" table, so it is not a valid backup`);
      if (!db.prepare('SELECT 1 FROM bk.users LIMIT 1').get()) throw bad('This backup has no logins, so you would be locked out');
      db.exec('PRAGMA foreign_keys = OFF');
      db.exec('BEGIN');
      try {
        for (const t of [...TABLES].reverse()) db.exec(`DELETE FROM main.${t}`);
        let rows = 0;
        for (const t of TABLES) {
          if (!have.has(t)) continue;
          const mine = db.prepare(`PRAGMA main.table_info(${t})`).all().map((c) => c.name);
          const theirs = new Set(db.prepare(`PRAGMA bk.table_info(${t})`).all().map((c) => c.name));
          const cols = mine.filter((c) => theirs.has(c)).join(',');
          rows += Number(db.prepare(`INSERT INTO main.${t} (${cols}) SELECT ${cols} FROM bk.${t}`).run().changes);
        }
        db.exec('COMMIT');
        return { restored_rows: rows, safety_copy: safety.split('/').pop() };
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      finally { db.exec('PRAGMA foreign_keys = ON'); }
    } finally { db.exec('DETACH DATABASE bk'); }
  } catch (e) {
    if (/file is not a database|malformed/i.test(e.message)) throw bad('This is not a valid backup file');
    throw e;
  } finally { rmSync(tmp, { force: true }); }
}
