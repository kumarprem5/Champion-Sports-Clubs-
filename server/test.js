// End-to-end API tests on a throwaway database. Run: npm test
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const dir = mkdtempSync(join(tmpdir(), 'club-test-'));
process.env.DATA_DIR = dir;
process.env.ADMIN_PASSWORD = 'test-password-1';
const { app } = await import('./index.js');
const srv = app.listen(0);
await new Promise((r) => srv.once('listening', r));
const base = `http://127.0.0.1:${srv.address().port}`;
let token = '', passed = 0;

async function call(method, path, body, tok = token) {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: r.status, data };
}
const ok = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ', name); } catch (e) { console.error('  FAIL', name, '\n      ', e.message); process.exitCode = 1; } };

await ok('rejects anonymous access', async () => assert.equal((await call('GET', '/api/athletes', null, '')).status, 401));
await ok('rejects wrong password', async () => assert.equal((await call('POST', '/api/login', { username: 'admin', password: 'nope' }, '')).status, 401));
await ok('logs in', async () => { const r = await call('POST', '/api/login', { username: 'admin', password: 'test-password-1' }, ''); assert.equal(r.status, 200); token = r.data.token; });

const FAM = { dob: '2013-03-03', address: '1 Main Street, Hisar', father_name: 'Father One', father_phone: '9876543210', emergency_phone: '9876543211' };
let sport, cat, coach, plan, ath, ath2;
await ok('creates sport, category, coach, plan', async () => {
  sport = (await call('POST', '/api/sports', { name: 'Hockey' })).data.id;
  cat = (await call('POST', '/api/categories', { sport_id: sport, name: 'Under 14 Boys', min_age: 10, max_age: 13, gender: 'Male' })).data.id;
  coach = (await call('POST', '/api/coaches', { name: 'Test Coach', sport_id: sport, max_athletes: 2 })).data.id;
  plan = (await call('POST', '/api/plans', { name: 'Hockey Monthly', sport_id: sport, amount: 1000, period_months: 1 })).data.id;
  assert.ok(sport && cat && coach && plan);
});
await ok('rejects duplicate sport name', async () => assert.equal((await call('POST', '/api/sports', { name: 'Hockey' })).status, 409));
await ok('rejects min age above max age', async () => assert.equal((await call('POST', '/api/categories', { sport_id: sport, name: 'X', min_age: 20, max_age: 10 })).status, 400));
await ok('suggests category from age and gender', async () => {
  const dob = `${new Date().getFullYear() - 12}-01-01`;
  const r = await call('GET', `/api/categories/suggest?sport_id=${sport}&dob=${dob}&gender=Male`);
  assert.equal(r.data.category.id, cat);
  const girl = await call('GET', `/api/categories/suggest?sport_id=${sport}&dob=${dob}&gender=Female`);
  assert.equal(girl.data.category, null);
});
const joined = new Date(Date.now() - 70 * 864e5).toISOString().slice(0, 10);
await ok('creates athletes with generated codes', async () => {
  const dob = `${new Date().getFullYear() - 12}-03-03`;
  const a = await call('POST', '/api/athletes', { ...FAM, name: 'Test One', dob, gender: 'Male', sport_id: sport, category_id: cat, joined_on: joined });
  assert.equal(a.status, 200); assert.match(a.data.code, /^ATH-\d+$/); ath = a.data.id;
  ath2 = (await call('POST', '/api/athletes', { ...FAM, name: 'Test Two', dob, gender: 'Male', sport_id: sport, category_id: cat, joined_on: joined })).data.id;
});
await ok('rejects category from another sport', async () => {
  const other = (await call('POST', '/api/sports', { name: 'Golf' })).data.id;
  assert.equal((await call('POST', '/api/athletes', { ...FAM, name: 'Bad', sport_id: other, category_id: cat, joined_on: joined })).status, 400);
});
await ok('validates admission-form fields', async () => {
  const mk = (extra) => call('POST', '/api/athletes', { ...FAM, name: 'V', joined_on: joined, ...extra });
  assert.equal((await mk({ father_phone: '12345' })).status, 400);
  assert.equal((await mk({ emergency_phone: '' })).status, 400);
  assert.equal((await mk({ father_name: '' })).status, 400);
  assert.equal((await mk({ aadhaar: '1234' })).status, 400);
  assert.equal((await mk({ father_aadhaar: 'abcd' })).status, 400);
  assert.equal((await mk({ weight_kg: 900 })).status, 400);
  assert.equal((await mk({ dob: '' })).status, 400);
  const good = await mk({ name: 'Full Form', aadhaar: '1234 5678 9012', weight_kg: 41.5, height_cm: 150, phone: '+91 98765 43212', mother_name: 'Mother One', mother_occupation: 'Teacher', father_occupation: 'Farmer', admission_no: 'ADM-77', admission_date: joined });
  assert.equal(good.status, 200); assert.equal(good.data.code, 'ADM-77');
  const a = (await call('GET', `/api/athletes/${good.data.id}`)).data;
  assert.equal(a.aadhaar, '123456789012'); assert.equal(a.phone, '9876543212'); assert.equal(a.weight_kg, 41.5); assert.equal(a.height_cm, 150);
  assert.equal(a.mother_name, 'Mother One'); assert.equal(a.father_occupation, 'Farmer'); assert.ok(a.age >= 12);
  assert.equal((await mk({ name: 'Dup', admission_no: 'ADM-77' })).status, 400);        // duplicate admission no.
  assert.equal((await call('PUT', `/api/athletes/${good.data.id}`, { ...a, admission_no: 'ADM-78' })).status, 200);
  assert.equal((await call('GET', `/api/athletes/${good.data.id}`)).data.code, 'ADM-78');
  await call('DELETE', `/api/athletes/${good.data.id}`);
});
await ok('rejects athlete without name', async () => assert.equal((await call('POST', '/api/athletes', { joined_on: joined })).status, 400));
await ok('searches athletes', async () => {
  const r = await call('GET', '/api/athletes?search=Test%20One'); assert.equal(r.data.total, 1); assert.equal(r.data.rows[0].category, 'Under 14 Boys');
});
await ok('assigns athletes to coach and auto-assign respects capacity', async () => {
  assert.equal((await call('POST', '/api/coaches/assign', { coach_id: coach, athlete_ids: [ath] })).data.updated, 1);
  const third = (await call('POST', '/api/athletes', { ...FAM, name: 'Test Three', sport_id: sport, joined_on: joined })).data.id;
  const fourth = (await call('POST', '/api/athletes', { ...FAM, name: 'Test Four', sport_id: sport, joined_on: joined })).data.id;
  const r = await call('POST', '/api/coaches/auto-assign', { sport_id: sport });
  assert.equal(r.data.assigned, 1);          // coach has cap 2 and already has 1
  assert.equal(r.data.unassigned, 2);
  assert.ok(third && fourth);
  assert.equal((await call('GET', `/api/coaches/${coach}`)).data.athletes, 2);
});

