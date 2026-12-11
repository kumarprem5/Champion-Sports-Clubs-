import { db, today, addDays } from '../db.js';
import { num, date, where } from '../util.js';
import { bad as badReq } from '../router.js';

const L = "date('now','localtime')";

export function mount(app) {
  /** Headline numbers for the dashboard. */
  app.get('/api/analytics/overview', () => {
    const one = (sql, ...p) => db.prepare(sql).get(...p);
    const t = today();
    const monthStart = t.slice(0, 7) + '-01';
    const prevStart = db.prepare(`SELECT date(?, '-1 month') AS d`).get(monthStart).d;
    const athletes = one(`SELECT COUNT(*) AS total, SUM(status='active') AS active, SUM(status='inactive') AS inactive, SUM(status='suspended') AS suspended,
        SUM(status='active' AND joined_on >= ?) AS new_this_month, SUM(status='active' AND coach_id IS NULL) AS unassigned FROM athletes`, monthStart);
    const collected = one('SELECT COALESCE(SUM(amount),0) AS v FROM payments WHERE paid_on >= ?', monthStart).v;
    const collectedPrev = one('SELECT COALESCE(SUM(amount),0) AS v FROM payments WHERE paid_on >= ? AND paid_on < ?', prevStart, monthStart).v;
    const dues = one(`SELECT COALESCE(SUM(amount-paid_amount),0) AS outstanding,
        COALESCE(SUM(CASE WHEN due_date < ${L} THEN amount-paid_amount ELSE 0 END),0) AS overdue,
        COUNT(DISTINCT CASE WHEN due_date < ${L} AND paid_amount < amount THEN athlete_id END) AS overdue_athletes FROM invoices WHERE paid_amount < amount`);
    const att = one(`SELECT COUNT(*) AS n, SUM(status IN ('present','late')) AS p FROM attendance WHERE date = ?`, t);
    const att30 = one(`SELECT COUNT(*) AS n, SUM(status IN ('present','late')) AS p FROM attendance WHERE date > date(?, '-30 day')`, t);
    const expiring = one(`SELECT COUNT(*) AS n FROM subscriptions WHERE status='active' AND end_date IS NOT NULL AND end_date BETWEEN ? AND date(?, '+30 day')`, t, t).n;
    return {
      athletes, coaches: one("SELECT COUNT(*) AS n FROM coaches WHERE status='active'").n, sports: one('SELECT COUNT(*) AS n FROM sports WHERE active=1').n,
      revenue: { collected_this_month: collected, collected_last_month: collectedPrev },
      dues, expiring_subscriptions: expiring,
      attendance: { today_marked: att.n, today_rate: att.n ? Math.round((att.p / att.n) * 1000) / 10 : null, rate_30d: att30.n ? Math.round((att30.p / att30.n) * 1000) / 10 : null },
    };
  });

  /** Head-count breakdown. by = sport | category | coach | gender | age | status | plan */
  app.get('/api/analytics/distribution', ({ query }) => {
    const by = query.by || 'sport';
    const active = "a.status='active'";
    const q = {
      sport: `SELECT COALESCE(s.name,'No sport') AS label, COUNT(*) AS value FROM athletes a LEFT JOIN sports s ON s.id=a.sport_id WHERE ${active} GROUP BY a.sport_id ORDER BY value DESC`,
      category: `SELECT COALESCE(s.name,'-') || ' / ' || COALESCE(c.name,'Uncategorised') AS label, COUNT(*) AS value FROM athletes a LEFT JOIN categories c ON c.id=a.category_id LEFT JOIN sports s ON s.id=a.sport_id WHERE ${active} AND (@sport IS NULL OR a.sport_id=@sport) GROUP BY a.category_id, a.sport_id ORDER BY s.name, c.min_age`,
      coach: `SELECT COALESCE(co.name,'Unassigned') AS label, COUNT(*) AS value, co.max_athletes AS capacity FROM athletes a LEFT JOIN coaches co ON co.id=a.coach_id WHERE ${active} AND (@sport IS NULL OR a.sport_id=@sport) GROUP BY a.coach_id ORDER BY value DESC`,
      gender: `SELECT COALESCE(a.gender,'Not set') AS label, COUNT(*) AS value FROM athletes a WHERE ${active} AND (@sport IS NULL OR a.sport_id=@sport) GROUP BY a.gender`,
      status: `SELECT a.status AS label, COUNT(*) AS value FROM athletes a GROUP BY a.status`,
      age: `SELECT CASE WHEN age IS NULL THEN 'Unknown' WHEN age < 8 THEN 'Under 8' WHEN age < 12 THEN '8-11' WHEN age < 15 THEN '12-14' WHEN age < 18 THEN '15-17' WHEN age < 25 THEN '18-24' ELSE '25+' END AS label, COUNT(*) AS value
        FROM (SELECT CAST((julianday(${L}) - julianday(a.dob)) / 365.25 AS INTEGER) AS age FROM athletes a WHERE ${active} AND (@sport IS NULL OR a.sport_id=@sport)) GROUP BY label
        ORDER BY CASE label WHEN 'Under 8' THEN 1 WHEN '8-11' THEN 2 WHEN '12-14' THEN 3 WHEN '15-17' THEN 4 WHEN '18-24' THEN 5 WHEN '25+' THEN 6 ELSE 7 END`,
      plan: `SELECT p.name AS label, COUNT(*) AS value FROM subscriptions sb JOIN plans p ON p.id=sb.plan_id WHERE sb.status='active' GROUP BY p.id ORDER BY value DESC`,
    }[by];
    if (!q) throw badReq('Unknown breakdown');
    const needsSport = q.includes('@sport');
    return db.prepare(q).all(...(needsSport ? [{ sport: num(query.sport_id) }] : []));
  });

  /** Monthly billed vs collected vs new athletes for the last N months. */
  app.get('/api/analytics/trends', ({ query }) => {
    const n = Math.min(Math.max(num(query.months, 12), 1), 36);
    const start = db.prepare(`SELECT date(${L}, 'start of month', ?) AS d`).get(`-${n - 1} month`).d;
    const months = [];
    for (let i = 0; i < n; i++) months.push(db.prepare('SELECT strftime(\'%Y-%m\', date(?, ?)) AS m').get(start, `+${i} month`).m);
    const map = (sql, ...p) => Object.fromEntries(db.prepare(sql).all(...p).map((r) => [r.m, r.v]));
    const collected = map("SELECT strftime('%Y-%m', paid_on) AS m, SUM(amount) AS v FROM payments WHERE paid_on >= ? GROUP BY m", start);
    const billed = map("SELECT strftime('%Y-%m', due_date) AS m, SUM(amount) AS v FROM invoices WHERE due_date >= ? AND due_date <= date('now','localtime','start of month','+1 month','-1 day') GROUP BY m", start);
    const joined = map("SELECT strftime('%Y-%m', joined_on) AS m, COUNT(*) AS v FROM athletes WHERE joined_on >= ? GROUP BY m", start);
    return months.map((m) => ({ month: m, billed: billed[m] || 0, collected: collected[m] || 0, new_athletes: joined[m] || 0 }));
  });

  /** Revenue split: by sport, by payment method. */
  app.get('/api/analytics/revenue', ({ query }) => {
    const from = date(query.from, 'from') || addDays(today(), -365), to = date(query.to, 'to') || today();
    return {
      from, to,
      by_sport: db.prepare(`SELECT COALESCE(s.name,'No sport') AS label, SUM(p.amount) AS value FROM payments p JOIN athletes a ON a.id=p.athlete_id LEFT JOIN sports s ON s.id=a.sport_id WHERE p.paid_on BETWEEN ? AND ? GROUP BY a.sport_id ORDER BY value DESC`).all(from, to),
      by_method: db.prepare('SELECT method AS label, SUM(amount) AS value FROM payments WHERE paid_on BETWEEN ? AND ? GROUP BY method ORDER BY value DESC').all(from, to),
      by_coach: db.prepare(`SELECT COALESCE(co.name,'Unassigned') AS label, SUM(p.amount) AS value FROM payments p JOIN athletes a ON a.id=p.athlete_id LEFT JOIN coaches co ON co.id=a.coach_id WHERE p.paid_on BETWEEN ? AND ? GROUP BY a.coach_id ORDER BY value DESC`).all(from, to),
    };
  });

  /** Outstanding dues: aging buckets and biggest defaulters. */
  app.get('/api/analytics/dues', () => {
    const buckets = db.prepare(`SELECT CASE WHEN d <= 0 THEN 'Not yet due' WHEN d <= 30 THEN '1-30 days' WHEN d <= 60 THEN '31-60 days' WHEN d <= 90 THEN '61-90 days' ELSE '90+ days' END AS label,
        SUM(bal) AS value, COUNT(*) AS invoices FROM (SELECT amount - paid_amount AS bal, CAST(julianday(${L}) - julianday(due_date) AS INTEGER) AS d FROM invoices WHERE paid_amount < amount)
      GROUP BY label ORDER BY CASE label WHEN 'Not yet due' THEN 0 WHEN '1-30 days' THEN 1 WHEN '31-60 days' THEN 2 WHEN '61-90 days' THEN 3 ELSE 4 END`).all();
    const top = db.prepare(`SELECT a.id, a.code, a.name, COALESCE(a.father_phone, a.emergency_phone, a.phone) AS guardian_phone, a.phone, s.name AS sport, SUM(i.amount - i.paid_amount) AS due, MIN(i.due_date) AS oldest
      FROM invoices i JOIN athletes a ON a.id=i.athlete_id LEFT JOIN sports s ON s.id=a.sport_id
      WHERE i.paid_amount < i.amount AND i.due_date < ${L} GROUP BY a.id ORDER BY due DESC LIMIT 15`).all();
    return { buckets, top };
  });

  /** Attendance: daily trend, by sport and by weekday, plus athletes at risk. */
  app.get('/api/analytics/attendance', ({ query }) => {
    const days = Math.min(Math.max(num(query.days, 30), 7), 180);
    const from = addDays(today(), -(days - 1));
    const w = where([['a.sport_id = ?', query.sport_id]]);
    const base = `FROM attendance at JOIN athletes a ON a.id=at.athlete_id ${w.sql ? w.sql + ' AND' : 'WHERE'} at.date >= ?`;
    const p = [...w.params, from];
    const rate = 'ROUND(100.0 * SUM(at.status IN (\'present\',\'late\')) / COUNT(*), 1)';
    return {
      from,
      daily: db.prepare(`SELECT at.date AS label, ${rate} AS value, COUNT(*) AS marked ${base} GROUP BY at.date ORDER BY at.date`).all(...p),
      by_sport: db.prepare(`SELECT s.name AS label, ${rate} AS value FROM attendance at JOIN athletes a ON a.id=at.athlete_id JOIN sports s ON s.id=a.sport_id WHERE at.date >= ? GROUP BY s.id ORDER BY value DESC`).all(from),
      by_weekday: db.prepare(`SELECT CAST(strftime('%w', at.date) AS INTEGER) AS dow, ${rate} AS value ${base} GROUP BY dow ORDER BY dow`).all(...p),
      by_status: db.prepare(`SELECT at.status AS label, COUNT(*) AS value ${base} GROUP BY at.status`).all(...p),
      at_risk: db.prepare(`SELECT a.id, a.code, a.name, s.name AS sport, co.name AS coach, COUNT(*) AS days, ${rate} AS rate ${base.replace('JOIN athletes a ON a.id=at.athlete_id', 'JOIN athletes a ON a.id=at.athlete_id LEFT JOIN sports s ON s.id=a.sport_id LEFT JOIN coaches co ON co.id=a.coach_id')}
        AND a.status='active' GROUP BY a.id HAVING COUNT(*) >= 5 AND rate < 60 ORDER BY rate LIMIT 20`).all(...p),
    };
  });

  /** Coach workload and effectiveness. */
  app.get('/api/analytics/coaches', () => db.prepare(`
    SELECT co.id, co.name, s.name AS sport, co.max_athletes AS capacity, co.status,
      (SELECT COUNT(*) FROM athletes a WHERE a.coach_id=co.id AND a.status='active') AS athletes,
      (SELECT ROUND(100.0 * SUM(at.status IN ('present','late')) / NULLIF(COUNT(*),0), 1) FROM attendance at JOIN athletes a ON a.id=at.athlete_id
         WHERE a.coach_id=co.id AND at.date > date('now','localtime','-30 day')) AS attendance_rate,
      (SELECT COALESCE(SUM(p.amount),0) FROM payments p JOIN athletes a ON a.id=p.athlete_id WHERE a.coach_id=co.id AND p.paid_on > date('now','localtime','-90 day')) AS revenue_90d,
      (SELECT COALESCE(SUM(i.amount-i.paid_amount),0) FROM invoices i JOIN athletes a ON a.id=i.athlete_id WHERE a.coach_id=co.id AND i.paid_amount<i.amount AND i.due_date < date('now','localtime')) AS overdue
    FROM coaches co LEFT JOIN sports s ON s.id=co.sport_id ORDER BY athletes DESC`).all());

  /** Sport x category matrix with gender split, for the "athletes by game" view. */
  app.get('/api/analytics/sport-matrix', () => db.prepare(`
    SELECT s.name AS sport, c.name AS category, c.id AS category_id,
      SUM(a.gender='Male') AS male, SUM(a.gender='Female') AS female, COUNT(a.id) AS total
    FROM categories c JOIN sports s ON s.id=c.sport_id LEFT JOIN athletes a ON a.category_id=c.id AND a.status='active'
    GROUP BY c.id ORDER BY s.name, c.min_age`).all());
}
