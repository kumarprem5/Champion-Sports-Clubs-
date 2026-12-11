import { db, tx, today } from '../db.js';
import { bad, HttpError } from '../router.js';
import { parsePunchFile } from '../biometric.js';
import { num, date, required, csv, where } from '../util.js';

const MARKERS = ['admin', 'coach'];
const STATES = ['present', 'absent', 'late', 'excused'];

const ownCoach = (user) => {
  if (!user.coach_id) throw new HttpError(403, 'Your login is not linked to a coach. Ask the admin to link it.');
  return user.coach_id;
};

export function mount(app) {
  /** Lists for the attendance filters. Names only, so a coach login never sees salaries or contact details. */
  app.get('/api/attendance/filters', ({ user }) => {
    const mine = user.role === 'coach' ? ownCoach(user) : null;
    return {
      sports: db.prepare(`SELECT DISTINCT s.id, s.name FROM sports s ${mine ? 'JOIN athletes a ON a.sport_id=s.id AND a.coach_id=?' : ''} WHERE s.active=1 ORDER BY s.name`).all(...(mine ? [mine] : [])),
      categories: db.prepare(`SELECT DISTINCT c.id, c.sport_id, c.name FROM categories c ${mine ? 'JOIN athletes a ON a.category_id=c.id AND a.coach_id=?' : ''} ORDER BY c.sport_id, c.min_age`).all(...(mine ? [mine] : [])),
      coaches: db.prepare(`SELECT id, name FROM coaches WHERE status='active' ${mine ? 'AND id=?' : ''} ORDER BY name`).all(...(mine ? [mine] : [])),
    };
  });

  /** Birthdays today and in the next `days` days (default 0 = today only) for active athletes. A coach sees only their own athletes. */
  app.get('/api/birthdays', ({ query, user }) => {
    const days = Math.min(Math.max(num(query.days, 0), 0), 30);
    const w = where([["a.status = 'active' AND a.dob IS NOT NULL", 'x'], ['a.coach_id = ?', user.role === 'coach' ? ownCoach(user) : null]]);
    const rows = db.prepare(`SELECT a.id, a.name, a.dob, a.gender, a.phone, a.father_name, COALESCE(a.father_phone, a.emergency_phone) AS parent_phone, s.name AS sport, co.name AS coach
      FROM athletes a LEFT JOIN sports s ON s.id=a.sport_id LEFT JOIN coaches co ON co.id=a.coach_id ${w.sql}`).all(...w.params);
    const t = today(), ty = Number(t.slice(0, 4));
    const out = [];
    for (const r of rows) {
      const [by, bm, bd] = r.dob.split('-').map(Number);
      for (const y of [ty, ty + 1]) {                       // next occurrence: this year, or early next year
        let m = bm, d = bd;
        if (m === 2 && d === 29 && new Date(y, 1, 29).getMonth() !== 1) d = 28;   // leap-day birthdays: 28 Feb in other years
        const on = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        if (on < t) continue;
        const until = Math.round((new Date(on) - new Date(t)) / 864e5);
        if (until <= days) out.push({ ...r, date: on, days_until: until, turning: y - by });
        break;
      }
    }
    return out.sort((a, b) => a.days_until - b.days_until || a.name.localeCompare(b.name));
  });

  /** Everyone expected on a date (active athletes matching filters) with their mark, if any. */
  app.get('/api/attendance/roster', ({ query, user }) => {
    const d = date(query.date, 'date') || today();
    // A coach login only ever sees its own athletes.
    const coachId = user.role === 'coach' ? ownCoach(user) : query.coach_id;
    const w = where([["a.status = 'active'", 'x'], ['a.sport_id = ?', query.sport_id], ['a.category_id = ?', query.category_id], ['a.coach_id = ?', coachId], ['a.joined_on <= ?', d]]);
    const rows = db.prepare(`SELECT a.id, a.code, a.name, a.gender, a.father_name, COALESCE(a.father_phone, a.emergency_phone) AS parent_phone, cat.name AS category, s.name AS sport, co.name AS coach, at.status
      FROM athletes a LEFT JOIN categories cat ON cat.id=a.category_id LEFT JOIN sports s ON s.id=a.sport_id LEFT JOIN coaches co ON co.id=a.coach_id
      LEFT JOIN attendance at ON at.athlete_id=a.id AND at.date = ? ${w.sql} ORDER BY a.name`).all(d, ...w.params);
    return { date: d, rows, marked: rows.filter((r) => r.status).length };
  });

  /** Save marks for a day. Body: { date, records: [{athlete_id, status}], default_status? } */
  app.post('/api/attendance/bulk', MARKERS, ({ body, user }) => {
    const d = date(body.date, 'date', true);
    if (d > today()) throw bad('Cannot mark attendance for a future date');
    if (!Array.isArray(body.records) || !body.records.length) throw bad('No records to save');
    if (user.role === 'coach') {            // a coach may only mark their own athletes
      const mine = ownCoach(user);
      const ids = [...new Set(body.records.map((r) => num(r.athlete_id)))];
      const ok = db.prepare(`SELECT COUNT(*) AS n FROM athletes WHERE coach_id=? AND id IN (${ids.map(() => '?').join(',')})`).get(mine, ...ids).n;
      if (ok !== ids.length) throw new HttpError(403, 'You can only mark attendance for your own athletes');
    }
    const up = db.prepare(`INSERT INTO attendance (athlete_id,date,status,marked_by) VALUES (?,?,?,?)
      ON CONFLICT(athlete_id,date) DO UPDATE SET status=excluded.status, marked_by=excluded.marked_by`);
    const del = db.prepare('DELETE FROM attendance WHERE athlete_id=? AND date=?');
    tx(() => {
      for (const r of body.records) {
        if (r.status === null || r.status === '') { del.run(num(r.athlete_id), d); continue; }
        if (!STATES.includes(r.status)) throw bad(`Invalid status "${r.status}"`);
        up.run(num(r.athlete_id), d, r.status, user.id);
      }
    });
    return { saved: body.records.length };
  });


  /**
   * Import a punch file from a biometric device. The first punch of each athlete on each day marks Present,
   * or Late if it is after `late_after` (HH:MM). Existing marks are kept unless overwrite=1.
   * Send the file as the raw request body. Without commit=1 nothing is saved and you get a preview.
   */
  app.post('/api/attendance/import', ['admin'], ({ body, query, user }) => {
    if (!Buffer.isBuffer(body) || !body.length) throw bad('Choose a punch file to upload');
    const lateAfter = query.late_after ? (/^\d{1,2}:\d{2}$/.test(query.late_after) ? query.late_after.padStart(5, '0') : (() => { throw bad('Late-after time must look like 09:30'); })()) : null;
    const overwrite = query.overwrite === '1', commit = query.commit === '1';
    const { punches, badLines, layout } = parsePunchFile(body);

    const key = (v) => String(v).trim().replace(/^0+(?=\d)/, '').toLowerCase();
    const byBio = new Map();
    for (const a of db.prepare("SELECT id, name, biometric_id, status, joined_on FROM athletes WHERE biometric_id IS NOT NULL").all()) byBio.set(key(a.biometric_id), a);

    const t = today();
    const first = new Map();            // athleteId|date -> earliest time
    const unknown = new Map(); let future = 0, inactive = 0, beforeJoin = 0;
    for (const pn of punches) {
      const a = byBio.get(key(pn.id));
      if (!a) { unknown.set(pn.id, (unknown.get(pn.id) || 0) + 1); continue; }
      if (pn.date > t) { future++; continue; }
      if (a.status !== 'active') { inactive++; continue; }
      if (pn.date < a.joined_on) { beforeJoin++; continue; }
      const k = `${a.id}|${pn.date}`;
      if (!first.has(k) || pn.time < first.get(k)) first.set(k, pn.time);
    }
    const existing = new Map();
    const ids = [...new Set([...first.keys()].map((k) => k.split('|')[0]))];
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      for (const r of db.prepare(`SELECT athlete_id, date, status FROM attendance WHERE athlete_id IN (${chunk.map(() => '?').join(',')})`).all(...chunk)) existing.set(`${r.athlete_id}|${r.date}`, r.status);
    }
    const todo = []; let present = 0, late = 0, kept = 0, changed = 0;
    for (const [k, time] of first) {
      const status = lateAfter && time > lateAfter ? 'late' : 'present';
      const had = existing.get(k);
      if (had && !overwrite) { kept++; continue; }
      if (had) changed++;
      status === 'late' ? late++ : present++;
      const [aid, date] = k.split('|'); todo.push([Number(aid), date, status]);
    }
    if (commit) {
      const up = db.prepare(`INSERT INTO attendance (athlete_id,date,status,marked_by) VALUES (?,?,?,?)
        ON CONFLICT(athlete_id,date) DO UPDATE SET status=excluded.status, marked_by=excluded.marked_by`);
      tx(() => { for (const [aid, date, status] of todo) up.run(aid, date, status, user.id); });
    }
    const dates = [...first.keys()].map((k) => k.split('|')[1]).sort();
    return {
      committed: commit, layout, lines_read: punches.length + badLines.length,
      punches_matched: punches.length - [...unknown.values()].reduce((a, b) => a + b, 0),
      people: new Set([...first.keys()].map((k) => k.split('|')[0])).size, first_date: dates[0] || null, last_date: dates.at(-1) || null,
      new_present: present, new_late: late, kept_existing: kept, overwritten: changed,
      skipped: { future, inactive_athletes: inactive, before_joining: beforeJoin },
      unknown_ids: [...unknown].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([id, punches]) => ({ id, punches })), unknown_total: unknown.size,
      bad_lines: { count: badLines.length, samples: badLines.slice(0, 5) },
    };
  });

  /** Per-athlete attendance rate over a period. */
  app.get('/api/attendance/summary', ({ query }) => {
    const to = date(query.to, 'to') || today();
    const from = date(query.from, 'from') || db.prepare("SELECT date(?, '-29 day') AS d").get(to).d;
    const w = where([["a.status='active'", 'x'], ['a.sport_id = ?', query.sport_id], ['a.category_id = ?', query.category_id], ['a.coach_id = ?', query.coach_id]]);
    const rows = db.prepare(`SELECT a.id, a.code, a.name, s.name AS sport, cat.name AS category, co.name AS coach,
        COUNT(at.id) AS days,
        SUM(at.status='present') AS present, SUM(at.status='late') AS late, SUM(at.status='absent') AS absent, SUM(at.status='excused') AS excused,
        ROUND(100.0 * SUM(at.status IN ('present','late')) / NULLIF(COUNT(at.id),0), 1) AS rate
      FROM athletes a LEFT JOIN attendance at ON at.athlete_id=a.id AND at.date BETWEEN ? AND ?
      LEFT JOIN sports s ON s.id=a.sport_id LEFT JOIN categories cat ON cat.id=a.category_id LEFT JOIN coaches co ON co.id=a.coach_id
      ${w.sql} GROUP BY a.id ORDER BY rate IS NULL, rate, a.name`).all(from, to, ...w.params);
    return { from, to, rows };
  });

  app.get('/api/export/attendance', ({ query }) => {
    const to = date(query.to, 'to') || today();
    const from = date(query.from, 'from') || db.prepare("SELECT date(?, '-29 day') AS d").get(to).d;
    const rows = db.prepare(`SELECT at.date, a.code, a.name, s.name AS sport, cat.name AS category, co.name AS coach, at.status
      FROM attendance at JOIN athletes a ON a.id=at.athlete_id LEFT JOIN sports s ON s.id=a.sport_id
      LEFT JOIN categories cat ON cat.id=a.category_id LEFT JOIN coaches co ON co.id=a.coach_id
      WHERE at.date BETWEEN ? AND ? ORDER BY at.date DESC, a.name`).all(from, to);
    return { __csv: csv(rows, ['date', 'code', 'name', 'sport', 'category', 'coach', 'status']), filename: `attendance-${from}_to_${to}.csv` };
  });
}