await ok('subscription -> invoices are generated once per period (idempotent)', async () => {
  assert.equal((await call('POST', '/api/subscriptions', { athlete_id: ath, plan_id: plan, start_date: joined, discount: 100 })).status, 200);
  const g1 = await call('POST', '/api/invoices/generate', {});
  assert.ok(g1.data.created >= 3, 'expected at least 3 monthly invoices, got ' + g1.data.created);
  assert.equal((await call('POST', '/api/invoices/generate', {})).data.created, 0);
  const inv = await call('GET', `/api/invoices?athlete_id=${ath}`);
  assert.equal(inv.data.rows[0].amount, 900);
});
let invId;
await ok('payment updates balance; overpayment is refused', async () => {
  const inv = (await call('GET', `/api/invoices?athlete_id=${ath}&status=overdue`)).data;
  invId = inv.rows[0].id;
  assert.equal((await call('POST', '/api/payments', { invoice_id: invId, amount: 5000 })).status, 400);
  const p = await call('POST', '/api/payments', { invoice_id: invId, amount: 400, method: 'upi' });
  assert.equal(p.status, 200); assert.match(p.data.receipt_no, /^RC-/);
  const after = (await call('GET', `/api/invoices?athlete_id=${ath}`)).data.rows.find((r) => r.id === invId);
  assert.equal(after.paid_amount, 400); assert.equal(after.status, 'overdue');
  await call('POST', '/api/payments', { invoice_id: invId, amount: 500 });
  assert.equal((await call('GET', `/api/invoices?athlete_id=${ath}`)).data.rows.find((r) => r.id === invId).status, 'paid');
});
await ok('deleting a payment restores the balance', async () => {
  const pays = (await call('GET', `/api/payments?athlete_id=${ath}`)).data;
  assert.equal(pays.total, 2);
  await call('DELETE', `/api/payments/${pays.rows[0].id}`);
  assert.equal((await call('GET', `/api/invoices?athlete_id=${ath}`)).data.rows.find((r) => r.id === invId).status, 'overdue');
});
await ok('fee submission spreads one amount over invoices, oldest first, with one receipt', async () => {
  const unpaid = (await call('GET', `/api/invoices?athlete_id=${ath}&unpaid=1&limit=100`)).data.rows;
  assert.ok(unpaid.length >= 3);
  const oldest = [...unpaid].sort((a, b) => a.due_date.localeCompare(b.due_date))[0];
  const totalDue = unpaid.reduce((t, i) => t + i.balance, 0);
  assert.equal((await call('POST', '/api/fees/submit', { athlete_id: ath, amount: totalDue + 1 })).status, 400);
  assert.equal((await call('POST', '/api/fees/submit', { athlete_id: ath, amount: 0 })).status, 400);
  const amount = oldest.balance + 300;          // clears the oldest, part-pays the next
  const r = await call('POST', '/api/fees/submit', { athlete_id: ath, amount, method: 'cash', note: 'test' });
  assert.equal(r.status, 200); assert.match(r.data.receipt_no, /^RC-/); assert.equal(r.data.balance_after, totalDue - amount);
  const after = (await call('GET', `/api/invoices?athlete_id=${ath}&limit=100`)).data.rows;
  assert.equal(after.find((i) => i.id === oldest.id).status, 'paid');
  const rc = (await call('GET', `/api/receipts/${r.data.receipt_no}`)).data;
  assert.equal(rc.lines.length, 2); assert.equal(rc.total, amount); assert.equal(rc.athlete.name, 'Test One');
  assert.equal((await call('GET', '/api/receipts/RC-999999')).status, 404);
  const some = after.filter((i) => i.balance > 0).slice(-1)[0];                       // pay only a chosen invoice
  const r2 = await call('POST', '/api/fees/submit', { athlete_id: ath, amount: some.balance, invoice_ids: [some.id] });
  assert.equal(r2.status, 200);
  assert.equal((await call('POST', '/api/fees/submit', { athlete_id: ath, amount: 1, invoice_ids: [some.id] })).status, 400);   // already paid
  assert.equal((await call('GET', `/api/invoices?athlete_id=${ath}&unpaid=1`)).data.rows.every((i) => i.balance > 0), true);
});
await ok('generate invoices for a single athlete only', async () => {
  const r = await call('POST', '/api/invoices/generate', { athlete_id: ath2 });
  assert.equal(r.data.created, 0);
});
await ok('refuses payment dated in the future', async () => assert.equal((await call('POST', '/api/payments', { invoice_id: invId, amount: 10, paid_on: '2999-01-01' })).status, 400));

