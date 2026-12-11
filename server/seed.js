// Fills the database with realistic demo data (about 650 athletes, 90 days of history).
// Usage: npm run seed        (add --force to wipe existing club data first)
import { db, tx, pad, today, addDays, addMonths, fmtDate } from './db.js';
import { hashPassword } from './auth.js';
import { ageOn } from './util.js';

const force = process.argv.includes('--force');
if (db.prepare('SELECT COUNT(*) n FROM athletes').get().n && !force) {
  console.log('Database already has athletes. Run with --force to wipe and reseed.'); process.exit(0);
}
let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const chance = (p) => rnd() < p;

const first = { Male: ['Aarav', 'Vihaan', 'Arjun', 'Reyansh', 'Ishaan', 'Kabir', 'Rohan', 'Aditya', 'Karan', 'Dev', 'Yash', 'Rahul', 'Sameer', 'Nikhil', 'Harsh', 'Manav', 'Veer', 'Tanmay'],
  Female: ['Ananya', 'Diya', 'Saanvi', 'Aadhya', 'Isha', 'Kavya', 'Meera', 'Riya', 'Priya', 'Neha', 'Pooja', 'Sneha', 'Tara', 'Anika', 'Myra', 'Simran', 'Naina', 'Kiara'] };
const last = ['Sharma', 'Verma', 'Singh', 'Gupta', 'Jangra', 'Yadav', 'Mehta', 'Kapoor', 'Malik', 'Chauhan', 'Rathore', 'Nair', 'Reddy', 'Iyer', 'Patel', 'Joshi', 'Bansal', 'Khanna', 'Dahiya', 'Hooda'];
const mothers = ['Sunita', 'Kavita', 'Anita', 'Rekha', 'Seema', 'Geeta', 'Poonam', 'Meena', 'Savita', 'Rani'];
const fathers = ['Rajesh', 'Suresh', 'Anil', 'Vijay', 'Manoj', 'Sanjay', 'Deepak', 'Ramesh', 'Ajay', 'Vikram'];
const phone = () => '9' + String(int(100000000, 999999999));

