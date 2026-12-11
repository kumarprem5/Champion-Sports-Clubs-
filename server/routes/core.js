import { db, tx, pad, today } from '../db.js';
import { hashPassword, verifyPassword, makeToken } from '../auth.js';
import { bad, notFound } from '../router.js';
import { num, str, date, required, oneOf, ageOn, csv, where } from '../util.js';
import { snapshot, BACKUP_DIR, listBackups, readBackupFile, restoreFrom } from '../backup.js';
import { resolve } from 'node:path';
import { rmSync, readFileSync } from 'node:fs';

const ADMIN = ['admin'];

export function mount(app) {
  app.get('/api/config', 'open', () => ({ club_name: process.env.CLUB_NAME || 'Champion Sports Club Rewari', club_address: process.env.CLUB_ADDRESS || '' }));

  /* ---------- auth ---------- */
  app.post('/api/login', 'open', ({ body }) => {
    required(body, ['username', 'password']);
    const u = db.prepare('SELECT * FROM users WHERE username = ? AND active = 1').get(String(body.username).trim());
    if (!u || !verifyPassword(String(body.password), u.password_hash)) throw Object.assign(new Error('Wrong username or password'), { status: 401 });
    return { token: makeToken(u), user: { id: u.id, name: u.name, role: u.role, username: u.username } };
  });
  app.get('/api/me', ({ user }) => user);
  app.post('/api/change-password', ({ body, user }) => {
    required(body, ['old_password', 'new_password']);
    if (String(body.new_password).length < 8) throw bad('New password must be at least 8 characters');
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    if (!verifyPassword(String(body.old_password), u.password_hash)) throw bad('Current password is incorrect');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(String(body.new_password)), user.id);
    return { ok: true };
  });

  /* ---------- users (admin) ---------- */
  app.get('/api/users', ADMIN, () => db.prepare('SELECT id, username, name, role, coach_id, active FROM users ORDER BY name').all());
  app.post('/api/users', ADMIN, ({ body }) => {
    required(body, ['username', 'name', 'role', 'password']);
    oneOf(body.role, ['admin', 'accountant', 'coach'], 'role');
    if (body.role === 'coach' && !num(body.coach_id)) throw bad('Choose which coach this login belongs to');
    if (String(body.password).length < 8) throw bad('Password must be at least 8 characters');
    const r = db.prepare('INSERT INTO users (username, name, role, coach_id, password_hash) VALUES (?,?,?,?,?)')
      .run(String(body.username).trim(), String(body.name).trim(), body.role, num(body.coach_id), hashPassword(String(body.password)));
    return { id: Number(r.lastInsertRowid) };
  });
  app.delete('/api/users/:id', ADMIN, ({ params, user }) => {
    if (Number(params.id) === user.id) throw bad('You cannot delete your own account');
    db.prepare('DELETE FROM users WHERE id = ?').run(params.id);
  });

  /** Download a consistent copy of the whole database. Keep it somewhere safe (it includes hashed logins). */
  app.get('/api/admin/backup', ADMIN, () => {
    const f = snapshot(resolve(BACKUP_DIR, 'download.tmp.db'));
    const data = readFileSync(f); rmSync(f, { force: true });
    return { __file: data, filename: `club-backup-${today()}.db` };
  });
  app.get('/api/admin/backups', ADMIN, () => listBackups());
  app.get('/api/admin/backups/:name', ADMIN, ({ params }) => ({ __file: readBackupFile(params.name), filename: params.name }));
  /** Upload a backup file (raw bytes). Replaces all current data; a safety copy is kept first. */
  app.post('/api/admin/restore', ADMIN, ({ body }) => {
    if (!Buffer.isBuffer(body) || !body.length) throw bad('Choose a backup file to upload');
    return restoreFrom(body);
  });

  /**
   * Wipe all club data (athletes, fees, attendance, coaches, sports, plans) and the demo staff logins.
   * Keeps every admin login so you are not locked out. The caller must type the confirmation phrase.
   */
  app.post('/api/admin/clear-data', ADMIN, ({ body }) => {
    if (body.confirm !== 'DELETE ALL DATA') throw bad('Type DELETE ALL DATA exactly to confirm');
    return tx(() => {
      for (const t of ['attendance', 'payments', 'invoices', 'subscriptions', 'plans', 'athletes', 'coaches', 'categories', 'sports']) db.exec(`DELETE FROM ${t}`);
      const r = db.prepare("DELETE FROM users WHERE role <> 'admin'").run();
      return { ok: true, staff_logins_removed: Number(r.changes) };
    });
  });

  /* ---------- sports ---------- */
  app.get('/api/sports', () => db.prepare(`
    SELECT s.*, (SELECT COUNT(*) FROM athletes a WHERE a.sport_id = s.id AND a.status='active') AS athletes,
           (SELECT COUNT(*) FROM coaches c WHERE c.sport_id = s.id AND c.status='active') AS coaches
    FROM sports s ORDER BY s.name`).all());
  app.post('/api/sports', ADMIN, ({ body }) => {
    required(body, ['name']);
    const r = db.prepare('INSERT INTO sports (name, description) VALUES (?,?)').run(str(body.name), str(body.description));
    return { id: Number(r.lastInsertRowid) };
  });
  app.put('/api/sports/:id', ADMIN, ({ params, body }) => {
    required(body, ['name']);
    db.prepare('UPDATE sports SET name=?, description=?, active=? WHERE id=?').run(str(body.name), str(body.description), body.active === 0 ? 0 : 1, params.id);
  });
  app.delete('/api/sports/:id', ADMIN, ({ params }) => { db.prepare('DELETE FROM sports WHERE id=?').run(params.id); });

  /* ---------- categories ---------- */
  app.get('/api/categories', ({ query }) => {
    const w = where([['c.sport_id = ?', query.sport_id]]);
    return db.prepare(`SELECT c.*, s.name AS sport,
        (SELECT COUNT(*) FROM athletes a WHERE a.category_id = c.id AND a.status='active') AS athletes
      FROM categories c JOIN sports s ON s.id = c.sport_id ${w.sql} ORDER BY s.name, c.min_age, c.name`).all(...w.params);
  });
  const catFields = (b) => {
    required(b, ['sport_id', 'name']);
    const min = num(b.min_age, 0), max = num(b.max_age, 99);
    if (min > max) throw bad('Minimum age cannot be above maximum age');
    return [num(b.sport_id), str(b.name), min, max, oneOf(b.gender || 'Any', ['Any', 'Male', 'Female'], 'gender')];
  };
  app.post('/api/categories', ADMIN, ({ body }) => {
    const r = db.prepare('INSERT INTO categories (sport_id,name,min_age,max_age,gender) VALUES (?,?,?,?,?)').run(...catFields(body));
    return { id: Number(r.lastInsertRowid) };
  });
  app.put('/api/categories/:id', ADMIN, ({ params, body }) => {
    db.prepare('UPDATE categories SET sport_id=?,name=?,min_age=?,max_age=?,gender=? WHERE id=?').run(...catFields(body), params.id);
  });
  app.delete('/api/categories/:id', ADMIN, ({ params }) => { db.prepare('DELETE FROM categories WHERE id=?').run(params.id); });
  /** Suggest the category for an athlete based on sport, age (from DOB) and gender. */
  app.get('/api/categories/suggest', ({ query }) => {
    const age = ageOn(query.dob);
    if (!query.sport_id || age === null) return { category: null };
    const g = query.gender === 'Female' ? 'Female' : query.gender === 'Male' ? 'Male' : null;
    return { category: db.prepare(`SELECT * FROM categories WHERE sport_id = ? AND ? BETWEEN min_age AND max_age
      AND (gender='Any' OR gender = ?) ORDER BY (gender='Any'), (max_age - min_age) LIMIT 1`).get(num(query.sport_id), age, g) || null };
  });

  /* ---------- coaches ---------- */
  const coachSelect = `
    SELECT c.*, s.name AS sport,
      (SELECT COUNT(*) FROM athletes a WHERE a.coach_id = c.id AND a.status='active') AS athletes
    FROM coaches c LEFT JOIN sports s ON s.id = c.sport_id`;
  app.get('/api/coaches', ({ query }) => {
    const w = where([['c.sport_id = ?', query.sport_id], ['c.status = ?', query.status]]);
    return db.prepare(`${coachSelect} ${w.sql} ORDER BY c.name`).all(...w.params);
  });
  app.get('/api/coaches/:id', ({ params }) => {
    const c = db.prepare(`${coachSelect} WHERE c.id = ?`).get(params.id);
    if (!c) throw notFound();
    c.roster = db.prepare(`SELECT a.id, a.code, a.name, a.status, cat.name AS category FROM athletes a
      LEFT JOIN categories cat ON cat.id = a.category_id WHERE a.coach_id = ? ORDER BY a.name`).all(params.id);
    return c;
  });
  const coachFields = (b) => {
    required(b, ['name']);
    return [str(b.name), str(b.phone), str(b.email), num(b.sport_id), str(b.qualification), date(b.joined_on, 'joined on'), num(b.salary, 0), num(b.max_athletes, 30), oneOf(b.status || 'active', ['active', 'inactive'], 'status')];
  };
  app.post('/api/coaches', ADMIN, ({ body }) => {
    const r = db.prepare('INSERT INTO coaches (name,phone,email,sport_id,qualification,joined_on,salary,max_athletes,status) VALUES (?,?,?,?,?,?,?,?,?)').run(...coachFields(body));
    return { id: Number(r.lastInsertRowid) };
  });
  app.put('/api/coaches/:id', ADMIN, ({ params, body }) => {
    db.prepare('UPDATE coaches SET name=?,phone=?,email=?,sport_id=?,qualification=?,joined_on=?,salary=?,max_athletes=?,status=? WHERE id=?').run(...coachFields(body), params.id);
  });
  app.delete('/api/coaches/:id', ADMIN, ({ params }) => { db.prepare('DELETE FROM coaches WHERE id=?').run(params.id); });

  /** Move a list of athletes to a coach (or unassign with coach_id = null). */
  app.post('/api/coaches/assign', ADMIN, ({ body }) => {
    if (!Array.isArray(body.athlete_ids) || !body.athlete_ids.length) throw bad('Select at least one athlete');
    const coach = num(body.coach_id);
    if (coach !== null && !db.prepare('SELECT 1 FROM coaches WHERE id=?').get(coach)) throw bad('Coach not found');
    const st = db.prepare('UPDATE athletes SET coach_id = ? WHERE id = ?');
    tx(() => body.athlete_ids.forEach((id) => st.run(coach, Number(id))));
    return { updated: body.athlete_ids.length };
  });
  /**
   * Auto-distribute: give every active athlete in the sport who has no coach to the coach with
   * the lightest load (respecting max_athletes). `rebalance: true` first clears all assignments in that sport.
   */
  app.post('/api/coaches/auto-assign', ADMIN, ({ body }) => {
    required(body, ['sport_id']);
    const sport = num(body.sport_id);
    return tx(() => {
      if (body.rebalance) db.prepare("UPDATE athletes SET coach_id = NULL WHERE sport_id = ? AND status='active'").run(sport);
      const coaches = db.prepare(`SELECT c.id, c.name, c.max_athletes AS cap,
          (SELECT COUNT(*) FROM athletes a WHERE a.coach_id=c.id AND a.status='active') AS load
        FROM coaches c WHERE c.sport_id = ? AND c.status='active'`).all(sport);
      if (!coaches.length) throw bad('No active coaches for this sport');
      // Keep athletes of the same category together where possible by sorting.
      const pending = db.prepare("SELECT id FROM athletes WHERE sport_id = ? AND status='active' AND coach_id IS NULL ORDER BY category_id, id").all(sport);
      const upd = db.prepare('UPDATE athletes SET coach_id=? WHERE id=?');
      let assigned = 0;
      for (const a of pending) {
        coaches.sort((x, y) => x.load / x.cap - y.load / y.cap);
        const c = coaches.find((k) => k.load < k.cap);
        if (!c) break;
        upd.run(c.id, a.id); c.load++; assigned++;
      }
      return { assigned, unassigned: pending.length - assigned, coaches: coaches.map(({ id, name, load, cap }) => ({ id, name, load, cap })) };
    });
  });

  /* ---------- athletes ---------- */
  const athSelect = `
    SELECT a.*, s.name AS sport, cat.name AS category, co.name AS coach,
      (SELECT COALESCE(SUM(i.amount - i.paid_amount),0) FROM invoices i WHERE i.athlete_id = a.id) AS balance,
      (SELECT COALESCE(SUM(i.amount - i.paid_amount),0) FROM invoices i WHERE i.athlete_id = a.id AND i.due_date < date('now','localtime') AND i.paid_amount < i.amount) AS overdue
    FROM athletes a LEFT JOIN sports s ON s.id=a.sport_id LEFT JOIN categories cat ON cat.id=a.category_id LEFT JOIN coaches co ON co.id=a.coach_id`;
  function athleteWhere(q) {
    const w = where([
      ['(a.name LIKE ? OR a.code LIKE ? OR a.phone LIKE ? OR a.father_phone LIKE ?)', q.search ? Array(4).fill(`%${q.search}%`) : null],
      ['a.sport_id = ?', q.sport_id], ['a.category_id = ?', q.category_id], ['a.status = ?', q.status], ['a.gender = ?', q.gender],
      [q.coach_id === 'none' ? 'a.coach_id IS NULL' : 'a.coach_id = ?', q.coach_id === 'none' ? 'x' : q.coach_id],
    ]);
    if (q.dues === '1') w.sql += (w.sql ? ' AND' : 'WHERE') + " EXISTS (SELECT 1 FROM invoices i WHERE i.athlete_id=a.id AND i.paid_amount<i.amount AND i.due_date < date('now','localtime'))";
    return w;
  }
  app.get('/api/athletes', ({ query }) => {
    const w = athleteWhere(query);
    const limit = Math.min(num(query.limit, 25), 500), page = Math.max(num(query.page, 1), 1);
    const sorts = { name: 'a.name', code: 'a.code', joined_on: 'a.joined_on', balance: 'balance', sport: 's.name' };
    const order = `${sorts[query.sort] || 'a.name'} ${query.dir === 'desc' ? 'DESC' : 'ASC'}`;
    const total = db.prepare(`SELECT COUNT(*) AS n FROM athletes a ${w.sql}`).get(...w.params).n;
    const rows = db.prepare(`${athSelect} ${w.sql} ORDER BY ${order} LIMIT ? OFFSET ?`).all(...w.params, limit, (page - 1) * limit);
    rows.forEach((r) => { r.age = ageOn(r.dob); });
    return { rows, total, page, pages: Math.max(Math.ceil(total / limit), 1) };
  });
  app.get('/api/athletes/:id', ({ params }) => {
    const a = db.prepare(`${athSelect} WHERE a.id = ?`).get(params.id);
    if (!a) throw notFound('Athlete not found');
    a.age = ageOn(a.dob);
    a.subscriptions = db.prepare(`SELECT sb.*, p.name AS plan, p.amount, p.period_months FROM subscriptions sb JOIN plans p ON p.id=sb.plan_id WHERE sb.athlete_id=? ORDER BY sb.start_date DESC`).all(params.id);
    a.invoices = db.prepare(`SELECT * FROM invoices WHERE athlete_id=? ORDER BY due_date DESC LIMIT 50`).all(params.id);
    a.payments = db.prepare(`SELECT * FROM payments WHERE athlete_id=? ORDER BY paid_on DESC, id DESC LIMIT 50`).all(params.id);
    const att = db.prepare(`SELECT status, COUNT(*) AS n FROM attendance WHERE athlete_id=? AND date >= date('now','localtime','-90 day') GROUP BY status`).all(params.id);
    const tot = att.reduce((s, r) => s + r.n, 0), pres = att.filter((r) => r.status === 'present' || r.status === 'late').reduce((s, r) => s + r.n, 0);
    a.attendance = { days: tot, rate: tot ? Math.round((pres / tot) * 1000) / 10 : null, breakdown: Object.fromEntries(att.map((r) => [r.status, r.n])) };
    a.recent_attendance = db.prepare('SELECT date, status FROM attendance WHERE athlete_id=? ORDER BY date DESC LIMIT 30').all(params.id);
    return a;
  });
  const MOBILE = /^(\+?91[- ]?)?[6-9]\d{9}$/;
  function mobile(v, label, req = false) {
    const t = str(v);
    if (!t) { if (req) throw bad(`${label} is required`); return null; }
    const clean = t.replace(/[\s-]/g, '');
    if (!MOBILE.test(clean)) throw bad(`${label} must be a valid 10-digit mobile number`);
    return clean.slice(-10);
  }
  function aadhaar(v, label) {
    const t = str(v); if (!t) return null;
    const d = t.replace(/[\s-]/g, '');
    if (!/^\d{12}$/.test(d)) throw bad(`${label} must be 12 digits`);
    return d;
  }
  function range(v, lo, hi, label) {
    const n = num(v); if (n === null) return null;
    if (!(n >= lo && n <= hi)) throw bad(`${label} must be between ${lo} and ${hi}`);
    return n;
  }
  function athleteFields(b) {
    required(b, ['name', 'joined_on', 'dob', 'father_name', 'address']);
    if (b.gender) oneOf(b.gender, ['Male', 'Female', 'Other'], 'gender');
    const dob = date(b.dob, 'date of birth', true);
    if (dob > today()) throw bad('Date of birth cannot be in the future');
    if (b.category_id && b.sport_id) {
      const c = db.prepare('SELECT sport_id FROM categories WHERE id=?').get(num(b.category_id));
      if (!c || c.sport_id !== num(b.sport_id)) throw bad('Category does not belong to the selected sport');
    }
    const fatherPhone = mobile(b.father_phone, "Father's mobile number", true);
    const emergency = mobile(b.emergency_phone, 'Emergency contact number', true);
    const joined = date(b.joined_on, 'joining date', true);
    return [str(b.name), dob, str(b.gender), mobile(b.phone, 'Mobile number'), str(b.email), str(b.father_name), fatherPhone,
      str(b.address), str(b.blood_group), joined, oneOf(b.status || 'active', ['active', 'inactive', 'suspended'], 'status'),
      num(b.sport_id), num(b.category_id), num(b.coach_id), str(b.notes),
      date(b.admission_date, 'admission date') || joined, range(b.weight_kg, 5, 250, 'Weight (kg)'), range(b.height_cm, 40, 260, 'Height (cm)'), aadhaar(b.aadhaar, 'Aadhaar number'),
      str(b.father_name), str(b.father_occupation), fatherPhone, aadhaar(b.father_aadhaar, "Father's Aadhaar number"), str(b.mother_name), str(b.mother_occupation), emergency];
  }
  // guardian_name / guardian_phone are kept in step with the father fields so older reports keep working.
  const COLS = 'name,dob,gender,phone,email,guardian_name,guardian_phone,address,blood_group,joined_on,status,sport_id,category_id,coach_id,notes,admission_date,weight_kg,height_cm,aadhaar,father_name,father_occupation,father_phone,father_aadhaar,mother_name,mother_occupation,emergency_phone';
  const dupAdmission = (no, selfId = 0) => { if (no && db.prepare('SELECT 1 FROM athletes WHERE code=? AND id<>?').get(no, selfId)) throw bad(`Admission no. ${no} is already used`); };
  /** Biometric device ID is saved separately so older clients that do not send it leave it untouched. */
  function saveBiometric(id, body) {
    if (!('biometric_id' in body)) return;
    const b = str(body.biometric_id);
    if (b !== null && !/^[A-Za-z0-9._-]{1,20}$/.test(b)) throw bad('Biometric ID can only have letters, numbers, dot, dash and underscore (max 20)');
    if (b !== null && db.prepare("SELECT 1 FROM athletes WHERE LOWER(LTRIM(biometric_id,'0'))=LOWER(LTRIM(?,'0')) AND id<>?").get(b, id)) throw bad(`Biometric ID ${b} is already used by another athlete`);
    db.prepare('UPDATE athletes SET biometric_id=? WHERE id=?').run(b, id);
  }
  app.post('/api/athletes', ADMIN, ({ body }) => tx(() => {
    const vals = athleteFields(body);
    const no = str(body.admission_no); dupAdmission(no);
    const r = db.prepare(`INSERT INTO athletes (${COLS}) VALUES (${COLS.split(',').map(() => '?').join(',')})`).run(...vals);
    const id = Number(r.lastInsertRowid), code = no || 'ATH-' + pad(id);
    db.prepare('UPDATE athletes SET code=? WHERE id=?').run(code, id);
    saveBiometric(id, body);
    return { id, code };
  }));
  app.put('/api/athletes/:id', ADMIN, ({ params, body }) => tx(() => {
    const vals = athleteFields(body);
    const cur = db.prepare('SELECT code FROM athletes WHERE id=?').get(params.id);
    if (!cur) throw notFound('Athlete not found');
    const no = str(body.admission_no) || cur.code; dupAdmission(no, Number(params.id));
    db.prepare(`UPDATE athletes SET ${COLS.split(',').map((c) => c + '=?').join(',')}, code=? WHERE id=?`).run(...vals, no, params.id);
    saveBiometric(Number(params.id), body);
  }));
  app.delete('/api/athletes/:id', ADMIN, ({ params }) => { db.prepare('DELETE FROM athletes WHERE id=?').run(params.id); });

  /* ---------- CSV export ---------- */
  app.get('/api/export/athletes', ({ query }) => {
    const w = athleteWhere(query);
    const rows = db.prepare(`${athSelect} ${w.sql} ORDER BY a.name`).all(...w.params);
    rows.forEach((r) => { r.age = ageOn(r.dob); });
    return { __csv: csv(rows, ['code', 'name', 'gender', 'dob', 'age', 'phone', 'email', 'address', 'weight_kg', 'height_cm', 'aadhaar', 'father_name', 'father_occupation', 'father_phone', 'father_aadhaar', 'mother_name', 'mother_occupation', 'emergency_phone', 'admission_date', 'sport', 'category', 'coach', 'status', 'joined_on', 'balance', 'overdue']), filename: `athletes-${today()}.csv` };
  });
}