const day = new Date().toISOString().slice(0, 10);
await ok('marks attendance, updates on re-save, blocks future dates', async () => {
  assert.equal((await call('POST', '/api/attendance/bulk', { date: day, records: [{ athlete_id: ath, status: 'present' }, { athlete_id: ath2, status: 'absent' }] })).data.saved, 2);
  await call('POST', '/api/attendance/bulk', { date: day, records: [{ athlete_id: ath2, status: 'late' }] });
  const roster = (await call('GET', `/api/attendance/roster?date=${day}&sport_id=${sport}`)).data;
  assert.equal(roster.rows.find((r) => r.id === ath2).status, 'late');
  assert.equal((await call('POST', '/api/attendance/bulk', { date: '2999-01-01', records: [{ athlete_id: ath, status: 'present' }] })).status, 400);
  assert.equal((await call('POST', '/api/attendance/bulk', { date: day, records: [{ athlete_id: ath, status: 'maybe' }] })).status, 400);
});
await ok('analytics endpoints respond with data', async () => {
  const o = (await call('GET', '/api/analytics/overview')).data;
  assert.ok(o.athletes.total >= 4); assert.ok(o.dues.outstanding > 0);
  for (const by of ['sport', 'category', 'coach', 'gender', 'age', 'status', 'plan']) {
    const r = await call('GET', `/api/analytics/distribution?by=${by}`); assert.equal(r.status, 200, by); assert.ok(Array.isArray(r.data), by);
  }
  assert.equal((await call('GET', '/api/analytics/distribution?by=bogus')).status, 400);
  for (const p of ['trends', 'revenue', 'dues', 'attendance', 'coaches', 'sport-matrix']) assert.equal((await call('GET', '/api/analytics/' + p)).status, 200, p);
  assert.equal((await call('GET', '/api/analytics/trends?months=6')).data.length, 6);
});
await ok('exports CSV', async () => {
  const r = await fetch(`${base}/api/export/athletes`, { headers: { Authorization: `Bearer ${token}` } });
  assert.match(r.headers.get('content-type'), /text\/csv/); assert.match(await r.text(), /^code,name/);
});
await ok('coach login can ONLY mark attendance, and only for its own athletes', async () => {
  assert.equal((await call('POST', '/api/users', { username: 'x', name: 'X', role: 'coach', password: 'password123' })).status, 400, 'coach login must be linked to a coach');
  assert.equal((await call('POST', '/api/users', { username: 'c1', name: 'C One', role: 'coach', coach_id: coach, password: 'password123' })).status, 200);
  const ct = (await call('POST', '/api/login', { username: 'c1', password: 'password123' }, '')).data.token;
  // everything except attendance is closed
  for (const [m, path] of [['GET', '/api/athletes'], ['GET', '/api/coaches'], ['GET', '/api/sports'], ['GET', '/api/invoices'], ['GET', '/api/payments'], ['GET', '/api/analytics/overview'],
    ['GET', '/api/export/athletes'], ['GET', '/api/export/attendance'], ['GET', '/api/users'], ['GET', '/api/admin/backup'], ['GET', '/api/attendance/summary']]) assert.equal((await call(m, path, null, ct)).status, 403, `${m} ${path}`);
  assert.equal((await call('POST', '/api/athletes', { ...FAM, name: 'X', joined_on: joined }, ct)).status, 403);
  assert.equal((await call('POST', '/api/payments', { invoice_id: invId, amount: 1 }, ct)).status, 403);
  assert.equal((await call('POST', '/api/coaches/assign', { coach_id: coach, athlete_ids: [ath2] }, ct)).status, 403);
  // attendance works, scoped to the coach
  const roster = (await call('GET', `/api/attendance/roster?date=${day}`, null, ct)).data;
  assert.ok(roster.rows.length >= 1 && roster.rows.every((r) => r.coach === 'Test Coach'), 'coach should only see own athletes');
  const mine = roster.rows[0].id;
  assert.equal((await call('POST', '/api/attendance/bulk', { date: day, records: [{ athlete_id: mine, status: 'absent' }] }, ct)).status, 200);
  const other = (await call('POST', '/api/athletes', { ...FAM, name: 'Not Mine', joined_on: joined, sport_id: sport })).data.id;   // no coach
  assert.equal((await call('POST', '/api/attendance/bulk', { date: day, records: [{ athlete_id: other, status: 'present' }] }, ct)).status, 403);
  assert.equal((await call('POST', '/api/attendance/import?commit=0', null, ct)).status, 403);
  // filters list names only
  const f = (await call('GET', '/api/attendance/filters', null, ct)).data;
  assert.deepEqual(f.coaches.map((c) => c.name), ['Test Coach']); assert.ok(!('salary' in f.coaches[0]));
  // roster gives what the WhatsApp message needs
  const ro = (await call('GET', `/api/attendance/roster?date=${day}`, null, ct)).data.rows.find((r) => r.id === mine);
  assert.equal(ro.status, 'absent'); assert.ok(ro.father_name && ro.parent_phone);
  // password change still allowed
  assert.equal((await call('POST', '/api/change-password', { old_password: 'password123', new_password: 'password456' }, ct)).status, 200);
  await call('POST', '/api/change-password', { old_password: 'password456', new_password: 'password123' }, ct);
  await call('DELETE', `/api/athletes/${other}`);
  // unlinked coach login is refused
  const { db } = await import('./db.js');
  db.prepare("INSERT INTO users (username,name,role,password_hash) SELECT 'c2','C Two','coach',password_hash FROM users WHERE username='c1'").run();
  const t2 = (await call('POST', '/api/login', { username: 'c2', password: 'password123' }, '')).data.token;
  assert.equal((await call('GET', `/api/attendance/roster?date=${day}`, null, t2)).status, 403);
  db.prepare("DELETE FROM users WHERE username='c2'").run();
});
await ok('birthdays: today and upcoming, leap-day safe, coach sees only own', async () => {
  const dmy = (d) => `${d.getFullYear() - 11}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const now = new Date(), in3 = new Date(Date.now() + 3 * 864e5);
  const a1 = (await call('POST', '/api/athletes', { ...FAM, name: 'Bday Today', dob: dmy(now), joined_on: joined, sport_id: sport, coach_id: coach })).data.id;
  const a2 = (await call('POST', '/api/athletes', { ...FAM, name: 'Bday Soon', dob: dmy(in3), joined_on: joined, sport_id: sport })).data.id;
  const t0 = (await call('GET', '/api/birthdays')).data; assert.equal(t0.find((b) => b.id === a1).days_until, 0);
  assert.equal(t0.find((b) => b.id === a1).turning, 11); assert.equal(t0.some((b) => b.id === a2), false);
  const wk = (await call('GET', '/api/birthdays?days=7')).data; assert.equal(wk.find((b) => b.id === a2).days_until, 3);
  assert.ok(wk.find((b) => b.id === a1).father_name);
  const ct = (await call('POST', '/api/login', { username: 'c1', password: 'password123' }, '')).data.token;
  const mineB = (await call('GET', '/api/birthdays?days=7', null, ct)).data;
  assert.ok(mineB.some((b) => b.id === a1) && !mineB.some((b) => b.id === a2), 'coach sees only own athletes');
  await call('DELETE', `/api/athletes/${a1}`); await call('DELETE', `/api/athletes/${a2}`);
});
await ok('tampered token is rejected', async () => assert.equal((await call('GET', '/api/me', null, token.slice(0, -2) + 'xx')).status, 401));
await ok('deleting an athlete cascades to invoices and attendance', async () => {
  await call('DELETE', `/api/athletes/${ath}`);
  assert.equal((await call('GET', `/api/invoices?athlete_id=${ath}`)).data.total, 0);
});
await ok('biometric import: formats, late rule, unknown ids, keeps manual marks, preview vs commit', async () => {
  const { parsePunchFile } = await import('./biometric.js');
  const y = new Date(Date.now() - 864e5), pad2 = (n) => String(n).padStart(2, '0');
  const iso = `${y.getFullYear()}-${pad2(y.getMonth() + 1)}-${pad2(y.getDate())}`, dmy = `${pad2(y.getDate())}/${pad2(y.getMonth() + 1)}/${y.getFullYear()}`;
  // parser: three common layouts
  assert.equal(parsePunchFile(`7\t${iso} 09:05:11\t0\t1\n7\t${iso} 17:30:00\t1\t1\n`).punches.length, 2);
  assert.equal(parsePunchFile(`User ID,Date,Time\n007,${dmy},09:41\n`).punches[0].time, '09:41');
  assert.deepEqual(parsePunchFile(`Emp Code;Punch Time\n7;${dmy} 9:15 PM\n`).punches[0], { id: '7', date: iso, time: '21:15' });
  assert.throws(() => parsePunchFile(Buffer.from([80, 75, 0, 0, 1])));
  assert.throws(() => parsePunchFile('hello world\nfoo bar'));

  const a = (await call('GET', `/api/athletes/${ath2}`)).data;
  assert.equal((await call('PUT', `/api/athletes/${ath2}`, { ...a, biometric_id: '7' })).status, 200);
  assert.equal((await call('PUT', `/api/athletes/${ath2}`, { ...a, biometric_id: 'bad id!' })).status, 400);
  const other = (await call('POST', '/api/athletes', { ...FAM, name: 'Bio Other', joined_on: joined, biometric_id: '9' })).data.id;
  assert.equal((await call('PUT', `/api/athletes/${other}`, { ...FAM, name: 'Bio Other', joined_on: joined, biometric_id: '007' })).status, 400, '007 and 7 are the same device ID, so it must be refused');
  const up = (qs, body) => fetch(`${base}/api/attendance/import?${qs}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Authorization: `Bearer ${token}` }, body }).then(async (r) => ({ status: r.status, data: await r.json() }));
  const file = `7\t${iso} 09:50:00\n7\t${iso} 09:10:00\n99\t${iso} 09:00:00\ngarbage line here\n`;
  const prev = await up('commit=0&late_after=09:30', file);
  assert.equal(prev.status, 200); assert.equal(prev.data.committed, false); assert.equal(prev.data.new_present, 1); assert.equal(prev.data.new_late, 0);
  assert.equal(prev.data.unknown_total, 1); assert.equal(prev.data.bad_lines.count, 1);
  assert.equal((await call('GET', `/api/attendance/roster?date=${iso}&sport_id=${sport}`)).data.rows.find((r) => r.id === ath2).status, null, 'preview must not save');
  const late = await up('commit=1&late_after=09:05', file); assert.equal(late.data.new_late, 1);     // earliest punch 09:10 > 09:05
  const roster = async () => (await call('GET', `/api/attendance/roster?date=${iso}&sport_id=${sport}`)).data.rows.find((r) => r.id === ath2).status;
  assert.equal(await roster(), 'late');
  const again = await up('commit=1', file); assert.equal(again.data.kept_existing, 1); assert.equal(await roster(), 'late');   // kept
  const over = await up('commit=1&overwrite=1', file); assert.equal(over.data.overwritten, 1); assert.equal(await roster(), 'present');
  assert.equal((await up('commit=1', Buffer.alloc(0))).status, 400);
  const ct = (await call('POST', '/api/login', { username: 'c1', password: 'password123' }, '')).data.token;
  assert.equal((await fetch(`${base}/api/attendance/import`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Authorization: `Bearer ${ct}` }, body: file })).status, 403);
});
await ok('backup downloads, restore brings data back, bad files are refused', async () => {
  const dl = await fetch(`${base}/api/admin/backup`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(dl.status, 200); const file = Buffer.from(await dl.arrayBuffer());
  assert.equal(file.subarray(0, 15).toString(), 'SQLite format 3');
  const before = (await call('GET', '/api/athletes')).data.total; assert.ok(before > 0);
  await call('POST', '/api/admin/clear-data', { confirm: 'DELETE ALL DATA' });
  assert.equal((await call('GET', '/api/athletes')).data.total, 0);
  const up = (body) => fetch(`${base}/api/admin/restore`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', Authorization: `Bearer ${token}` }, body });
  assert.equal((await up(Buffer.from('not a database'))).status, 400);
  const ok2 = await up(file); assert.equal(ok2.status, 200);
  assert.equal((await call('GET', '/api/athletes')).data.total, before);
  assert.ok((await call('GET', '/api/sports')).data.length >= 2);
  assert.equal((await call('GET', '/api/admin/backups')).data.some((b) => b.name.startsWith('before-restore')), true);
  assert.equal((await call('GET', '/api/users')).data.length >= 1, true);
});
await ok('clear-data needs the exact phrase, then empties club data but keeps admin', async () => {
  assert.equal((await call('POST', '/api/admin/clear-data', { confirm: 'yes' })).status, 400);
  const lg = await call('POST', '/api/login', { username: 'c1', password: 'password123' }, '');
  assert.equal((await call('POST', '/api/admin/clear-data', { confirm: 'DELETE ALL DATA' }, lg.data.token)).status, 403);
  const r = await call('POST', '/api/admin/clear-data', { confirm: 'DELETE ALL DATA' }); assert.equal(r.status, 200);
  assert.equal((await call('GET', '/api/athletes')).data.total, 0);
  assert.equal((await call('GET', '/api/users')).data.filter((u) => u.role !== 'admin').length, 0);
  assert.equal((await call('POST', '/api/sports', { name: 'Fresh' })).status, 200);
});
await ok('serves the web app', async () => { const r = await fetch(base + '/'); assert.equal(r.status === 200 || r.status === 404, true); });

srv.close(); rmSync(dir, { recursive: true, force: true });
console.log(`\n${passed} checks passed${process.exitCode ? ', some FAILED' : ''}`);