tx(() => {
  if (force) for (const t of ['attendance', 'payments', 'invoices', 'subscriptions', 'plans', 'athletes', 'coaches', 'categories', 'sports']) db.exec(`DELETE FROM ${t}`);
  const sportDefs = [
    ['Cricket', 1800, 1.0], ['Football', 1500, 1.0], ['Badminton', 2000, 0.8], ['Swimming', 2500, 0.9], ['Athletics', 1200, 0.7], ['Basketball', 1600, 0.6], ['Tennis', 3000, 0.5],
  ];
  const sports = sportDefs.map(([name, fee, w]) => ({ id: Number(db.prepare('INSERT INTO sports (name, description) VALUES (?,?)').run(name, `${name} training programme`).lastInsertRowid), name, fee, w, cats: [], coaches: [] }));

  const bands = [['Under 10', 6, 9], ['Under 14', 10, 13], ['Under 17', 14, 16], ['Senior', 17, 40]];
  for (const s of sports) for (const [n, lo, hi] of bands) for (const g of ['Male', 'Female']) {
    if (s.name === 'Cricket' && g === 'Female' && n === 'Under 10') continue;
    s.cats.push({ id: Number(db.prepare('INSERT INTO categories (sport_id,name,min_age,max_age,gender) VALUES (?,?,?,?,?)').run(s.id, `${n} ${g === 'Male' ? 'Boys' : 'Girls'}`, lo, hi, g).lastInsertRowid), lo, hi, g });
  }

  const coachNames = ['Ravi Kumar', 'Sunita Rao', 'Imran Khan', 'Deepa Nair', 'Harpreet Singh', 'Anita Desai', 'Mohan Das', 'Kiran Bedi', 'Suresh Pillai', 'Farah Ali', 'Tarun Joshi', 'Lata Mehra', 'Naveen Chopra', 'Rekha Menon', 'Gaurav Saini', 'Pallavi Shah', 'Jasbir Dhillon', 'Usha Iyer'];
  let ci = 0;
  for (const s of sports) {
    const n = s.w >= 0.9 ? 3 : 2;
    for (let k = 0; k < n; k++) {
      const name = coachNames[ci++ % coachNames.length];
      s.coaches.push({ id: Number(db.prepare('INSERT INTO coaches (name,phone,email,sport_id,qualification,joined_on,salary,max_athletes,status) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(name, phone(), name.toLowerCase().replace(/\W+/g, '.') + '@club.example', s.id, pick(['NIS Diploma', 'Level 2 Certified', 'B.P.Ed', 'M.P.Ed', 'National Level Player']), addMonths(today(), -int(6, 80)), int(25, 55) * 1000, int(32, 45), 'active').lastInsertRowid), load: 0 });
    }
  }

  for (const s of sports) for (const c of s.coaches) c.cap = 0;
  const planIds = {};
  for (const s of sports) {
    planIds[s.id] = [[`${s.name} Monthly`, s.fee, 1], [`${s.name} Quarterly`, Math.round(s.fee * 3 * 0.92), 3], [`${s.name} Annual`, Math.round(s.fee * 12 * 0.8), 12]]
      .map(([n, a, m]) => ({ id: Number(db.prepare('INSERT INTO plans (name,sport_id,amount,period_months) VALUES (?,?,?,?)').run(n, s.id, a, m).lastInsertRowid), amount: a, months: m, name: n }));
  }

  const totalW = sports.reduce((a, s) => a + s.w, 0);
  const t = today();
  const insAth = db.prepare(`INSERT INTO athletes (name,dob,gender,phone,email,address,blood_group,joined_on,admission_date,status,sport_id,category_id,coach_id,code,weight_kg,height_cm,aadhaar,father_name,father_occupation,father_phone,father_aadhaar,mother_name,mother_occupation,emergency_phone)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const athletes = [];
  const N = 650;
  for (let i = 0; i < N; i++) {
    let r = rnd() * totalW, s = sports[0];
    for (const x of sports) { if ((r -= x.w) <= 0) { s = x; break; } }
    const gender = chance(0.58) ? 'Male' : 'Female';
    const band = bands[Math.min(3, Math.floor(rnd() ** 1.4 * 4))];
    const age = int(band[1], band[2]);
    const dob = fmtDate(new Date(new Date().getFullYear() - age, int(0, 11), int(1, 28)));
    const cat = s.cats.find((c) => c.g === gender && age >= c.lo && age <= c.hi) || s.cats.find((c) => age >= c.lo && age <= c.hi);
    const joined = addDays(t, -int(5, 900));
    const status = chance(0.88) ? 'active' : chance(0.8) ? 'inactive' : 'suspended';
    const coach = status === 'active' && chance(0.93) ? s.coaches.reduce((m, c) => (c.load < m.load ? c : m)) : null;
    if (coach) coach.load++;
    const fn = pick(first[gender]), ln = pick(last);
    const fphone = phone();
    const r2 = insAth.run(`${fn} ${ln}`, dob, gender, age >= 16 ? phone() : null, `${fn}.${ln}${i}@mail.example`.toLowerCase(),
      `${int(1, 250)}, Sector ${int(1, 60)}, Hisar, Haryana`, pick(['A+', 'B+', 'O+', 'AB+', 'A-', 'O-']), joined, joined, status, s.id, cat?.id ?? null, coach?.id ?? null, 'ATH-' + pad(i + 1),
      Math.round((14 + age * 2.6 + rnd() * 8) * 10) / 10, Math.round(95 + age * 5.2 + rnd() * 8),
      chance(0.5) ? String(int(100000000000, 999999999999)) : null,
      `${pick(fathers)} ${ln}`, pick(['Farmer', 'Teacher', 'Shopkeeper', 'Engineer', 'Driver', 'Government service', 'Business']), fphone, chance(0.4) ? String(int(100000000000, 999999999999)) : null,
      `${pick(mothers)} ${ln}`, pick(['Homemaker', 'Teacher', 'Nurse', 'Tailor', 'Private job']), chance(0.7) ? fphone : phone());
    athletes.push({ id: Number(r2.lastInsertRowid), sport: s, joined, status, quality: rnd() ** 0.6 });   // quality drives attendance and payment habit
  }

  for (const s of sports) for (const c of s.coaches) db.prepare('UPDATE coaches SET max_athletes=? WHERE id=?').run(c.load + int(0, 7), c.id);

  const insSub = db.prepare('INSERT INTO subscriptions (athlete_id,plan_id,start_date,end_date,discount,status) VALUES (?,?,?,?,?,?)');
  const insInv = db.prepare('INSERT OR IGNORE INTO invoices (athlete_id,subscription_id,description,period_start,due_date,amount,paid_amount) VALUES (?,?,?,?,?,?,?)');
  const insPay = db.prepare('INSERT INTO payments (invoice_id,athlete_id,amount,paid_on,method,receipt_no) VALUES (?,?,?,?,?,?)');
  let payN = 0;
  for (const a of athletes) {
    const plans = planIds[a.sport.id];
    const plan = plans[chance(0.65) ? 0 : chance(0.65) ? 1 : 2];
    const discount = chance(0.12) ? Math.round(plan.amount * 0.1) : 0;
    const start = a.joined;
    const end = chance(0.2) ? addMonths(start, plan.months * int(4, 14)) : null;
    const subStatus = a.status === 'active' ? (chance(0.03) ? 'paused' : 'active') : 'cancelled';
    const sid = Number(insSub.run(a.id, plan.id, start, end, discount, subStatus).lastInsertRowid);
    for (let k = 0; k < 400; k++) {
      const ps = addMonths(start, k * plan.months);
      if (ps > t || (end && ps > end)) break;
      if (a.status !== 'active' && ps > addDays(t, -int(20, 120))) break;
      const amount = plan.amount - discount;
      const res = insInv.run(a.id, sid, `${plan.name} - ${plan.months === 1 ? ps.slice(0, 7) : ps}`, ps, ps, amount, 0);
      const invId = Number(res.lastInsertRowid);
      const age = (new Date(t) - new Date(ps)) / 864e5;
      const payProb = age > 75 ? 0.985 : age > 35 ? 0.9 : Math.min(0.97, 0.45 + a.quality * 0.5);
      if (chance(payProb)) {
        const partial = chance(0.06);
        const amt = partial ? Math.round(amount / 2) : amount;
        let paidOn = addDays(ps, int(0, a.quality > 0.6 ? 6 : 28));
        if (paidOn > t) paidOn = t;
        insPay.run(invId, a.id, amt, paidOn, pick(['upi', 'upi', 'upi', 'cash', 'cash', 'card', 'bank']), 'RC-' + pad(++payN, 6));
        db.prepare('UPDATE invoices SET paid_amount=? WHERE id=?').run(amt, invId);
      }
    }
  }
  // a few one-off charges
  for (const a of athletes.filter(() => chance(0.1))) {
    const due = addDays(t, -int(-10, 60));
    const id = Number(insInv.run(a.id, null, pick(['Kit & jersey', 'Registration fee', 'Tournament entry']), null, due, pick([500, 800, 1500]), 0).lastInsertRowid);
    if (chance(0.7)) { const amt = db.prepare('SELECT amount FROM invoices WHERE id=?').get(id).amount; insPay.run(id, a.id, amt, due > t ? t : due, 'cash', 'RC-' + pad(++payN, 6)); db.prepare('UPDATE invoices SET paid_amount=amount WHERE id=?').run(id); }
  }

  const insAtt = db.prepare('INSERT OR IGNORE INTO attendance (athlete_id,date,status) VALUES (?,?,?)');
  for (let d = 90; d >= 0; d--) {
    const day = addDays(t, -d);
    const dow = new Date(day).getDay();
    if (dow === 0) continue;   // Sundays closed
    for (const a of athletes) {
      if (a.status !== 'active' || a.joined > day) continue;
      if (!chance(dow === 6 ? 0.75 : 0.6)) continue;   // not every athlete trains every day
      const x = rnd();
      const st = x < 0.55 + a.quality * 0.4 ? 'present' : x < 0.6 + a.quality * 0.4 ? 'late' : x < 0.93 ? 'absent' : 'excused';
      insAtt.run(a.id, day, st);
    }
  }
  // demo staff accounts
  const mk = (u, n, role, coach_id) => db.prepare('INSERT OR IGNORE INTO users (username,name,role,coach_id,password_hash) VALUES (?,?,?,?,?)').run(u, n, role, coach_id, hashPassword('demo12345'));
  db.prepare("INSERT OR IGNORE INTO users (username,name,role,password_hash) VALUES ('admin','Administrator','admin',?)").run(hashPassword(process.env.ADMIN_PASSWORD || 'admin12345'));
  mk('accounts', 'Accounts Desk', 'accountant', null);
  const c1 = sports[0].coaches[0];
  mk('coach', 'Coach Login (demo)', 'coach', c1.id);
});

db.exec("UPDATE athletes SET biometric_id = CAST(id AS TEXT) WHERE biometric_id IS NULL");

const n = (t) => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
console.log(`Seeded: ${n('sports')} sports, ${n('categories')} categories, ${n('coaches')} coaches, ${n('athletes')} athletes, ${n('invoices')} invoices, ${n('payments')} payments, ${n('attendance')} attendance marks.`);
console.log('Demo logins: admin/admin12345, accounts/demo12345 (accountant), coach/demo12345 (coach)');
