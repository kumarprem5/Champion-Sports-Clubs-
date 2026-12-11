import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR || resolve(here, '..', 'data');
mkdirSync(DATA_DIR, { recursive: true });
export const DB_PATH = process.env.DB_PATH || resolve(DATA_DIR, 'club.db');

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
  name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin','accountant','coach')),
  coach_id INTEGER, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS sports (
  id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, description TEXT, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY, sport_id INTEGER NOT NULL REFERENCES sports(id) ON DELETE CASCADE,
  name TEXT NOT NULL, min_age INTEGER NOT NULL DEFAULT 0, max_age INTEGER NOT NULL DEFAULT 99,
  gender TEXT NOT NULL DEFAULT 'Any' CHECK (gender IN ('Any','Male','Female')),
  UNIQUE (sport_id, name)
);
CREATE TABLE IF NOT EXISTS coaches (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, email TEXT,
  sport_id INTEGER REFERENCES sports(id) ON DELETE SET NULL,
  qualification TEXT, joined_on TEXT, salary REAL DEFAULT 0,
  max_athletes INTEGER NOT NULL DEFAULT 30,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive'))
);
CREATE TABLE IF NOT EXISTS athletes (
  id INTEGER PRIMARY KEY, code TEXT UNIQUE, name TEXT NOT NULL, dob TEXT, gender TEXT CHECK (gender IN ('Male','Female','Other')),
  phone TEXT, email TEXT, guardian_name TEXT, guardian_phone TEXT, address TEXT, blood_group TEXT,
  joined_on TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','suspended')),
  sport_id INTEGER REFERENCES sports(id) ON DELETE SET NULL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  coach_id INTEGER REFERENCES coaches(id) ON DELETE SET NULL,
  notes TEXT
);
CREATE INDEX IF NOT EXISTS ix_ath_sport ON athletes(sport_id);
CREATE INDEX IF NOT EXISTS ix_ath_cat ON athletes(category_id);
CREATE INDEX IF NOT EXISTS ix_ath_coach ON athletes(coach_id);
CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, sport_id INTEGER REFERENCES sports(id) ON DELETE SET NULL,
  amount REAL NOT NULL, period_months INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY, athlete_id INTEGER NOT NULL REFERENCES athletes(id) ON DELETE CASCADE,
  plan_id INTEGER NOT NULL REFERENCES plans(id), start_date TEXT NOT NULL, end_date TEXT,
  discount REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','cancelled'))
);
CREATE INDEX IF NOT EXISTS ix_sub_ath ON subscriptions(athlete_id);
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY, athlete_id INTEGER NOT NULL REFERENCES athletes(id) ON DELETE CASCADE,
  subscription_id INTEGER REFERENCES subscriptions(id) ON DELETE SET NULL,
  description TEXT NOT NULL, period_start TEXT, due_date TEXT NOT NULL,
  amount REAL NOT NULL, paid_amount REAL NOT NULL DEFAULT 0,
  UNIQUE (subscription_id, period_start)
);
CREATE INDEX IF NOT EXISTS ix_inv_ath ON invoices(athlete_id);
CREATE INDEX IF NOT EXISTS ix_inv_due ON invoices(due_date);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  athlete_id INTEGER NOT NULL REFERENCES athletes(id) ON DELETE CASCADE,
  amount REAL NOT NULL, paid_on TEXT NOT NULL, method TEXT NOT NULL DEFAULT 'cash', note TEXT, receipt_no TEXT
);
CREATE INDEX IF NOT EXISTS ix_pay_date ON payments(paid_on);
CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY, athlete_id INTEGER NOT NULL REFERENCES athletes(id) ON DELETE CASCADE,
  date TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('present','absent','late','excused')),
  marked_by INTEGER, UNIQUE (athlete_id, date)
);
CREATE INDEX IF NOT EXISTS ix_att_date ON attendance(date);
`);

/** Add columns introduced after the first release (safe on new and existing databases). */
const have = new Set(db.prepare('PRAGMA table_info(athletes)').all().map((c) => c.name));
for (const [col, type] of [['admission_date', 'TEXT'], ['weight_kg', 'REAL'], ['height_cm', 'REAL'], ['aadhaar', 'TEXT'],
  ['father_name', 'TEXT'], ['father_occupation', 'TEXT'], ['father_phone', 'TEXT'], ['father_aadhaar', 'TEXT'],
  ['mother_name', 'TEXT'], ['mother_occupation', 'TEXT'], ['emergency_phone', 'TEXT']]) {
  if (!have.has(col)) db.exec(`ALTER TABLE athletes ADD COLUMN ${col} ${type}`);
}
// Carry over the old single "guardian" fields into the father fields once.
db.exec("UPDATE athletes SET father_name = guardian_name WHERE father_name IS NULL AND guardian_name IS NOT NULL");
db.exec("UPDATE athletes SET father_phone = guardian_phone WHERE father_phone IS NULL AND guardian_phone IS NOT NULL");
db.exec("UPDATE athletes SET emergency_phone = COALESCE(guardian_phone, phone) WHERE emergency_phone IS NULL");
db.exec("UPDATE athletes SET admission_date = joined_on WHERE admission_date IS NULL");

// Biometric device user number for each athlete (used when importing punch files).
if (!db.prepare('PRAGMA table_info(athletes)').all().some((c) => c.name === 'biometric_id')) db.exec('ALTER TABLE athletes ADD COLUMN biometric_id TEXT');
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS ux_ath_bio ON athletes(biometric_id) WHERE biometric_id IS NOT NULL');

/** Run fn inside a transaction. */
export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

export const pad = (n, w = 5) => String(n).padStart(w, '0');
const p2 = (n) => String(n).padStart(2, '0');
export const fmtDate = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const today = () => fmtDate(new Date());
export function addMonths(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1 + n, 1);
  const last = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
  dt.setDate(Math.min(d, last));
  return fmtDate(dt);
}
export function addDays(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return fmtDate(new Date(y, m - 1, d + n));
}
